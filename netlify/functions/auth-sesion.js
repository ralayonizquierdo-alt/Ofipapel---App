// Comprobación de la sesión de Supabase («App Bancos») para las funciones que
// gastan en IA: el chat de Finanzas (chat-assistant.js) y la lectura con IA de
// Compras (leer-pedido-manuscrito-*, revisar-diferencias-background).
//
// Auditoría 15/12/2026: hasta ahora bastaba un token fijo que viajaba dentro
// del HTML público (o, si faltaba la variable, uno conocido escrito en el
// repo): cualquiera podía copiarlo y gastar en Anthropic. Ahora la página manda
// el token de la sesión de la persona (`Authorization: Bearer …`) y aquí se le
// pregunta a Supabase de quién es. Solo valen las cuentas de la casa
// (`@ofipapel.internal`, que es como se crean todas). Falla CERRADO: si
// Supabase no contesta, no se lee nada, pero tampoco se gasta.
//
// Se valida con `GET /auth/v1/user` en vez de comprobar la firma aquí: no hace
// falta ningún secreto (la clave publicable ya va en las páginas) y funciona
// igual tenga el proyecto claves JWT simétricas o asimétricas.

const SUPA_URL = 'https://agjmciudnnginqybnogh.supabase.co';
// Clave publicable: la misma que va dentro de Index.html. No es un secreto.
const SUPA_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_LaJCCCGsN2VIXFDFAxEb6g_eEZHh3j6';
const DOMINIO = '@ofipapel.internal';

class ErrorSesion extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Un mismo token se comprueba una vez por minuto como mucho: el sondeo del
// estado de una lectura pregunta cada pocos segundos.
const vistos = new Map();
const CACHE_MS = 60 * 1000;

function tokenDe(event) {
  const h = event.headers || {};
  const cab = h.authorization || h.Authorization || '';
  return cab.replace(/^Bearer\s+/i, '').trim();
}

/** Devuelve { id, email } de la sesión o lanza ErrorSesion (401/403). */
async function sesionSupabase(event) {
  const token = tokenDe(event);
  if (!token || token.length > 4096) throw new ErrorSesion(401, 'Hace falta iniciar sesión.');

  const enCache = vistos.get(token);
  if (enCache && enCache.hasta > Date.now()) return enCache.usuario;

  let resp;
  try {
    resp = await fetch(`${SUPA_URL}/auth/v1/user`, {
      headers: { apikey: SUPA_KEY, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ErrorSesion(401, 'No se ha podido comprobar la sesión. Inténtalo otra vez.');
  }
  if (!resp.ok) throw new ErrorSesion(401, 'La sesión ha caducado. Vuelve a entrar.');

  const datos = await resp.json().catch(() => ({}));
  const email = String(datos.email || '').toLowerCase();
  if (!datos.id || !email.endsWith(DOMINIO)) throw new ErrorSesion(403, 'Esta cuenta no tiene acceso.');

  const usuario = { id: datos.id, email };
  if (vistos.size > 500) vistos.clear();
  vistos.set(token, { usuario, hasta: Date.now() + CACHE_MS });
  return usuario;
}

/**
 * Liga un trabajo de lectura (jobId) a quien lo empezó, para que nadie más
 * pueda recoger su resultado: lleva clientes, líneas e importes. El primero
 * que lo usa se lo queda; si ya es de otro, lanza 403.
 */
async function reclamaTrabajo(store, jobId, usuario) {
  const clave = `dueno-${jobId}`;
  const dueno = await store.get(clave, { type: 'json' }).catch(() => null);
  if (dueno && dueno.id !== usuario.id) throw new ErrorSesion(403, 'Ese trabajo no es tuyo.');
  if (!dueno) await store.setJSON(clave, { id: usuario.id, desde: new Date().toISOString() });
}

module.exports = { sesionSupabase, reclamaTrabajo, ErrorSesion, tokenDe };
