// Puerta del hub de Ofipapel 360° (inicio.html).
//
// Corre en Netlify ANTES de servir el hub, en sus cuatro rutas y solo en
// ellas: «/», «/index.html» (build.sh copia el hub ahí para GitHub Pages),
// «/inicio» e «/inicio.html». Con una sesión válida deja pasar; sin ella
// devuelve el formulario de acceso y el mapa de aplicaciones ni se envía.
//
// No toca nada más: ni las aplicaciones (cada una conserva su contraseña),
// ni /.netlify/functions/* (el webhook de Meta, el panel del bot y el resto
// de funciones siguen públicas como hasta ahora). La comparación de rutas es
// EXACTA y distingue mayúsculas: «/Index.html» es Finanzas y no se toca.
//
// La comprobación de la cookie es la misma que netlify/functions/_hub/sesion.js
// (que no se puede cargar aquí: esto es Deno), reescrita con Web Crypto;
// scripts/probar-hub-puerta.js verifica que las dos aceptan y rechazan lo mismo.

export const RUTAS = new Set(['/', '/index.html', '/inicio', '/inicio.html']);
const COOKIE = 'hub_sesion';
const NOMBRE_OK = /^[a-z0-9_-]{1,32}$/;

function leerClaves(raw) {
  return String(raw || '')
    .split(/[;\n,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const [nombre, salt, hash] = t.split(':').map((s) => (s || '').trim());
      const n = (nombre || '').toLowerCase();
      if (!NOMBRE_OK.test(n) || !salt || !/^[0-9a-f]{64}$/i.test(hash || '')) return null;
      return { nombre: n, salt, hash: hash.toLowerCase() };
    })
    .filter(Boolean);
}

function aHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(texto) {
  return aHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
}

async function hmac(secreto, texto) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return aHex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(texto)));
}

function igual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function leerCookie(cabecera) {
  for (const trozo of String(cabecera || '').split(';')) {
    const [k, ...v] = trozo.trim().split('=');
    if (k === COOKIE) {
      try { return decodeURIComponent(v.join('=')); } catch { return ''; }
    }
  }
  return '';
}

export async function verificarToken(token, claves, secreto, ahora = Date.now()) {
  if (!token || !claves.length || secreto.length < 32) return null;
  const partes = String(token).split('.');
  if (partes.length !== 4) return null;
  const [nombre, caducaRaw, h, firma] = partes;
  const caduca = Number(caducaRaw);
  if (!Number.isFinite(caduca) || caduca < ahora) return null;
  const c = claves.find((x) => x.nombre === nombre);
  if (!c || (await sha256(`${c.salt}:${c.hash}`)).slice(0, 16) !== h) return null;
  return igual(firma, await hmac(secreto, `${nombre}.${caducaRaw}.${h}`)) ? nombre : null;
}

function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function paginaAcceso(motivo, minutos) {
  const mensajes = {
    mal: 'Clave incorrecta.',
    bloqueado: `Demasiados intentos fallidos. Espera ${Math.max(1, Number(minutos) || 15)} min y vuelve a probar.`,
    config: 'El acceso al hub todavía no está configurado en este sitio.',
  };
  const aviso = mensajes[motivo] ? `<p class="aviso" role="alert">${escapar(mensajes[motivo])}</p>` : '';
  const formulario = motivo === 'config' ? '' : `
    <form method="post" action="/.netlify/functions/hub-acceso">
      <label for="clave">Tu clave</label>
      <input id="clave" name="clave" type="password" autocomplete="current-password" required autofocus>
      <label class="recordar"><input type="checkbox" name="recordar" value="1" checked> Recordarme en este equipo (30 días)</label>
      <button type="submit">Entrar</button>
    </form>`;
  return `<!DOCTYPE html>
<html lang="es"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex"><meta name="theme-color" content="#000000">
<title>Ofipapel 360°</title>
<style>
:root{color-scheme:dark;}
*{box-sizing:border-box;margin:0;padding:0;}
body{min-height:100svh;display:flex;align-items:center;justify-content:center;padding:16px;
  background:radial-gradient(60% 50% at 50% 40%,rgba(46,204,64,.14),#000 70%) #000;
  color:#EAF5EA;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;}
main{width:min(380px,100%);padding:28px 24px;border:1px solid rgba(46,204,64,.55);border-radius:18px;
  background:rgba(5,7,13,.92);box-shadow:0 0 28px rgba(46,204,64,.25);text-align:center;}
h1{font-size:26px;font-weight:800;letter-spacing:.02em;margin-bottom:4px;}
.sub{font-size:13px;opacity:.65;margin-bottom:20px;}
form{display:flex;flex-direction:column;gap:10px;text-align:left;}
label{font-size:14px;}
input[type=password]{width:100%;padding:12px 14px;font-size:17px;border-radius:10px;border:1px solid #3a4a3a;
  background:#0b0f0b;color:#EAF5EA;}
input[type=password]:focus{outline:2px solid #2ECC40;outline-offset:1px;}
.recordar{display:flex;align-items:center;gap:8px;font-size:14px;opacity:.85;}
.recordar input{width:18px;height:18px;accent-color:#2ECC40;}
button{margin-top:6px;min-height:48px;border:0;border-radius:10px;background:#2ECC40;color:#03140a;
  font-size:17px;font-weight:700;cursor:pointer;}
button:focus-visible{outline:2px solid #fff;outline-offset:2px;}
.aviso{margin-bottom:14px;padding:10px 12px;border-radius:10px;background:rgba(255,59,48,.15);
  border:1px solid rgba(255,59,48,.6);font-size:14px;}
</style></head>
<body><main>
  <h1>Ofipapel 360°</h1>
  <p class="sub">Acceso del equipo</p>
  ${aviso}${formulario}
</main></body></html>`;
}

/**
 * Decide qué hacer con una petición. Separado del manejador para poder
 * probarlo en Node (scripts/probar-hub-puerta.js) sin Netlify.
 * Devuelve { pasa: true } o { status, html }.
 */
export async function decidir({ pathname, search, cookie, env, ahora = Date.now() }) {
  if (!RUTAS.has(pathname)) return { pasa: true };
  const claves = leerClaves(env('HUB_CLAVES'));
  const secreto = String(env('HUB_SESION_SECRETO') || '');
  if (!claves.length || secreto.length < 32) return { status: 503, html: paginaAcceso('config') };
  if (await verificarToken(leerCookie(cookie), claves, secreto, ahora)) return { pasa: true };
  const q = new URLSearchParams(search || '');
  return { status: 401, html: paginaAcceso(q.get('e'), q.get('m')) };
}

export default async (request, context) => {
  const url = new URL(request.url);
  const r = await decidir({
    pathname: url.pathname,
    search: url.search,
    cookie: request.headers.get('cookie'),
    env: (k) => Netlify.env.get(k),
  });
  if (r.pasa) return context.next();
  return new Response(r.html, {
    status: r.status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
};

export const config = { path: ['/', '/index.html', '/inicio', '/inicio.html'] };
