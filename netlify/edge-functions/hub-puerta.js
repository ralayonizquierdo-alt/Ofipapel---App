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

// «Preparar la clave» (21/12/2026, propietario: una sola clave para los tres,
// elegida por él sin que nadie más la vea). Lo calcula SU navegador: la clave
// no se envía a ningún sitio; solo sale la entrada «nombre:salt:hash» para
// pegar en HUB_CLAVES. Mismo PBKDF2 que netlify/functions/_hub/sesion.js
// (120.000 vueltas, SHA-256, 32 bytes, la sal como texto); la batería lo compara.
export async function prepararEntrada(nombre, clave) {
  const sal = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return entradaConSal(nombre, clave, sal);
}
export async function entradaConSal(nombre, clave, sal) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(sal), iterations: 120000, hash: 'SHA-256' }, base, 256);
  return `${nombre}:${sal}:${[...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function bloquePreparar() {
  return `
    <details class="preparar" open>
      <summary>Preparar la clave (para quien configura el acceso)</summary>
      <p>Escribe la clave que usaréis. Se convierte aquí mismo, en este navegador: no se envía a ningún sitio. Te da los dos valores que hay que poner en Netlify.</p>
      <label for="nueva">Clave</label><input id="nueva" type="password" autocomplete="new-password">
      <label for="nueva2">Repítela</label><input id="nueva2" type="password" autocomplete="new-password">
      <button type="button" id="preparar">Preparar</button>
      <p id="prep-aviso" class="prep-aviso" role="status"></p>
      <textarea id="prep-resultado" readonly rows="7" hidden></textarea>
    </details>
    <script>
      ${entradaConSal.toString().replace(/^export /, '')}
      ${prepararEntrada.toString().replace(/^export /, '')}
      document.getElementById('preparar').addEventListener('click', async function () {
        var a = document.getElementById('nueva').value, b = document.getElementById('nueva2').value;
        var aviso = document.getElementById('prep-aviso'), out = document.getElementById('prep-resultado');
        out.hidden = true;
        if (a !== b) { aviso.textContent = 'No coinciden.'; return; }
        if (a.length < 8) { aviso.textContent = 'Mínimo 8 caracteres.'; return; }
        aviso.textContent = 'Preparando…';
        var bytes = crypto.getRandomValues(new Uint8Array(36)), secreto = '';
        for (var i = 0; i < bytes.length; i++) secreto += 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[bytes[i] % 64];
        out.value = 'HUB_CLAVES = ' + await prepararEntrada('equipo', a) + '\\n\\nHUB_SESION_SECRETO = ' + secreto;
        out.hidden = false; out.select();
        aviso.textContent = 'Listo. En Netlify, crea esas dos variables con esos dos valores (lo que va detrás de cada «=»).';
      });
    </script>`;
}

function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function paginaAcceso(motivo, minutos, preparar = false) {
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
.preparar{margin-top:18px;text-align:left;font-size:13px;}
.preparar summary{cursor:pointer;opacity:.75;}
.preparar p{margin:8px 0;opacity:.85;line-height:1.4;}
.preparar input{width:100%;padding:10px 12px;margin:4px 0 8px;font-size:16px;border-radius:10px;border:1px solid #3a4a3a;background:#0b0f0b;color:#EAF5EA;}
.preparar button{width:100%;}
.preparar textarea{width:100%;margin-top:8px;padding:8px;font:12px monospace;border-radius:8px;background:#0b0f0b;color:#EAF5EA;border:1px solid #3a4a3a;word-break:break-all;}
.prep-aviso{min-height:1em;}
.aviso{margin-bottom:14px;padding:10px 12px;border-radius:10px;background:rgba(255,59,48,.15);
  border:1px solid rgba(255,59,48,.6);font-size:14px;}
</style></head>
<body><main>
  <h1>Ofipapel 360°</h1>
  <p class="sub">Acceso del equipo</p>
  ${aviso}${formulario}${motivo === 'config' || preparar ? bloquePreparar() : ''}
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
  const q = new URLSearchParams(search || '');
  if (!claves.length || secreto.length < 32) return { status: 503, html: paginaAcceso('config') };
  if (await verificarToken(leerCookie(cookie), claves, secreto, ahora)) return { pasa: true };
  return { status: 401, html: paginaAcceso(q.get('e'), q.get('m'), q.get('preparar') === '1') };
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
