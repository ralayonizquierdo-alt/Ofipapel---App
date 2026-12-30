// NO BUSCAR NO ES NO TENER (30/12/2026).
//
//   node scripts/probar-puedo-pasar-por-la-tienda.js
//
// Conversación real. Un cliente escribió:
//
//   «Hola. Puedo pasar ( particular) a comprar físicamente.»
//
// y se llevó «No me aparece en nuestro catálogo, así que no te lo puedo
// confirmar yo» con los botones de hablar con una persona. Palabras del
// propietario: «estoy por poner a mi abuela a contestar los mensajes».
//
// La IA había contestado bien. Lo que falló fue la red de «confirma algo que
// no está en los resultados» (`confirmaLoQueNoHay`): coge las palabras del
// cliente —«pasar», «particular», «físicamente»— y mira si salen en lo que
// devolvió la búsqueda. Pero ese mensaje no va de productos, así que la puerta
// del catálogo no se abrió y NO HUBO BÚSQUEDA; con el contexto vacío todas las
// palabras «faltan» y la red saltaba siempre.
//
// O sea que castigaba justo los mensajes que ella misma había decidido que no
// eran de producto. Medido: siete preguntas normales de tienda, las siete
// acababan en «No me aparece en nuestro catálogo».
//
// Esta prueba mide el EFECTO —qué texto le llega al cliente— con sus dos
// mitades. La segunda es la que importa: el caso para el que la red se
// escribió (se buscó, no había tornillos, y la IA dijo que sí los teníamos)
// tiene que seguir cortándose, porque ahí el cliente se entera en la tienda.
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
const SECRETO = 's';
process.env.WHATSAPP_APP_SECRET = SECRETO;
process.env.OWNER_WHATSAPP_NUMBER = '34600999888';
process.env.WOOCOMMERCE_CONSUMER_KEY = 'k';
process.env.WOOCOMMERCE_CONSUMER_SECRET = 'k';

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

let enviados = [];
// Lo que devuelve la web cuando SÍ se la consulta. Vacío = se buscó y no había.
let loQueDevuelveLaWeb = [];
// Lo que contesta la IA en este caso.
let loQueDiceLaIA = '';
// Las veces que se ha llamado a la web en el turno: así se distingue «no se
// buscó» de «se buscó y volvió vacía», que es justo lo que confundía la red.
let busquedas = 0;

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === '@netlify/blobs') {
    return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  }
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (to, m) => { enviados.push({ to, m }); return { ok: true }; },
      sendWhatsappTemplate: async (to) => { enviados.push({ to, plantilla: true }); return { ok: true }; },
      uploadWhatsappMedia: async () => ({}), sendWhatsappMedia: async () => ({}),
    };
  }
  const m = orig.apply(this, arguments);
  if (p === './woocommerce-client') {
    return {
      ...m,
      isConfigured: () => true,
      buscarEnCatalogo: async () => { busquedas += 1; return { productos: loQueDevuelveLaWeb, fallo: false }; },
      searchCategories: async () => [],
      getOrder: async () => null,
      getOrderConMotivo: async () => ({ pedido: null, motivo: 'no_existe' }),
    };
  }
  if (p === './conversation-store') {
    return {
      ...m,
      isConfigured: () => true,
      claimMessage: async () => true,
      tomarTurno: async () => 'token',
      soltarTurno: async () => {},
      getPausaGlobal: async () => null,
      isBotPaused: async () => false,
      pauseBot: async () => {},
      getFichaCliente: async () => ({ presentado: true }),
      listarNotasNegocio: async () => [],
      guardarNombreWhatsapp: async () => {},
      marcarEntrega: async () => {},
      getEstadoEntrega: async () => null,
      appendCustomerMessage: async () => {},
      appendBotReply: async () => {},
      registrarFalloDelBot: async () => {},
      contarTurnoDelBot: async () => 1,
      olvidarRitmo: async () => {},
      tomarFotosPendientes: async () => [],
      getHistory: async () => [],
    };
  }
  if (p === './whatsapp-agent-core') {
    return {
      ...m,
      askClaude: async () => loQueDiceLaIA,
      getHistory: async () => [],
      notifyOwner: async () => {},
      isBotPaused: async () => false,
      pauseBot: async () => {},
      appendCustomerMessage: async () => {},
    };
  }
  return m;
};
const wh = require(path.join(RAIZ, 'netlify/functions/whatsapp-webhook.js'));
Module.prototype.require = orig;

// Los botones de «¿quieres hablar con una persona?» NO salen por
// whatsapp-send: se mandan a Meta con fetch directamente. Si no se capturan
// aquí, una respuesta descartada se ve igual que una respuesta que llegó bien
// y la prueba pasa sin medir nada — pasó al escribirla.
global.fetch = async (url, opciones) => {
  try {
    const cuerpo = JSON.parse((opciones && opciones.body) || '{}');
    const texto = cuerpo.interactive && cuerpo.interactive.body && cuerpo.interactive.body.text;
    if (texto) enviados.push({ to: cuerpo.to, m: texto, botones: true });
  } catch { /* lo que no sea un mensaje a Meta no interesa */ }
  return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
};

const firmar = (body) =>
  `sha256=${crypto.createHmac('sha256', SECRETO).update(Buffer.from(body, 'utf8')).digest('hex')}`;

let n = 0;
async function cliente(texto) {
  n += 1;
  enviados = [];
  busquedas = 0;
  const body = JSON.stringify({
    entry: [{
      changes: [{
        value: {
          contacts: [{ wa_id: '34600111222', profile: { name: 'Prueba' } }],
          messages: [{
            from: '34600111222',
            id: `wamid.${n}`,
            type: 'text',
            timestamp: String(Math.floor(Date.now() / 1000)),
            text: { body: texto },
          }],
        },
      }],
    }],
  });
  await wh.handler({
    httpMethod: 'POST',
    headers: { 'x-hub-signature-256': firmar(body) },
    body,
  });
  return enviados.filter((e) => e.m).map((e) => e.m).join('\n');
}

const NO_CONSTA = 'No me aparece en nuestro catálogo';

(async () => {
  console.log('\n=== El caso real: preguntas de tienda, que no son de catálogo');
  // Siete preguntas normales de alguien que quiere ir a la tienda. Ninguna
  // habla de un artículo, así que el catálogo ni se mira: la IA es quien tiene
  // el horario y las direcciones en el prompt y quien debe contestarlas.
  const deTienda = [
    ['Hola. Puedo pasar ( particular) a comprar físicamente.', 'Sí, por supuesto. Tenemos tienda física y puedes pasar cuando quieras.'],
    ['¿Se puede pagar con tarjeta?', 'Sí, claro, contamos con datáfono en las tres tiendas.'],
    ['¿Tenéis parking cerca?', 'Sí, disponemos de aparcamiento justo al lado.'],
    ['¿Puedo recoger el pedido en tienda?', 'Sí, tenemos recogida en tienda sin coste.'],
    ['¿Atendéis también a empresas?', 'Sí, trabajamos con empresas y con particulares.'],
  ];
  for (const [mensaje, respuestaIA] of deTienda) {
    loQueDiceLaIA = respuestaIA;
    loQueDevuelveLaWeb = [];
    const salida = await cliente(mensaje);
    ok(!salida.includes(NO_CONSTA), `${mensaje.slice(0, 48)} → no se le dice «no me aparece»`);
  }

  console.log('\n=== Y la respuesta de la IA llega entera');
  loQueDiceLaIA = 'Sí, por supuesto. Tenemos tienda física y puedes pasar cuando quieras.';
  loQueDevuelveLaWeb = [];
  let salida = await cliente('Hola. Puedo pasar ( particular) a comprar físicamente.');
  ok(salida.includes('tienda física'), 'le llega lo que contestó la IA, no un texto de catálogo');
  ok(busquedas === 0, 'y ni siquiera se consultó la web: el mensaje no va de productos');

  console.log('\n=== Lo que NO puede dejar de cortarse (el caso que la red vino a cazar)');
  // 2/11/2026: con resultados en la mano, ninguno un tornillo, la IA contestó
  // «Sí, tenemos tornillos de rosca chapa». Aquí SÍ se buscó, así que la red
  // tiene datos contra los que contrastar y debe seguir cortando.
  loQueDiceLaIA = 'Sí, tenemos tornillos de rosca chapa, te paso el enlace.';
  loQueDevuelveLaWeb = [
    { nombre: 'SOBRE BURBUJA Caja 100 uds', precio: '12,50', url: 'https://ofipapel.net/producto/sobre-burbuja/', stock: 'instock' },
  ];
  salida = await cliente('¿tenéis tornillos de rosca chapa?');
  ok(busquedas > 0, 'esa sí se busca en el catálogo');
  ok(salida.includes(NO_CONSTA), 'y confirmar lo que no está en los resultados se sigue cortando');

  // La otra forma del mismo fallo: se buscó y la web no devolvió NADA. No es
  // lo mismo que no haber buscado, y aquí la red también tiene que saltar.
  loQueDiceLaIA = 'Sí, tenemos cajas registradoras de varios modelos.';
  loQueDevuelveLaWeb = [];
  salida = await cliente('¿tenéis cajas registradoras?');
  ok(busquedas > 0, 'se buscó «cajas registradoras»');
  ok(salida.includes(NO_CONSTA), 'buscar y no encontrar sigue cortando la confirmación');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
