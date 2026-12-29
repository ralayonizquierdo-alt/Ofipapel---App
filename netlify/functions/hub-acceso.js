// Entrada y salida del hub (inicio.html). Ver netlify/functions/_hub/sesion.js
// y docs/hub-acceso.md.
//
//   POST (formulario de la puerta: clave, recordar) → comprueba la clave con
//        freno de 10 fallos / 15 min por IP, pone la cookie y vuelve a «/».
//   GET ?salir=1 → borra la cookie y vuelve a «/» (la puerta).
//
// Siempre responde con una redirección a «/», que es donde la puerta
// (netlify/edge-functions/hub-puerta.js) enseña el hub o el formulario; el
// motivo de un rechazo viaja en la URL (?e=mal|bloqueado|config), nunca la clave.

const { connectLambda, getStore } = require('@netlify/blobs');
const S = require('./_hub/sesion');

function volver(query, cookie) {
  const headers = { Location: `/${query || ''}`, 'Cache-Control': 'no-store' };
  if (cookie) headers['Set-Cookie'] = cookie;
  return { statusCode: 303, headers, body: '' };
}

function leerFormulario(event) {
  const crudo = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : String(event.body || '');
  if (crudo.length > 2000) return {};
  const p = new URLSearchParams(crudo);
  return { clave: p.get('clave') || '', recordar: p.get('recordar') === '1' };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'GET') {
    const q = event.queryStringParameters || {};
    if (q.salir) return volver('', S.cookieBorrada());
    return volver('');
  }
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: { Allow: 'GET, POST' }, body: '' };
  if (!S.mismoOrigen(event)) return { statusCode: 403, body: 'Origen no permitido' };

  const cfg = S.configuracion();
  if (!cfg.lista) return volver('?e=config');

  let store = null;
  try {
    connectLambda(event);
    store = getStore('hub-acceso');
  } catch (e) {
    console.error('hub-acceso: sin Blobs, el freno de intentos no funciona', e.message);
  }
  const ip = S.ipDe(event);

  if (store) {
    const espera = await S.esperaPorFallos(store, ip);
    if (espera > 0) return volver(`?e=bloqueado&m=${Math.ceil(espera / 60)}`);
  }

  const { clave, recordar } = leerFormulario(event);
  const quien = S.quienEs(clave, cfg.claves);
  if (!quien) {
    if (store) await S.anotarFallo(store, ip).catch(() => {});
    console.log('hub-acceso: clave incorrecta');
    return volver('?e=mal');
  }
  if (store) await S.limpiarFallos(store, ip);
  console.log(`hub-acceso: entra ${quien.nombre}`);
  const token = S.crearToken(quien, cfg.secreto, S.caducidad(recordar));
  return volver('', S.cookieSesion(token, recordar));
};
