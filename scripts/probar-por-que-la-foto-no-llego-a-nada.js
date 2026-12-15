// CUANDO UNA FOTO NO LLEGA A NADA, QUE SE SEPA POR QUÉ.
//
//   node scripts/probar-por-que-la-foto-no-llego-a-nada.js
//
// «Nunca llega a nada una imagen» (propietario, 15/12/2026). Cuando eso pasa,
// al cliente le llega SIEMPRE la misma frase —«he visto la foto, pero no te
// puedo confirmar desde aquí»— y hasta hoy no quedaba rastro de cuál de los
// seis caminos la había producido: ni en el panel ni en los registros.
//
// O sea que cuando lo contaba, no se podía ni empezar a mirar. Había que
// conjeturar, que es justo lo que esta casa no quiere hacer. Y es el mismo
// patrón de otras veces: tener un síntoma no es tener el motivo.
//
// Esta prueba mide el EFECTO —que el motivo quede escrito y que sea el que
// corresponde a cada camino— y su otra mitad, que es la importante: el motivo
// NO puede salir por WhatsApp. Es una nota para el panel; al cliente se le
// manda exactamente el mismo texto de siempre.
const Module = require('module');
const path = require('path');
const RAIZ = path.join(__dirname, '..');
const orig = Module.prototype.require;

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

// Lo que el escenario de cada caso decide. Se cambia entre caso y caso.
const escenario = {
  catalogo: { productContext: 'PRODUCTOS: algo — 1,00 €', contextoConsumibles: null, impresoras: [], fallo: false },
  respuestaIA: 'Lo tenemos a 1,00 €.',
};

// Lo que de verdad se le manda al cliente por WhatsApp.
let enviadoAlCliente = [];

Module.prototype.require = function (p) {
  const m = orig.apply(this, arguments);
  if (p === './whatsapp-agent-core') return { ...m, askClaude: async () => escenario.respuestaIA };
  if (p === './whatsapp-catalogo') return { ...m, construirContextoCatalogo: async () => escenario.catalogo };
  if (p === './whatsapp-send') return { ...m, sendWhatsappMessage: async (_, t) => enviadoAlCliente.push(t) };
  if (p === './whatsapp-escalado') {
    return { ...m, sendEscalateButtons: async (_, t) => enviadoAlCliente.push(t), escalateQuestion: () => '¿Te paso con una persona?' };
  }
  return m;
};
const { responderAUnaFoto, MOTIVOS, NOTA_PANEL } = require(path.join(RAIZ, 'netlify/functions/whatsapp-foto-responder.js'));
Module.prototype.require = orig;

const LECTURA = { seVe: 'una caja de folios', textoLeido: 'MATTIO A4', buscar: true };

async function corre({ lecturas = [LECTURA], pregunta = '¿tenéis este?' } = {}) {
  enviadoAlCliente = [];
  const archivado = await responderAUnaFoto({ from: '34600111222', lecturas, pregunta, history: [], idioma: 'es' });
  return { archivado, enviado: enviadoAlCliente.join(' ') };
}

(async () => {
  // ———————————————————————————————————————————————————————————————
  console.log('\n=== Cada camino deja SU motivo');

  // 1. No se pudo leer la foto.
  let r = await corre({ lecturas: [] });
  console.log(`\n      ${r.archivado.split('\n').pop()}\n`);
  ok(r.archivado.includes(MOTIVOS.sinLectura), 'no se pudo leer la foto');

  // 2. La web no contestó y no hay catálogo con el que comprobar la lectura.
  escenario.catalogo = { productContext: null, contextoConsumibles: null, impresoras: [], fallo: true };
  r = await corre();
  ok(r.archivado.includes(MOTIVOS.webCaida), 'la web no contestó');

  // 3. La IA dijo que no lo sabía. Es el texto centinela de verdad, no un «no
  //    lo sé» cualquiera: ese detector compara con la frase exacta.
  const { NO_SE_LA_RESPUESTA } = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-config.js'));
  escenario.catalogo = { productContext: 'PRODUCTOS: algo — 1,00 €', contextoConsumibles: null, impresoras: [], fallo: false };
  escenario.respuestaIA = NO_SE_LA_RESPUESTA;
  r = await corre();
  ok(r.archivado.includes(MOTIVOS.iaNoSabe), 'la IA no lo sabía');

  // 4. La foto puede ser la de un comercial enseñando su producto. Si la
  //    respuesta queda en decidir si lo vendemos, eso lo ve una persona.
  escenario.respuestaIA = 'Lo vemos y te confirmo si lo vendemos.';
  r = await corre();
  ok(r.archivado.includes(MOTIVOS.promesa), 'la respuesta prometía una decisión comercial');

  // 5. Sin catálogo que respalde lo que iba a contestar.
  escenario.catalogo = { productContext: null, contextoConsumibles: null, impresoras: [], fallo: false };
  escenario.respuestaIA = 'Sí, lo tenemos en stock.';
  r = await corre();
  ok(r.archivado.includes(MOTIVOS.sinRespaldo), 'el catálogo no respaldaba la respuesta');

  // Y los seis motivos son distintos: si dos dijeran lo mismo, esto no serviría
  // para nada, que es de donde venimos.
  const textos = Object.values(MOTIVOS);
  ok(new Set(textos).size === textos.length, 'los seis motivos dicen cosas distintas');

  // ———————————————————————————————————————————————————————————————
  console.log('\n=== LO QUE NO PUEDE PASAR');

  // EL MOTIVO NO SE LE MANDA AL CLIENTE. Es una nota para el panel.
  escenario.catalogo = { productContext: null, contextoConsumibles: null, impresoras: [], fallo: false };
  escenario.respuestaIA = 'Sí, lo tenemos en stock.';
  r = await corre();
  console.log(`\n      al cliente: ${r.enviado}\n`);
  ok(!r.enviado.includes(NOTA_PANEL.trim()), 'la nota del panel NO sale por WhatsApp');
  for (const motivo of Object.values(MOTIVOS)) {
    ok(!r.enviado.includes(motivo), `al cliente no se le cuenta «${motivo.slice(0, 32)}…»`);
  }
  ok(/he visto la foto/i.test(r.enviado), 'al cliente le llega el texto de siempre');

  // Y CUANDO SÍ SE CONTESTA, no se apunta ningún motivo: el rojo solo sirve si
  // significa algo.
  escenario.catalogo = { productContext: 'PRODUCTOS: PAPEL A-4 MATTIO — 3,94 €', contextoConsumibles: null, impresoras: [], fallo: false };
  escenario.respuestaIA = 'Ese es el MATTIO A4, a 3,94 € + IGIC.';
  r = await corre();
  ok(!r.archivado.includes(NOTA_PANEL.trim()), 'una foto contestada no apunta ningún motivo');
  ok(/MATTIO/.test(r.enviado), 'y al cliente le llega la respuesta de verdad');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
