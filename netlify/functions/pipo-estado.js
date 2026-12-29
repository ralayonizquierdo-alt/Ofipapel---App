// Estado del día de Pipo para la tarjeta del hub.
//
//   GET  → solo con sesión del hub (cookie de la puerta). Devuelve lo último
//          que escribió Pipo y el enlace a su WhatsApp (PIPO_WHATSAPP).
//   PUT/POST → solo Pipo, con «Authorization: Bearer <PIPO_TOKEN>». Guarda
//          el JSON tras limpiarlo: solo los campos que pinta la tarjeta y nada
//          que parezca un teléfono o un correo (ver limpiarEstadoPipo).
//
// El hub solo LEE. Formato y ejemplo en docs/hub-acceso.md.

const { connectLambda, getStore } = require('@netlify/blobs');
const S = require('./_hub/sesion');

const CLAVE = 'estado';

function json(statusCode, datos) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(datos),
  };
}

exports.handler = async (event) => {
  const metodo = event.httpMethod;
  const h = event.headers || {};

  if (metodo === 'PUT' || metodo === 'POST') {
    if (!S.tokenPipoValido(h.authorization || h.Authorization)) return json(401, { error: 'token' });
    let entrada;
    try {
      const crudo = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body;
      if (String(crudo || '').length > 20000) return json(413, { error: 'demasiado grande' });
      entrada = JSON.parse(crudo || '{}');
    } catch {
      return json(400, { error: 'JSON no válido' });
    }
    const { errores, estado } = S.limpiarEstadoPipo(entrada);
    if (errores.length) return json(400, { error: 'datos no válidos', errores });
    connectLambda(event);
    const guardado = { ...estado, actualizado: new Date().toISOString() };
    await getStore('pipo').setJSON(CLAVE, guardado);
    return json(200, { ok: true, guardado });
  }

  if (metodo !== 'GET') return json(405, { error: 'método' });
  if (!S.sesionDe(event)) return json(401, { error: 'sin sesión' });

  connectLambda(event);
  const estado = await getStore('pipo').get(CLAVE, { type: 'json' }).catch(() => null);
  const enlace = S.enlacePipo();
  if (!estado) return json(200, { configurado: false, enlace });
  return json(200, { configurado: true, ...estado, enlace });
};
