// Proxy server-side para el "Asistente IA" de Index.html.
//
// Antes, cada usuario pegaba su propia API key de Anthropic en el navegador
// y el navegador llamaba directamente a api.anthropic.com (con el header
// "anthropic-dangerous-direct-browser-access") — la key quedaba expuesta en
// el Network tab/devtools y en localStorage de cada equipo. Esta función
// mueve la llamada al servidor: la key vive solo aquí, como variable de
// entorno, igual que ya se hacía para el agente de WhatsApp.
//
// Variables de entorno necesarias (Netlify > Site settings > Environment variables):
//   ANTHROPIC_API_KEY   la misma que ya usan las funciones de WhatsApp
//   (CHAT_ASSISTANT_TOKEN ya no se usa desde el 15/12/2026: el chat exige la
//   sesión de Supabase de quien pregunta, ver auth-sesion.js. Se puede borrar.)
//
// Límite de peticiones: best-effort en memoria (se reinicia si la función
// se "enfría"), pensado solo para acotar el coste ante un uso indebido, no
// como control de acceso.

const { soloNuestraWeb } = require('./origen');
const { sesionSupabase, reclamaTrabajo } = require('./auth-sesion');

const CLAUDE_MODEL = 'claude-haiku-4-5-20251001';
const MAX_TOKENS = 1024;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_PER_IP = 20;
const requestsByIp = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const entry = requestsByIp.get(ip);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    requestsByIp.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX_PER_IP;
}

function clientIp(event) {
  return (
    event.headers['x-nf-client-connection-ip'] ||
    (event.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    'unknown'
  );
}

exports.handler = soloNuestraWeb(async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: CORS_HEADERS, body: 'Method Not Allowed' };
  }

  // Sesión de Supabase de una cuenta de la casa (auditoría 15/12/2026). Antes
  // era CHAT_ASSISTANT_TOKEN, que viajaba en Index.html (público) y además era
  // opcional: sin la variable, el chat quedaba abierto a cualquiera.
  try {
    await sesionSupabase(event);
  } catch (err) {
    return { statusCode: err.status || 401, headers: CORS_HEADERS, body: JSON.stringify({ error: err.message }) };
  }

  const ip = clientIp(event);
  if (isRateLimited(ip)) {
    return { statusCode: 429, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Demasiadas peticiones, inténtalo más tarde' }) };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Asistente no configurado (falta ANTHROPIC_API_KEY)' }) };
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch (err) {
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'JSON inválido' }) };
  }

  const { system, messages } = payload;
  if (!Array.isArray(messages) || !messages.length) {
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Falta "messages"' }) };
  }

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: MAX_TOKENS,
        system: typeof system === 'string' ? system : undefined,
        messages,
      }),
    });

    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      return { statusCode: resp.status, headers: CORS_HEADERS, body: JSON.stringify({ error: err.error?.message || 'Error de Claude API' }) };
    }

    const data = await resp.json();
    const reply = data.content?.find((block) => block.type === 'text')?.text?.trim() || '(Sin respuesta)';
    return { statusCode: 200, headers: CORS_HEADERS, body: JSON.stringify({ reply }) };
  } catch (err) {
    console.error('Fallo llamando a Claude desde chat-assistant:', err);
    return { statusCode: 502, headers: CORS_HEADERS, body: JSON.stringify({ error: 'No se pudo contactar con Claude' }) };
  }
});
