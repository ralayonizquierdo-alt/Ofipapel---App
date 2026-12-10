#!/usr/bin/env node
// EL AVISO QUE NO DEPENDE DE META (10/12/2026).
//
//   node scripts/probar-aviso-en-el-panel.js
//
// «Tampoco me llegó el aviso al whatsapp... te lo he dicho 20 veces»
// (propietario). Y lleva razón: desde el 20/11 se ha arreglado tres veces el
// camino de WhatsApp —la plantilla, el reintento en texto libre, el bucle de
// reintentos— y el aviso sigue sin llegar, porque ese camino depende de cosas
// que no están en nuestras manos: que la plantilla siga aprobada, que la cuenta
// tenga método de pago, y que el dueño le haya escrito al bot en las últimas
// 24 h. Medido el 10/12 a las 13:44: Meta aceptó los dos envíos y no entregó
// ninguno (131047 en el texto libre, y ninguna marca de entrega para la
// plantilla).
//
// Así que el aviso deja de depender de Meta: lo da el PANEL, que está abierto
// en el escritorio y ya sabe quién está esperando.
//
// Esta batería abre Chromium de verdad y mide el EFECTO —que el aviso aparece
// y que se ve— en vez de comprobar que el texto está en el HTML, que es lo que
// no distingue un aviso que funciona de uno que revienta al pintarse.
//
// Y su otra mitad, que aquí es la mitad que decide si se puede vivir con esto:
// sin nadie esperando no sale nada, y al recargar NO vuelve a sonar por el
// mismo cliente — un aviso que da la lata cada minuto se acaba ignorando, que
// es exactamente como se perdió el anterior.
const path = require('path');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
process.env.DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || 'prueba';

const TELEFONO = '34600111222';
const NOMBRE = 'Dani';

// Lo que hace que una conversación cuente como «pide una persona»: el texto de
// agenteInfo dicho por el bot y sin respuesta manual después (needsAttention).
const { agenteInfo } = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-core.js'));

let conversacion = [];

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async () => ({ ok: true }),
      sendWhatsappTemplate: async () => ({ ok: true }),
      uploadWhatsappMedia: async () => ({}),
      sendWhatsappMedia: async () => ({}),
      getBusinessProfile: async () => ({ ok: true, perfil: {} }),
      getPhoneNumberStatus: async () => ({ ok: true, numero: {} }),
    };
  }
  if (p === '@netlify/blobs') {
    return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  }
  const m = orig.apply(this, arguments);
  if (p === './conversation-store') {
    return {
      ...m,
      isConfigured: () => true,
      loadConversation: async () => conversacion,
      // La LISTA del panel no sale de loadConversation sino de aquí: es la
      // que hace un MGET de todo de una vez. Stubear solo la otra deja la
      // lista vacía y la prueba no mide nada.
      loadListaConversaciones: async (phones) => phones.map((phone) => ({
        phone, messages: conversacion, lastViewed: 0, pausado: false, ficha: { nombre: NOMBRE },
      })),
      listConversationPhones: async () => [TELEFONO],
      listaConversaciones: async () => [TELEFONO],
      getFichaCliente: async () => ({ nombre: NOMBRE }),
      guardarNombreWhatsapp: async () => {},
      isBotPaused: async () => false,
      getEstadoEntrega: async () => ({}),
      getPausaGlobal: async () => null,
      getUltimoFallo: async () => null,
      listarNotasNegocio: async () => [],
      listarAlias: async () => [],
      listarNotasDeClientes: async () => [],
      listarFichasPorPrimerContacto: async () => [],
      leerFallosDelBot: async () => [],
      leerFallosDeEnvio: async () => [],
      getLastViewed: async () => 0,
      markAsViewed: async () => {},
      ultimaVisita: async () => 0,
      marcarVisita: async () => {},
    };
  }
  return m;
};
const conv = require(path.join(RAIZ, 'netlify/functions/conversations.js'));
Module.prototype.require = orig;

let fallos = 0;
const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `  — ${extra}`}`);
  if (!cond) fallos += 1;
};

async function paginaDelPanel() {
  const login = await conv.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `action=login&password=${process.env.DASHBOARD_PASSWORD}`,
    queryStringParameters: {},
  });
  const cookie = (login.headers?.['Set-Cookie'] || '').split(';')[0];
  const res = await conv.handler({ httpMethod: 'GET', queryStringParameters: {}, headers: { cookie } });
  return res.body || '';
}

(async () => {
  // Esta batería es TODA de navegador: sin Chromium no mide nada y lo dice en
  // vez de reventar. Corre de verdad en el trabajo «navegador» de bot.yml, que
  // instala Playwright y exige que esta línea NO aparezca — si apareciera allí,
  // el trabajo no estaría haciendo su trabajo.
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    console.log('\n  —    sin Playwright aquí: se salta (corre en el trabajo «navegador» del CI)');
    console.log('\n✔ Sin fallos (sin la parte de navegador)\n');
    process.exit(0);
  }

  console.log('\n=== Un cliente pidiendo una persona\n');
  conversacion = [
    { role: 'user', content: 'quiero hablar con alguien', ts: Date.now() - 60000 },
    { role: 'assistant', content: agenteInfo('es'), ts: Date.now() - 50000 },
  ];
  const htmlConCliente = await paginaDelPanel();

  const navegador = await chromium.launch();
  const ctx = await navegador.newContext();
  const pagina = await ctx.newPage();
  // Un origen de verdad: sin él localStorage no existe y no se puede medir que
  // al recargar no vuelva a avisar, que es la mitad importante.
  await pagina.route('**/panel', (ruta) => ruta.fulfill({ body: htmlConCliente, contentType: 'text/html' }));
  await pagina.goto('https://panel.local/panel');

  const cartel = pagina.locator('#aviso-esperando');
  ok(await cartel.count() === 1, 'sale el cartel rojo arriba del panel');
  const texto = (await cartel.textContent()) || '';
  ok(texto.includes(TELEFONO) || texto.includes(NOMBRE),
    'y dice de quién se trata', texto.slice(0, 120));
  ok(await cartel.locator('a').count() === 1, 'con un botón para abrir esa conversación');
  const href = await cartel.locator('a').getAttribute('href');
  ok(String(href).includes(encodeURIComponent(TELEFONO)),
    'que lleva a su hilo', String(href));

  // Lo que se ve con la ventana de fondo, que es el caso real: el propietario
  // está en Excel, no mirando el panel.
  await pagina.waitForTimeout(1400);
  const titulo = await pagina.title();
  ok(/ESPERANDO/i.test(titulo),
    'el título parpadea, que es lo que se ve en la barra de tareas', titulo);

  console.log('\n--- al recargar sigue el cartel, pero ya no vuelve a dar la lata\n');
  await pagina.goto('https://panel.local/panel');
  ok(await pagina.locator('#aviso-esperando').count() === 1,
    'el cartel SIGUE mientras el cliente espera (no se va al recargar)');
  await pagina.waitForTimeout(1400);
  const titulo2 = await pagina.title();
  ok(!/ESPERANDO/i.test(titulo2),
    'pero el título ya no parpadea por el mismo cliente', titulo2);

  console.log('\n=== Y LA OTRA MITAD: sin nadie esperando, nada\n');
  conversacion = [
    { role: 'user', content: 'quiero hablar con alguien', ts: Date.now() - 60000 },
    { role: 'assistant', content: agenteInfo('es'), ts: Date.now() - 50000 },
    { role: 'agent', content: 'Hola, soy Roberto, dime', ts: Date.now() - 40000 },
  ];
  const htmlAtendido = await paginaDelPanel();
  const pagina2 = await ctx.newPage();
  await pagina2.route('**/panel2', (ruta) => ruta.fulfill({ body: htmlAtendido, contentType: 'text/html' }));
  await pagina2.goto('https://panel.local/panel2');
  ok(await pagina2.locator('#aviso-esperando').count() === 0,
    'contestado desde el panel, el aviso desaparece');
  await pagina2.waitForTimeout(1200);
  ok(!/ESPERANDO/i.test(await pagina2.title()),
    'y el título no parpadea');

  await navegador.close();
  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
