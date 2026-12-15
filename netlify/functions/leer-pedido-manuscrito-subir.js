// Primer paso de la lectura con IA (control-pedidos.html): recibe la foto o el
// PDF y lo deja en Netlify Blobs para que leer-pedido-manuscrito-background.js
// lo recoja por su jobId.
//
// Por qué existe: las Background Functions de Netlify rechazan con 413 todo
// cuerpo de más de ~256 KB (comprobado en producción el 2026-10-03: 200 KB →
// 202, 250 KB → 413). Una foto de móvil, aun reducida, y casi cualquier PDF de
// factura pasan de eso. Las funciones normales admiten hasta 6 MB, así que el
// fichero entra por aquí y a la de segundo plano solo le llega el jobId.
const { connectLambda, getStore } = require('@netlify/blobs');
const { sesionSupabase, reclamaTrabajo } = require('./auth-sesion');

const STORE_NAME = 'pedidos-manuscritos';
const JOB_ID_OK = /^[A-Za-z0-9-]{8,64}$/;
const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const MAX_BASE64 = 4 * 1024 * 1024; // por envío (el cuerpo de una función normal no pasa de 6 MB)
const MAX_PARTES = 8; // un PDF grande llega en varios trozos: hasta ~24 MB en base64 (~18 MB de fichero)
const CABECERAS = { 'content-type': 'application/json', 'cache-control': 'no-store' };
const responde = (statusCode, cuerpo) => ({ statusCode, headers: CABECERAS, body: JSON.stringify(cuerpo) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

  // Sesión de Supabase de una cuenta de la casa (auditoría 15/12/2026; antes,
  // un token fijo que iba en el HTML público). Ver auth-sesion.js.
  let usuario;
  try {
    usuario = await sesionSupabase(event);
  } catch (err) {
    return responde(err.status || 401, { error: err.message });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return responde(400, { error: 'JSON inválido' });
  }
  const { jobId, imagenBase64, mediaType } = payload;
  const partes = Number(payload.partes) || 1;
  const parte = Number(payload.parte) || 0;
  if (!Number.isInteger(partes) || partes < 1 || partes > MAX_PARTES || !Number.isInteger(parte) || parte < 0 || parte >= partes) {
    return responde(400, { error: 'Trozo no válido' });
  }
  if (typeof jobId !== 'string' || !JOB_ID_OK.test(jobId)) return responde(400, { error: 'Falta jobId o no es válido' });
  if (typeof imagenBase64 !== 'string' || !imagenBase64) return responde(400, { error: 'Falta el fichero' });
  if (!TIPOS_OK.includes(mediaType)) return responde(400, { error: `Formato no admitido: ${mediaType || 'desconocido'}` });
  if (imagenBase64.length > MAX_BASE64) {
    return responde(413, { error: 'El trozo es demasiado grande.' });
  }

  connectLambda(event);
  try {
    const store = getStore(STORE_NAME);
    await reclamaTrabajo(store, jobId, usuario);
    if (partes === 1) await store.setJSON('entrada-' + jobId, { imagenBase64, mediaType, subido: new Date().toISOString() });
    else {
      await store.setJSON(`entrada-${jobId}-${parte}`, { trozo: imagenBase64 });
      if (parte === 0) await store.setJSON('entrada-' + jobId, { partes, mediaType, subido: new Date().toISOString() });
    }
  } catch (err) {
    if (err.status) return responde(err.status, { error: err.message });
    return responde(502, { error: `No se pudo guardar el fichero: ${err.message}` });
  }
  return responde(200, { ok: true });
};
