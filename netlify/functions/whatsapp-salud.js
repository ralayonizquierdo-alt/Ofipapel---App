// Estado del bot de WhatsApp para Virgilio, el vigilante del ERP (Rober, 2/12/2026: «Virgilio debe vigilar también que
// los demás hacen su trabajo y nada se cae, incluido el bot de WhatsApp»).
//
// GET /.netlify/functions/whatsapp-salud  →  { ok, problemas: [...], sitio, commit, ... }
// El ERP lo consulta cada 10 minutos (pg_net). No devuelve datos de clientes ni secretos: solo si cada pieza responde.
// Comprueba: que el sitio tenga las variables del bot, que el token de Meta siga valiendo (una consulta de lectura a la
// Graph API, sin mandar nada), que Upstash conteste, si el bot está en pausa general y su último fallo registrado.

const { isConfigured, getUltimoFallo, getPausaGlobal } = require('./conversation-store');

const GRAPH_API_VERSION = 'v20.0';

async function tokenDeMetaVale() {
  const token = process.env.WHATSAPP_TOKEN;
  const id = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !id) return { ok: false, motivo: 'faltan WHATSAPP_TOKEN o WHATSAPP_PHONE_NUMBER_ID en este sitio' };
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    const r = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${id}?fields=id`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (r.ok) return { ok: true };
    const cuerpo = await r.json().catch(() => ({}));
    return { ok: false, motivo: `Meta responde ${r.status}: ${String(cuerpo?.error?.message || '').slice(0, 120)}` };
  } catch (e) {
    return { ok: false, motivo: `no se pudo hablar con Meta (${String(e?.name || e).slice(0, 60)})` };
  }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Método no permitido' };
  const problemas = [];
  if (!process.env.ANTHROPIC_API_KEY) problemas.push('Falta ANTHROPIC_API_KEY: el bot no puede pensar las respuestas.');
  if (!process.env.WHATSAPP_APP_SECRET) problemas.push('Falta WHATSAPP_APP_SECRET.');
  const meta = await tokenDeMetaVale();
  if (!meta.ok) problemas.push(`El token de WhatsApp (Meta) no vale: ${meta.motivo}.`);

  // LOS AVISOS AL DUEÑO, QUE SON LO QUE MÁS VECES SE HA CAÍDO EN SILENCIO
  // (4/12/2026). Sin plantilla, un aviso de escalado solo llega si el dueño le
  // ha escrito al bot en las últimas 24 h — y salta justo cuando no lo hace.
  // Sin Resend u OWNER_EMAIL no hay segundo camino, y hasta hoy eso no se veía
  // en ningún sitio: la función se volvía sin hacer nada.
  if (!process.env.OWNER_WHATSAPP_NUMBER) {
    problemas.push('Falta OWNER_WHATSAPP_NUMBER: no hay a quién avisar cuando un cliente pide una persona.');
  } else if (!process.env.OWNER_ALERT_TEMPLATE) {
    problemas.push('Falta OWNER_ALERT_TEMPLATE: los avisos al dueño solo llegan dentro de la ventana de 24 h de Meta.');
  }
  if (!process.env.RESEND_API_KEY || !process.env.OWNER_EMAIL) {
    problemas.push(
      `El aviso por correo no está configurado (falta ${!process.env.RESEND_API_KEY ? 'RESEND_API_KEY' : 'OWNER_EMAIL'}):`
        + ' si WhatsApp falla, no queda ningún otro camino.'
    );
  }

  let pausa = null;
  let fallo = null;
  if (!isConfigured()) {
    problemas.push('Upstash no está configurado: no se guardan conversaciones.');
  } else {
    pausa = await getPausaGlobal();
    fallo = await getUltimoFallo();
    if (pausa) problemas.push(`El bot está en PAUSA general${pausa.motivo ? ` («${String(pausa.motivo).slice(0, 80)}»)` : ''}.`);
  }
  const falloReciente = fallo && Date.now() - Number(fallo.cuando || 0) < 2 * 3600 * 1000;
  if (falloReciente) problemas.push(`El bot falló al contestar hace poco: ${String(fallo.mensaje || '').slice(0, 120)}.`);

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify({
      ok: problemas.length === 0,
      problemas,
      sitio: process.env.SITE_NAME || null,
      commit: (process.env.COMMIT_REF || '').slice(0, 7) || null,
      pausa_general: Boolean(pausa),
      ultimo_fallo_en: fallo?.cuando ? new Date(Number(fallo.cuando)).toISOString() : null,
      comprobado_en: new Date().toISOString(),
    }),
  };
};
