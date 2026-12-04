// EL BOT NO SE PELEA CON UNA MÁQUINA (2/12/2026).
//
//   node scripts/probar-freno-de-ritmo.js
//
// Meta cortó con `131056` — «Business Account, Consumer pair rate limit hit:
// too many messages sent from this phone number to the same recipient in a
// short period of time» — y en los registros de Netlify había UNA conversación
// con **66 llamadas al webhook en cinco minutos**, una cada segundo y medio,
// con el resto del día entero a cero. Eso no lo escribe una persona.
//
// El bot no tenía freno de ninguna clase: contestaba las veces que hiciera
// falta. Basta un contestador automático al otro lado —o un reenvío en bucle—
// para que los dos se hablen solos hasta que Meta corta el NÚMERO, y entonces
// el que se queda sin respuesta es el cliente siguiente, que no ha hecho nada.
//
// Dos mitades, y las dos se comprueban aquí por su EFECTO:
//
//   · Pasado el tope, el bot SE CALLA, la conversación queda en pausa y el
//     dueño se entera. El mensaje se archiva igual: callarse no es perderlo.
//   · Una conversación normal NO se frena nunca. Un freno que salte con un
//     cliente de verdad es peor que el problema que viene a resolver.
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
const SECRETO = 's';
process.env.WHATSAPP_APP_SECRET = SECRETO;
process.env.OWNER_WHATSAPP_NUMBER = '34600999888';

let fallos = 0;
let enviados = [];
let apuntados = [];
let pausados = [];
let archivados = [];
// Cuando se le da valor, el envío falla con ese JSON (el que devuelve Meta).
let enviaFalla = null;

// El contador de ritmo, de verdad: una cuenta por número, como la de Upstash.
let cuenta = new Map();

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === '@netlify/blobs') {
    return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  }
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (to, m) => {
        enviados.push({ to, m });
        return enviaFalla ? { ok: false, error: enviaFalla } : { ok: true };
      },
      sendWhatsappTemplate: async (to) => { enviados.push({ to, plantilla: true }); return { ok: true }; },
      uploadWhatsappMedia: async () => ({}), sendWhatsappMedia: async () => ({}),
    };
  }
  const m = orig.apply(this, arguments);
  if (p === './conversation-store') {
    return {
      ...m,
      isConfigured: () => true,
      claimMessage: async () => true,
      tomarTurno: async () => 'token',
      soltarTurno: async () => {},
      getPausaGlobal: async () => null,
      getFichaCliente: async () => ({ presentado: true }),
      guardarNombreWhatsapp: async () => {},
      marcarEntrega: async () => {},
      getEstadoEntrega: async () => null,
      appendCustomerMessage: async (tel, texto) => { archivados.push({ tel, texto }); },
      registrarFalloDelBot: async (texto, tel) => { apuntados.push({ texto, tel }); },
      contarTurnoDelBot: async (tel) => {
        const n = (cuenta.get(tel) || 0) + 1;
        cuenta.set(tel, n);
        return n;
      },
      olvidarRitmo: async (tel) => { cuenta.delete(tel); },
      pauseBot: async (tel, horas) => { pausados.push({ tel, horas }); },
      isBotPaused: async (tel) => pausados.some((p) => p.tel === tel),
    };
  }
  if (p === './whatsapp-agent-core') {
    return {
      ...m,
      pauseBot: async (tel, horas) => { pausados.push({ tel, horas }); },
      isBotPaused: async (tel) => pausados.some((p) => p.tel === tel),
      appendCustomerMessage: async (tel, texto) => { archivados.push({ tel, texto }); },
      notifyOwner: async () => {},
      askClaude: async () => 'respuesta de la IA',
      getHistory: async () => [],
    };
  }
  return m;
};
const wh = require(path.join(RAIZ, 'netlify/functions/whatsapp-webhook.js'));
Module.prototype.require = orig;

global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });

const firmar = (body) =>
  `sha256=${crypto.createHmac('sha256', SECRETO).update(Buffer.from(body, 'utf8')).digest('hex')}`;

let nMensaje = 0;
async function cliente(de, texto) {
  nMensaje += 1;
  const body = JSON.stringify({
    entry: [{
      changes: [{
        value: {
          contacts: [{ wa_id: de, profile: { name: 'Prueba' } }],
          messages: [{
            from: de,
            id: `wamid.${nMensaje}`,
            type: 'text',
            timestamp: String(Math.floor(Date.now() / 1000)),
            text: { body: texto },
          }],
        },
      }],
    }],
  });
  await wh.handler({ httpMethod: 'POST', headers: { 'x-hub-signature-256': firmar(body) }, body });
}

async function acuseFallido(destinatario, code, title) {
  const body = JSON.stringify({
    entry: [{
      changes: [{
        value: {
          statuses: [{
            id: 'wamid.X', status: 'failed', timestamp: String(Math.floor(Date.now() / 1000)),
            recipient_id: destinatario,
            errors: [{ code, title, error_data: { details: 'detalle que da Meta' } }],
          }],
        },
      }],
    }],
  });
  await wh.handler({ httpMethod: 'POST', headers: { 'x-hub-signature-256': firmar(body) }, body });
}

const limpiar = () => { enviados = []; apuntados = []; pausados = []; archivados = []; cuenta = new Map(); enviaFalla = null; };

const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `  — ${extra}`}`);
  if (!cond) fallos += 1;
};

(async () => {
  console.log('\n=== Una máquina al otro lado: 20 mensajes seguidos\n');
  limpiar();
  const MAQUINA = '34605831881';
  for (let i = 1; i <= 20; i += 1) {
    await cliente(MAQUINA, `mensaje automático nº ${i}`);
  }

  ok(pausados.some((p) => p.tel === MAQUINA),
    'el bot se calla con ese número', JSON.stringify(pausados));
  ok(pausados.filter((p) => p.tel === MAQUINA).length === 1,
    'y se para UNA vez, no una por cada mensaje de la ráfaga',
    `se pausó ${pausados.filter((p) => p.tel === MAQUINA).length} veces`);

  const alDueno = enviados.filter((e) => e.to === '34600999888');
  ok(alDueno.length === 1, 'al dueño se le avisa, y una sola vez',
    `se mandaron ${alDueno.length}`);

  const aviso = apuntados.find((a) => a.tel === MAQUINA);
  ok(Boolean(aviso), 'queda apuntado para que salga en rojo en el panel');
  ok(/131056/.test(aviso?.texto || ''),
    'diciendo cuál es el error de WhatsApp que esto evita', aviso?.texto);

  // Lo importante: a partir del tope NO sale ni un mensaje más hacia ese número.
  const alCliente = enviados.filter((e) => e.to === MAQUINA);
  // Exacto, no «como mucho»: un 0 aquí también sería «menos de 20», y
  // significaría que el bot no contesta a nadie — que es el fallo contrario y
  // peor. Doce es el tope (TURNOS_SEGUIDOS_MAX en el webhook).
  ok(alCliente.length === 12,
    'y deja de contestarle en el tope: ni 20 respuestas ni ninguna',
    `se le mandaron ${alCliente.length}`);

  ok(archivados.filter((a) => a.tel === MAQUINA).length > 0,
    'los mensajes frenados se archivan igual: callarse no es perderlos');

  // ———————————————————————————————————————————————————————————————
  console.log('\n--- y una conversación normal no se frena\n');
  limpiar();
  const PERSONA = '34611222333';
  for (const texto of [
    'Hola buenas',
    '¿tenéis folios A4?',
    '¿cuánto cuesta la caja?',
    '¿y hacéis envío a Santa Cruz?',
    'vale, gracias',
  ]) {
    await cliente(PERSONA, texto);
  }
  ok(pausados.length === 0, 'cinco turnos seguidos no paran nada', JSON.stringify(pausados));
  ok(enviados.filter((e) => e.to === '34600999888').length === 0,
    'ni molestan al dueño');

  // ———————————————————————————————————————————————————————————————
  console.log('\n=== Y si Meta ya ha cortado, el bot no insiste\n');
  limpiar();
  await acuseFallido(MAQUINA, 131056, 'Business Account, Consumer pair rate limit hit');
  const pausa = pausados.find((p) => p.tel === MAQUINA);
  ok(Boolean(pausa), 'el 131056 para esa conversación', JSON.stringify(pausados));
  ok(pausa && pausa.horas < 1,
    'media hora, no 24: es un límite que se suelta solo', String(pausa?.horas));
  ok(/131056/.test(apuntados[0]?.texto || ''),
    'y en el panel sale con su código', apuntados[0]?.texto);
  ok(/pausa/i.test(apuntados[0]?.texto || ''),
    'diciendo que el bot se ha callado, no solo que falló', apuntados[0]?.texto);

  // ———————————————————————————————————————————————————————————————
  // EL MISMO CORTE, POR EL OTRO CAMINO (4/12/2026).
  //
  // Arriba llega como ACUSE DE ENTREGA (Meta acepta y luego avisa). Pero los
  // días 2 y 4 llegó como error INMEDIATO del envío, y por ahí no se pausaba
  // nada: se pintaba en rojo y el bot seguía contestándole al mensaje
  // siguiente, alargando el corte. Este es el JSON tal cual lo devolvió Meta.
  console.log('\n--- y también cuando el corte llega al enviar, no después\n');
  limpiar();
  enviaFalla = '{"error":{"message":"(#131056) (Business Account, Consumer) pair rate limit hit",'
    + '"code":131056,"type":"OAuthException"}}';
  await cliente(MAQUINA, 'hola');
  const pausaEnvio = pausados.find((p) => p.tel === MAQUINA);
  ok(Boolean(pausaEnvio),
    'un 131056 devuelto por el propio envío también para esa conversación',
    JSON.stringify(pausados));
  ok(pausaEnvio && pausaEnvio.horas < 1, 'media hora igual', String(pausaEnvio?.horas));
  ok(apuntados.some((a) => /131056/.test(a.texto) && /pausa/i.test(a.texto)),
    'y el panel lo dice con su código y que el bot se calla',
    JSON.stringify(apuntados.map((a) => a.texto.slice(0, 90))));

  console.log('\n--- pero un fallo de envío cualquiera no pausa nada\n');
  limpiar();
  enviaFalla = '{"error":{"message":"Something went wrong","code":131000}}';
  await cliente(MAQUINA, 'hola');
  ok(pausados.length === 0, 'eso solo se apunta', JSON.stringify(pausados));
  ok(apuntados.length === 1, 'pero se apunta');
  enviaFalla = null;

  console.log('\n--- lo que NO puede pausar una conversación\n');
  limpiar();
  await acuseFallido(MAQUINA, 131026, 'Message undeliverable');
  ok(pausados.length === 0,
    'un fallo de entrega cualquiera no calla al bot', JSON.stringify(pausados));
  ok(apuntados.length === 1, 'pero sí se apunta, como siempre');

  limpiar();
  await acuseFallido('34600999888', 131042, 'Business eligibility payment issue');
  ok(pausados.length === 0, 'y un fallo del aviso al DUEÑO no pausa a nadie');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
