// Correo «tienes un mensaje SIN GRABAR» de Alquileres (Luis, 30/12/2026).
//
// Al pegar algo en la Entrada rápida, la app pide aquí un correo para dentro de
// dos horas; si antes se graba o se descarta, lo cancela. Lo guarda y lo manda
// Resend (scheduled_at), así que llega aunque la aplicación esté cerrada.
//
// Solo con sesión de Alquileres (gestión), y el destinatario es fijo.
//
// Variables: RESEND_API_KEY · ALQUILERES_SIN_GRABAR_PARA (opcional; si no,
// ofipapelsl@ofipapelsl.com) · ALQUILERES_COPIA_DE (opcional, remitente). La
// clave solo está en el sitio del bot, y por eso la app llama a ese.

const { soloNuestraWeb } = require('./origen');
const { connectLambda, getStore } = require('@netlify/blobs');
const { autoriza, superaLimite } = require('./alquileres-asistente-core');

const HORAS = 2;
const RESEND = 'https://api.resend.com/emails';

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

/** El correo: qué se pegó, a qué hora y qué hacer. */
function correo(que, ahora) {
  const hora = ahora.toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Atlantic/Canary',
  });
  const cosa = que || 'un mensaje';
  return {
    subject: `Alquileres: SIN GRABAR · ${cosa}`,
    text: `Tienes un mensaje SIN GRABAR en Alquileres: ${cosa}.\n`
      + `Se pegó el ${hora} y han pasado ${HORAS} horas.\n\n`
      + '¿Es correcto? Entra y pulsa grabar o descartar: está en rojo en el Dashboard.\n'
      + 'https://ofipapel.netlify.app/alquileres/\n',
  };
}

exports.handler = soloNuestraWeb(async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: CORS, body: 'Method Not Allowed' };

  const clave = process.env.RESEND_API_KEY;
  if (!clave) return json(500, { error: 'El envío por correo no está configurado (falta RESEND_API_KEY).' });

  let quien;
  try {
    quien = await autoriza(event, ['gestion']);
  } catch (err) {
    return json(err.status || 401, { error: err.message });
  }

  let cuerpo;
  try {
    cuerpo = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'La petición no es un JSON válido.' });
  }

  const pide = async (url, body) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const datos = await r.json().catch(() => ({}));
    if (r.ok) return json(200, { ok: true, id: datos.id });
    console.error('alquileres-sin-grabar: Resend', r.status, datos);
    // El motivo del servicio, para no tener que ir a buscarlo a los registros.
    return json(502, { error: `El servicio de correo ha contestado ${r.status}: ${datos.message || 'sin motivo'}` });
  };

  try {
    if (cuerpo.accion === 'cancelar') {
      const id = String(cuerpo.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json(400, { error: 'Identificador de correo inesperado.' });
      return await pide(`${RESEND}/${id}/cancel`);
    }
    if (cuerpo.accion !== 'programar') return json(400, { error: 'Acción desconocida.' });

    connectLambda(event);
    if (await superaLimite(getStore, 'sin-grabar', quien.uid, [{ max: 40, ventanaMs: 24 * 60 * 60 * 1000 }])) {
      return json(429, { error: 'Demasiados avisos hoy.' });
    }
    const ahora = new Date();
    const que = String(cuerpo.que || '').replace(/\s+/g, ' ').trim().slice(0, 150);
    return await pide(RESEND, {
      from: process.env.ALQUILERES_COPIA_DE || process.env.VACACIONES_COPIA_DE
        || 'Alquileres Ofipapel <onboarding@resend.dev>',
      to: [process.env.ALQUILERES_SIN_GRABAR_PARA || 'ofipapelsl@ofipapelsl.com'],
      ...correo(que, ahora),
      scheduled_at: new Date(ahora.getTime() + HORAS * 60 * 60 * 1000).toISOString(),
    });
  } catch (err) {
    console.error('alquileres-sin-grabar:', err);
    return json(502, { error: 'No se ha podido contactar con el servicio de correo.' });
  }
});
