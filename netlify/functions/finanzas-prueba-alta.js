// Alta del usuario de la COPIA DE PRUEBA de Finanzas (finanzas-prueba.html),
// 10/12/2026, a petición del propietario: un usuario y una contraseña propios,
// creados desde la propia copia, sin pasar por la app de verdad.
//
// Reglas:
//  - SOLO UNA VEZ. La tabla fin_prueba admite una única fila (plaza = 1):
//    en cuanto hay usuario de prueba, esta función ya no crea nada más.
//    La plaza se reserva ANTES de crear la cuenta, así dos altas a la vez no
//    pueden colarse las dos.
//  - La cuenta solo entra en la COPIA: lee y guarda en prueba_registros y
//    prueba_app_sync (copia de las reales). Las tablas reales no la dejan
//    entrar porque no está en fin_miembros. Lo garantiza la base de datos.
//  - No puede llamarse como una cuenta real (admin, luis, rober, monica…).
//
// GET  → { libre: true|false }
// POST { usuario, password } → { ok: true, usuario } o { error }
//
// Por REST y no con el SDK, por el mismo motivo que admin-users.js: el SDK
// arrastra Realtime y en el Lambda revienta buscando WebSocket.

const { soloNuestraWeb } = require('./origen');
const SUPA_URL = 'https://agjmciudnnginqybnogh.supabase.co';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const respond = (statusCode, body) => ({ statusCode, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function cabeceras(key, extra = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra };
}

async function hayUsuarioDePrueba(key) {
  const r = await fetch(`${SUPA_URL}/rest/v1/fin_prueba?select=email`, { headers: cabeceras(key) });
  if (!r.ok) throw new Error('fin_prueba ' + r.status);
  const filas = await r.json();
  return filas.length > 0;
}

exports.handler = soloNuestraWeb(async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS, body: '' };
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return respond(500, { error: 'Falta SUPABASE_SERVICE_ROLE_KEY en este sitio' });

  try {
    if (event.httpMethod === 'GET') return respond(200, { libre: !(await hayUsuarioDePrueba(key)) });
    if (event.httpMethod !== 'POST') return respond(405, { error: 'Method not allowed' });

    let body = {};
    try { body = JSON.parse(event.body || '{}'); } catch { return respond(400, { error: 'Datos no válidos' }); }
    const usuario = String(body.usuario || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!/^[a-z0-9._-]{3,20}$/.test(usuario)) return respond(400, { error: 'El usuario: de 3 a 20 letras o números, sin espacios ni tildes' });
    if (password.length < 8) return respond(400, { error: 'La contraseña tiene que tener al menos 8 caracteres' });
    const email = `${usuario}@ofipapel.internal`;

    // Que no sea el nombre de una cuenta real de Finanzas
    const rm = await fetch(`${SUPA_URL}/rest/v1/fin_miembros?select=email&email=eq.${encodeURIComponent(email)}`, { headers: cabeceras(key) });
    if (!rm.ok) throw new Error('fin_miembros ' + rm.status);
    if ((await rm.json()).length) return respond(409, { error: 'Ese usuario es de la app de verdad. Elige otro nombre.' });

    // 1) Reservar la plaza (solo hay una)
    const rr = await fetch(`${SUPA_URL}/rest/v1/fin_prueba`, {
      method: 'POST', headers: cabeceras(key, { Prefer: 'return=minimal' }),
      body: JSON.stringify({ plaza: 1, email }),
    });
    if (rr.status === 409) return respond(409, { error: 'El usuario de prueba ya está creado. Entra con él.' });
    if (!rr.ok) throw new Error('reservar plaza ' + rr.status + ' ' + (await rr.text()));

    // 2) Crear la cuenta; si falla, se suelta la plaza
    const rc = await fetch(`${SUPA_URL}/auth/v1/admin/users`, {
      method: 'POST', headers: cabeceras(key),
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    if (!rc.ok) {
      const txt = await rc.text();
      await fetch(`${SUPA_URL}/rest/v1/fin_prueba?plaza=eq.1`, { method: 'DELETE', headers: cabeceras(key) });
      if (/already|registered|exists/i.test(txt)) return respond(409, { error: 'Ese usuario ya existe en el sistema. Elige otro nombre.' });
      throw new Error('crear cuenta ' + rc.status + ' ' + txt);
    }
    return respond(200, { ok: true, usuario });
  } catch (err) {
    console.error('finanzas-prueba-alta:', err.message);
    return respond(500, { error: 'No se ha podido hacer el alta. Inténtalo otra vez en un momento.' });
  }
});
