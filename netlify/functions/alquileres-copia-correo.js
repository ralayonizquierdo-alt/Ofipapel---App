// Copia de seguridad de Alquileres por correo (Luis, 16/11/2026: «me la puedes
// enviar por correo para guardarlas en un archivo?»).
//
// La app arma la copia (el mismo .json que «Descargar copia»), la descarga y la
// manda aquí; esta función la envía como adjunto por Resend. Un navegador no
// puede mandar un correo con un fichero adjunto por sí solo.
//
// ─── Quién puede llamarla ───────────────────────────────────────────────────
// Igual que «Preguntar a la aplicación» (alquileres-asistente.js): solo con el
// **token de sesión de Firebase** de alguien que ha entrado en Alquileres con
// contraseña (firma RS256 contra las claves públicas de Google, proyecto
// `ofipapelvv`, caducidad). El destinatario es fijo: nadie puede usarla para
// mandar correos a otra dirección.
//
// Variables de entorno (sitio `ofipapel`):
//   RESEND_API_KEY          la misma que usa avisos-pedidos.mjs.
//   ALQUILERES_COPIA_PARA   opcional, uno o varios separados por comas; si no está, ofipapelsl@ofipapelsl.com y compras@ofipapelsl.com.
//   ALQUILERES_COPIA_DE     opcional; remitente verificado en Resend. Sin él se
//                           usa el de pruebas de Resend, que SOLO entrega en el
//                           correo con el que se abrió la cuenta de Resend.

const { soloNuestraWeb } = require('./origen');
const { connectLambda, getStore } = require('@netlify/blobs');
const { autoriza, superaLimite } = require('./alquileres-asistente-core');

/** Uno o varios correos, separados por comas (Luis, 16/11/2026: «puede ir a dos correos?»). */
const PARA = (process.env.ALQUILERES_COPIA_PARA || 'ofipapelsl@ofipapelsl.com,compras@ofipapelsl.com')
  .split(',').map((s) => s.trim()).filter(Boolean);
const DE = process.env.ALQUILERES_COPIA_DE || 'Alquileres Ofipapel <onboarding@resend.dev>';
/** Una función normal de Netlify no admite cuerpos de más de 6 MB. */
const MAX_BASE64 = 5.5 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const json = (statusCode, body) => ({
  statusCode,
  headers: { ...CORS, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

// La sesión y el rol se comprueban con `autoriza` de alquileres-asistente-core.js.

exports.handler = soloNuestraWeb(async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: CORS, body: 'Method Not Allowed' };

  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) return json(500, { error: 'El envío por correo no está configurado (falta RESEND_API_KEY).' });

  // Solo «gestion» (auditoría 15/12/2026): la copia lleva huéspedes y dinero,
  // y la pantalla solo la hace Luis o Rober.
  let quien;
  try {
    quien = await autoriza(event, ['gestion']);
  } catch (err) {
    return json(err.status || 401, { error: err.message });
  }
  connectLambda(event);
  if (await superaLimite(getStore, 'copia', quien.uid, [
    { max: 5, ventanaMs: 60 * 60 * 1000 },
    { max: 10, ventanaMs: 24 * 60 * 60 * 1000 },
  ])) return json(429, { error: 'Ya se han enviado varias copias seguidas. Espera un rato.' });

  let cuerpo;
  try {
    cuerpo = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'La petición no es un JSON válido.' });
  }
  const nombre = String(cuerpo.nombre || '');
  const contenido = String(cuerpo.contenido || '');
  if (!/^alquileres-copia-\d{8}-\d{4}\.json$/.test(nombre)) return json(400, { error: 'Nombre de copia inesperado.' });
  if (!contenido || contenido.length > MAX_BASE64) return json(413, { error: 'La copia es demasiado grande para el correo.' });
  const registros = Number(cuerpo.registros) || 0;
  const quienLaHace = quien.email.replace(/@.*/, '') || 'la app';
  // Asunto con la app y el periodo que cubre (Luis, 16/11/2026: «Alquileres:
  // copia seguridad desde hasta»): desde la copia anterior hasta hoy.
  const hasta = nombre.slice(17, 25).replace(/(\d{4})(\d{2})(\d{2})/, '$3/$2/$1');
  const fechaDesde = new Date(String(cuerpo.desde || ''));
  const desde = Number.isNaN(fechaDesde.getTime()) ? ''
    : fechaDesde.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Atlantic/Canary' });
  const asunto = desde
    ? `Alquileres: copia de seguridad desde ${desde} hasta ${hasta}`
    : `Alquileres: copia de seguridad hasta ${hasta} (la primera)`;

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: DE,
        to: PARA,
        subject: asunto,
        text: `Copia de seguridad de Alquileres, hecha por ${quienLaHace}.\n\n`
          + `Fichero adjunto: ${nombre}${registros ? ` (${registros} registros)` : ''}.\n`
          + 'Guárdalo en la carpeta de copias. Se manda sola cada 15 días al abrir la aplicación.',
        attachments: [{ filename: nombre, content: contenido }],
      }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      console.error('alquileres-copia-correo: Resend', resp.status, err);
      return json(502, { error: err.message || `El servicio de correo ha contestado ${resp.status}.` });
    }
    return json(200, { ok: true, para: PARA.join(" y ") });
  } catch (err) {
    console.error('alquileres-copia-correo:', err);
    return json(502, { error: 'No se ha podido contactar con el servicio de correo.' });
  }
});
