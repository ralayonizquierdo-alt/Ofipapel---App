// Puerta del hub (inicio.html): claves por persona y sesión firmada.
//
// Vive en una subcarpeta con «_» para que Netlify NO la publique como
// función: es una librería que usan hub-acceso.js y pipo-estado.js.
// La puerta de verdad es netlify/edge-functions/hub-puerta.js, que repite
// la comprobación de la sesión con Web Crypto (Deno no carga este fichero);
// scripts/probar-hub-puerta.js comprueba que las dos dan lo mismo.
//
// Variables de entorno (Netlify, marcadas como secretas):
//   HUB_CLAVES          «nombre:salt:hash;nombre:salt:hash…» — una entrada por
//                       persona, generada con `node scripts/hub-clave.js`. El
//                       hash es PBKDF2-SHA256 (120.000 vueltas, como el panel):
//                       en Netlify no hay ninguna clave en texto plano.
//   HUB_SESION_SECRETO  con qué se firman las cookies (≥ 32 caracteres).
//                       Cambiarlo cierra la sesión de todo el mundo.
//
// Cambiar la clave de una persona cierra SOLO sus sesiones: la cookie lleva
// una huella de su hash y deja de cuadrar en cuanto el hash cambia.

const crypto = require('crypto');

const COOKIE = 'hub_sesion';
const ITERACIONES = 120000;
const DIAS_RECORDAR = 30;
const HORAS_SIN_RECORDAR = 12;
const MAX_FALLOS = 10;
const VENTANA_S = 15 * 60;
const NOMBRE_OK = /^[a-z0-9_-]{1,32}$/;

function hashClave(clave, salt) {
  return crypto.pbkdf2Sync(String(clave), String(salt), ITERACIONES, 32, 'sha256').toString('hex');
}

/** Lee HUB_CLAVES. Las entradas mal escritas se ignoran (no tumban a las demás). */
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

function configuracion(env = process.env) {
  const claves = leerClaves(env.HUB_CLAVES);
  const secreto = String(env.HUB_SESION_SECRETO || '');
  return { claves, secreto, lista: claves.length > 0 && secreto.length >= 32 };
}

/** Busca a quién pertenece la clave. Prueba todas, para tardar lo mismo acierte o no. */
function quienEs(clave, claves) {
  if (!clave) return null;
  let quien = null;
  for (const c of claves) {
    const a = Buffer.from(hashClave(clave, c.salt), 'hex');
    const b = Buffer.from(c.hash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b) && !quien) quien = c;
  }
  return quien;
}

function sha256(texto) {
  return crypto.createHash('sha256').update(texto).digest('hex');
}

function huella(c) {
  return sha256(`${c.salt}:${c.hash}`).slice(0, 16);
}

function hmac(secreto, texto) {
  return crypto.createHmac('sha256', secreto).update(texto).digest('hex');
}

/** «nombre.caduca.huella.firma». Sin datos que no sean el nombre corto de la persona. */
function crearToken(c, secreto, caduca) {
  const cuerpo = `${c.nombre}.${caduca}.${huella(c)}`;
  return `${cuerpo}.${hmac(secreto, cuerpo)}`;
}

/** Devuelve el nombre de la persona si el token vale, o null. */
function verificarToken(token, cfg, ahora = Date.now()) {
  if (!token || !cfg.lista) return null;
  const partes = String(token).split('.');
  if (partes.length !== 4) return null;
  const [nombre, caducaRaw, h, firma] = partes;
  const caduca = Number(caducaRaw);
  if (!Number.isFinite(caduca) || caduca < ahora) return null;
  const c = cfg.claves.find((x) => x.nombre === nombre);
  if (!c || huella(c) !== h) return null;
  const esperada = hmac(cfg.secreto, `${nombre}.${caducaRaw}.${h}`);
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? nombre : null;
}

function leerCookie(cabecera, nombre = COOKIE) {
  for (const trozo of String(cabecera || '').split(';')) {
    const [k, ...v] = trozo.trim().split('=');
    if (k === nombre) {
      try { return decodeURIComponent(v.join('=')); } catch { return ''; }
    }
  }
  return '';
}

/** Cookie de sesión: httpOnly (el JavaScript de la página no la ve). */
function cookieSesion(token, recordar) {
  const base = `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return recordar ? `${base}; Max-Age=${DIAS_RECORDAR * 86400}` : base;
}

function cookieBorrada() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function caducidad(recordar, ahora = Date.now()) {
  return ahora + (recordar ? DIAS_RECORDAR * 86400000 : HORAS_SIN_RECORDAR * 3600000);
}

/** Persona con sesión en esta petición (evento de una función v1), o null. */
function sesionDe(event, env = process.env) {
  const h = event.headers || {};
  return verificarToken(leerCookie(h.cookie || h.Cookie), configuracion(env));
}

function ipDe(event) {
  const h = event.headers || {};
  return h['x-nf-client-connection-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim() || 'sin-ip';
}

// ── Freno de intentos: 10 fallos en 15 min por IP, como el panel ──
// El contador vive en Netlify Blobs (este sitio no tiene Upstash). La IP no
// se guarda tal cual, solo su hash.
function claveIp(ip) {
  return `ip-${sha256(`hub:${ip}`).slice(0, 32)}`;
}

async function esperaPorFallos(store, ip, ahora = Date.now()) {
  const r = await store.get(claveIp(ip), { type: 'json' }).catch(() => null);
  if (!r || !r.desde || ahora - r.desde > VENTANA_S * 1000) return 0;
  if (r.n < MAX_FALLOS) return 0;
  return Math.max(1, Math.ceil((r.desde + VENTANA_S * 1000 - ahora) / 1000));
}

async function anotarFallo(store, ip, ahora = Date.now()) {
  const k = claveIp(ip);
  const r = await store.get(k, { type: 'json' }).catch(() => null);
  const vivo = r && r.desde && ahora - r.desde <= VENTANA_S * 1000;
  await store.setJSON(k, vivo ? { n: r.n + 1, desde: r.desde } : { n: 1, desde: ahora });
}

async function limpiarFallos(store, ip) {
  await store.delete(claveIp(ip)).catch(() => {});
}

/** El formulario de acceso solo se acepta desde el propio sitio (contra CSRF). */
function mismoOrigen(event) {
  const h = event.headers || {};
  const host = h.host || h.Host || '';
  const origen = h.origin || h.Origin || h.referer || h.Referer || '';
  if (!host || !origen) return false;
  try {
    return new URL(origen).host === host;
  } catch {
    return false;
  }
}

// ── Estado de Pipo ──
// Lo escribe Pipo desde fuera; aquí solo se acepta lo que la tarjeta pinta,
// y nada que parezca un dato personal (teléfono o correo).
const PARECE_PERSONAL = [/@/, /\+\d{2}/, /\d(?:[ .]?\d){8,}/]; // 9 cifras seguidas o con espacios/puntos: teléfono (una fecha «2026-12-20 18:02» no lo es)

function textoLimpio(v, max, campo, errores) {
  if (v === undefined || v === null || v === '') return '';
  const s = String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  if (PARECE_PERSONAL.some((re) => re.test(s))) {
    errores.push(`${campo}: parece un teléfono o un correo, y aquí no van datos personales`);
    return '';
  }
  return s;
}

function numero(v, campo, errores) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) { errores.push(`${campo}: no es un número`); return null; }
  return Math.round(n * 100) / 100;
}

function limpiarEstadoPipo(entrada) {
  const errores = [];
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(e.fecha || '')) ? String(e.fecha) : '';
  if (!fecha) errores.push('fecha: falta o no es AAAA-MM-DD');
  const c = e.creditos && typeof e.creditos === 'object' ? e.creditos : {};
  const creditos = {
    ayer: numero(c.ayer, 'creditos.ayer', errores),
    ciclo: numero(c.ciclo, 'creditos.ciclo', errores),
    limite: numero(c.limite, 'creditos.limite', errores),
  };
  const lista = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const despliegues_fallidos = lista(e.despliegues_fallidos, 10).map((d, i) => ({
    sitio: textoLimpio(d && d.sitio, 60, `despliegues_fallidos[${i}].sitio`, errores),
    cuando: textoLimpio(d && d.cuando, 40, `despliegues_fallidos[${i}].cuando`, errores),
    motivo: textoLimpio(d && d.motivo, 160, `despliegues_fallidos[${i}].motivo`, errores),
  })).filter((d) => d.sitio || d.motivo);
  const esperando = numero(e.clientes_esperando, 'clientes_esperando', errores);
  const vencimientos = lista(e.vencimientos, 12).map((v, i) => ({
    que: textoLimpio(v && v.que, 120, `vencimientos[${i}].que`, errores),
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(String((v && v.fecha) || '')) ? String(v.fecha) : '',
    importe: numero(v && v.importe, `vencimientos[${i}].importe`, errores),
  })).filter((v) => v.que);
  const avisos = lista(e.avisos, 10)
    .map((a, i) => textoLimpio(a, 200, `avisos[${i}]`, errores))
    .filter(Boolean);
  return {
    errores,
    estado: {
      fecha,
      creditos,
      despliegues_fallidos,
      clientes_esperando: esperando === null ? null : Math.floor(esperando),
      vencimientos,
      avisos,
    },
  };
}

/** Compara el token de Pipo sin dar pistas por el tiempo de respuesta. */
function tokenPipoValido(cabecera, env = process.env) {
  const esperado = String(env.PIPO_TOKEN || '');
  const m = /^Bearer\s+(.+)$/i.exec(String(cabecera || ''));
  if (esperado.length < 32 || !m) return false;
  const a = Buffer.from(sha256(m[1].trim()));
  const b = Buffer.from(sha256(esperado));
  return crypto.timingSafeEqual(a, b);
}

/** Enlace de WhatsApp de Pipo (el número vive en PIPO_WHATSAPP, nunca en el repo). */
function enlacePipo(env = process.env) {
  const digitos = String(env.PIPO_WHATSAPP || '').replace(/\D/g, '');
  return digitos.length >= 9 ? `https://wa.me/${digitos}` : '';
}

module.exports = {
  COOKIE,
  MAX_FALLOS,
  VENTANA_S,
  hashClave,
  leerClaves,
  configuracion,
  quienEs,
  huella,
  crearToken,
  verificarToken,
  leerCookie,
  cookieSesion,
  cookieBorrada,
  caducidad,
  sesionDe,
  ipDe,
  esperaPorFallos,
  anotarFallo,
  limpiarFallos,
  mismoOrigen,
  limpiarEstadoPipo,
  tokenPipoValido,
  enlacePipo,
};
