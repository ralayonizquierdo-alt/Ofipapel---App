// EL REINTENTO DEL AVISO AL DUEÑO NO PUEDE ENGENDRAR OTRO (4/12/2026).
//
//   node scripts/probar-bucle-aviso-dueno.js
//
// «Siguen sin llegarme los avisos de escalada» (propietario), una semana
// después de darlo por arreglado. Lo que había debajo:
//
//   1. El aviso al dueño por plantilla falla → el `failed` entra por el
//      webhook → se reintenta en TEXTO LIBRE. Eso es del 26/11 y está bien.
//   2. Pero Meta devuelve 200 cuando ACEPTA ese texto libre, no cuando lo
//      entrega. Fuera de la ventana de 24 h lo acepta y lo descarta.
//   3. Ese `failed` vuelve por el MISMO webhook, entra por el mismo sitio,
//      ve que es el dueño… y manda otro reintento.
//
// El comentario que lo amparaba decía «el texto libre devuelve su fallo en el
// momento y se apunta, sin bucle» — la misma frase falsa que borramos el
// 26/11, un piso más abajo. Y como Netlify atiende varias llamadas a la vez,
// no salía un bucle plano: se multiplicaba. Registros del 4/12: 85 llamadas
// al webhook en cinco minutos (7, 11, 30, 35 por minuto) y el resto del día a
// cero, parando en seco al cortar Meta el número por ritmo.
//
// Lo que se mide aquí es el EFECTO, no que las frases encajen: cuántos
// mensajes salen hacia el dueño. Con su otra mitad, que es la mitad que
// importa: el primer aviso SÍ se reintenta, porque para eso está.
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
const SECRETO = 's';
const DUENO = '34600999888';
process.env.WHATSAPP_APP_SECRET = SECRETO;
process.env.OWNER_WHATSAPP_NUMBER = DUENO;

let fallos = 0;
let enviados = [];
let apuntados = [];

// Las marcas de reintento, de verdad: un conjunto por wamid, como el Upstash.
let reintentos = new Set();
let cuenta = 0;
let hayRedis = true;

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === '@netlify/blobs') {
    return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  }
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (to, m) => {
        enviados.push({ to, m });
        // Meta ACEPTA (200) y devuelve su wamid. Que luego lo entregue o no,
        // esto no lo sabe — que es justo el fallo que se está probando.
        return { ok: true, wamid: `wamid.reintento${enviados.length}` };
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
      marcarEntrega: async () => {},
      pauseBot: async () => {},
      olvidarRitmo: async () => {},
      registrarFalloDelBot: async (texto, tel) => { apuntados.push({ texto, tel }); },
      marcarReintentoAlDueno: async (wamid) => { if (hayRedis && wamid) reintentos.add(wamid); },
      // Falla CERRADO: sin Redis dice que sí lo fue, y así no se reintenta.
      fueUnReintentoAlDueno: async (wamid) => (hayRedis ? reintentos.has(wamid) : true),
      contarReintentoAlDueno: async () => (hayRedis ? (cuenta += 1) : Infinity),
    };
  }
  return m;
};
const wh = require(path.join(RAIZ, 'netlify/functions/whatsapp-webhook.js'));
Module.prototype.require = orig;

global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '{}' });

async function acuseFallido(id, destinatario, code, title) {
  const body = JSON.stringify({
    entry: [{
      changes: [{
        value: {
          statuses: [{
            id, status: 'failed', timestamp: String(Math.floor(Date.now() / 1000)),
            recipient_id: destinatario,
            errors: [{ code, title }],
          }],
        },
      }],
    }],
  });
  await wh.handler({
    httpMethod: 'POST',
    headers: { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(Buffer.from(body, 'utf8')).digest('hex')}` },
    body,
  });
}

const limpiar = () => { enviados = []; apuntados = []; reintentos = new Set(); cuenta = 0; hayRedis = true; };
const alDueno = () => enviados.filter((e) => e.to === DUENO && !e.plantilla);

const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `  — ${extra}`}`);
  if (!cond) fallos += 1;
};

(async () => {
  console.log('\n=== El aviso que falla SÍ se reintenta (para eso está)\n');
  limpiar();
  await acuseFallido('wamid.plantilla1', DUENO, 131047, 'Re-engagement message');
  ok(alDueno().length === 1, 'sale el reintento en texto libre', `salieron ${alDueno().length}`);
  ok(/pide hablar con una persona/i.test(alDueno()[0]?.m || ''), 'con lo que hace falta saber');
  ok(apuntados.length === 1, 'y queda apuntado en el panel');

  console.log('\n=== Pero el fallo DE ESE REINTENTO no engendra otro\n');
  // Esto es el bucle: Meta aceptó el reintento (wamid.reintento1) y luego lo
  // descartó, así que su `failed` vuelve por el mismo webhook.
  await acuseFallido('wamid.reintento1', DUENO, 131047, 'Re-engagement message');
  ok(alDueno().length === 1, 'NO sale un segundo reintento', `salieron ${alDueno().length} en total`);
  ok(apuntados.length === 2, 'pero el fallo se apunta igual: callarse no es esconderlo');

  console.log('\n--- y por mucho que Meta lo repita, sigue sin arrancar\n');
  // El bucle de verdad es éste: el MISMO fallo del MISMO reintento volviendo
  // una y otra vez (Meta reenvía los acuses que no damos por recibidos).
  for (let i = 0; i < 12; i += 1) {
    await acuseFallido('wamid.reintento1', DUENO, 131047, 'Re-engagement message');
  }
  ok(alDueno().length === 1,
    'doce acuses del reintento y sigue habiendo UN solo reintento',
    `salieron ${alDueno().length}`);

  console.log('\n=== El tope, por si un día no hay wamid que reconocer\n');
  limpiar();
  for (let i = 1; i <= 10; i += 1) {
    await acuseFallido(`wamid.plantilla${i}`, DUENO, 131047, 'Re-engagement message');
  }
  ok(alDueno().length === 3,
    'como mucho tres reintentos en la ventana, no diez',
    `salieron ${alDueno().length}`);

  console.log('\n=== Si Meta ya ha cortado por ritmo, no se insiste\n');
  limpiar();
  await acuseFallido('wamid.plantillaX', DUENO, 131056, 'pair rate limit hit');
  ok(alDueno().length === 0,
    'un 131056 al dueño no dispara reintento: insistir alarga el corte',
    JSON.stringify(alDueno()));
  ok(apuntados.length === 1, 'y aun así queda apuntado con su código');
  ok(/131056/.test(apuntados[0]?.texto || ''), 'con el código dentro', apuntados[0]?.texto);

  console.log('\n=== Sin Upstash se falla CERRADO (al revés que el turno)\n');
  // Aquí lo peor no es un cliente mudo: es quemar el número con el que
  // hablamos con todos. Un aviso perdido es lo que ya pasaba.
  limpiar();
  hayRedis = false;
  await acuseFallido('wamid.plantillaZ', DUENO, 131047, 'Re-engagement message');
  ok(alDueno().length === 0, 'sin poder comprobarlo, no se reintenta', JSON.stringify(alDueno()));
  ok(apuntados.length === 1, 'pero el fallo se apunta igual');

  console.log('\n=== Y a un CLIENTE no se le reescribe nunca\n');
  limpiar();
  await acuseFallido('wamid.cliente1', '34611222333', 131047, 'Re-engagement message');
  ok(enviados.length === 0, 'eso es cosa de una persona, no del bot', JSON.stringify(enviados));
  ok(apuntados[0]?.tel === '34611222333', 'con su teléfono, para encontrarlo en el panel');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
