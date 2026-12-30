// UNA RESPUESTA QUE LLEGA TARDE NO SE LE PISA A QUIEN YA ESTÁ ATENDIENDO.
//
//   node scripts/probar-respuesta-tardia.js
//
// Conversación real del 30/12/2026, tres mensajes en veintitrés segundos:
//
//   8:04:04  bot     → «no te puedo confirmar… ¿quieres que te ponga en
//                       contacto con una persona?»
//   8:04:08  cliente → «Asi»        (el bot se calla 24 h y se avisa al equipo)
//   8:04:27  bot     → «Perfecto, para etiquetas de lote en bolsas de pan…»
//
// Esa última la mandó `whatsapp-reintento-background`: se había lanzado antes,
// con la consulta anterior, y diecinueve segundos después contestó sin
// enterarse de que entre medias al cliente ya lo había cogido una persona. La
// pausa no se miraba en ninguna línea de esa función.
//
// Y no es un caso raro: cuanto más tarda ofipapel.net (medido el 29/12, entre
// 8 y 19 segundos con 6 de margen), más respuestas acaban en este camino, y más
// veces se pisa a quien ya está atendiendo.
//
// Lo que se mide aquí es el EFECTO —cuántos mensajes salen hacia el cliente—,
// no que una condición exista en el código. Con sus dos mitades:
//
//   · La pausa que empieza MIENTRAS esto busca tiene que frenar el envío. Es
//     justo el caso real: al empezar no había pausa, al terminar sí.
//   · Y una conversación normal se contesta igual, aunque Upstash no conteste:
//     esta función falla ABIERTA, como el resto del bot. Dejar a un cliente
//     mudo es peor que contestarle de más.
const path = require('path');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
process.env.WHATSAPP_APP_SECRET = 'secreto-de-prueba';

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

// Lo que el escenario de cada caso puede cambiar.
let enviados = [];
let archivados = [];
let pausado = false;
let pausaRevienta = false;
// Lo que hace la búsqueda del catálogo mientras tanto. Devolver aquí dentro es
// lo que deja simular «la persona cogió al cliente a mitad de la búsqueda».
let duranteLaBusqueda = () => {};

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (to, m) => { enviados.push({ to, m }); return { ok: true }; },
      sendWhatsappTemplate: async () => ({ ok: true }),
      uploadWhatsappMedia: async () => ({}),
      sendWhatsappMedia: async () => ({}),
    };
  }
  if (p === './whatsapp-catalogo') {
    const m = orig.apply(this, arguments);
    return {
      ...m,
      // La web contesta con un producto: lo que importa de este caso no es la
      // búsqueda, sino lo que pasa en la conversación mientras tanto.
      construirContextoCatalogo: async () => {
        duranteLaBusqueda();
        return { productContext: 'ETIQUETAS DE PRECIO · 12,77 €', contextoConsumibles: null, impresoras: [], fallo: false };
      },
    };
  }
  if (p === './whatsapp-agent-core') {
    const m = orig.apply(this, arguments);
    return { ...m, askClaude: async () => 'Perfecto, para etiquetas de lote en bolsas de pan…', getHistory: async () => [] };
  }
  const m = orig.apply(this, arguments);
  if (p === './conversation-store') {
    return {
      ...m,
      isConfigured: () => true,
      getFichaCliente: async () => ({ presentado: true }),
      listarNotasNegocio: async () => [],
      appendBotReply: async (tel, texto) => { archivados.push({ tel, texto }); },
      isBotPaused: async () => {
        if (pausaRevienta) throw new Error('Upstash no contesta');
        return pausado;
      },
    };
  }
  return m;
};
const fn = require(path.join(RAIZ, 'netlify/functions/whatsapp-reintento-background.js'));
const { firmaDeReintento } = require(path.join(RAIZ, 'netlify/functions/whatsapp-firma.js'));
Module.prototype.require = orig;

global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });

const TEL = '34600111222';
const TEXTO = 'es para poner por ejemplo 15€ poco más';

async function reintento({ firma } = {}) {
  enviados = [];
  archivados = [];
  return fn.handler({
    httpMethod: 'POST',
    body: JSON.stringify({
      from: TEL,
      text: TEXTO,
      firma: firma === undefined ? firmaDeReintento(TEL, TEXTO) : firma,
    }),
  });
}

(async () => {
  console.log('\n=== El caso real: la persona lo coge MIENTRAS esto busca');
  pausado = false;
  pausaRevienta = false;
  // Al empezar no hay pausa; la pone el otro turno a mitad de la búsqueda,
  // igual que el «Asi» de las 8:04:08.
  duranteLaBusqueda = () => { pausado = true; };
  let r = await reintento();
  ok(enviados.length === 0, 'no sale ni un mensaje hacia el cliente');
  ok(archivados.length === 0, 'tampoco se archiva una respuesta que no se mandó');
  ok(r.statusCode === 200, 'y la función termina bien, no como un error');

  console.log('\n=== Si ya estaba en pausa antes de empezar, igual');
  pausado = true;
  duranteLaBusqueda = () => {};
  await reintento();
  ok(enviados.length === 0, 'no sale ni un mensaje hacia el cliente');

  console.log('\n=== Lo que NO puede dejar mudo a un cliente');
  pausado = false;
  duranteLaBusqueda = () => {};
  await reintento();
  ok(enviados.length === 1, 'sin pausa, la respuesta tardía SÍ se manda');
  ok(enviados[0] && enviados[0].to === TEL, 'y va al cliente que preguntó');
  ok(archivados.length === 1, 'y queda archivada para que salga en el panel');

  // Falla ABIERTO a propósito: aquí lo peor es callar a un cliente que espera.
  // En el reintento del aviso al dueño la decisión es la contraria, porque allí
  // lo peor es quemar el número con el que se habla con todo el mundo.
  pausaRevienta = true;
  await reintento();
  ok(enviados.length === 1, 'si no se puede comprobar la pausa, se contesta igual');
  pausaRevienta = false;

  console.log('\n=== La puerta de siempre sigue cerrada');
  r = await reintento({ firma: 'inventada' });
  ok(r.statusCode === 401 && enviados.length === 0, 'sin la firma del webhook no se escribe a nadie');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
