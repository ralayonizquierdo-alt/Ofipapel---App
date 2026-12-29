#!/usr/bin/env node
// Puerta del hub y tarjeta de Pipo (21/12/2026). Comprueba el EFECTO:
//  - que sin sesión el hub no se sirve y con sesión sí, y que la puerta no
//    toca nada que no sea el hub (Finanzas en /Index.html, las apps, el
//    webhook del bot y el resto de funciones);
//  - que la cookie que firma la función (Node) la acepta la puerta (Deno, Web
//    Crypto): son dos implementaciones del mismo formato y no pueden separarse;
//  - el freno de 10 fallos en 15 min, el borrado de la sesión y el CSRF;
//  - que Pipo solo escribe con su token, no deja pasar teléfonos ni correos,
//    y que solo se lee con sesión del hub.
// Sin red: Netlify Blobs se sustituye por un almacén en memoria.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

let fallos = 0;
function ok(cond, texto) {
  if (cond) console.log(`  ✓ ${texto}`);
  else { fallos++; console.log(`  ✗ ${texto}`); }
}

// ── Blobs en memoria ──
const almacenes = new Map();
function getStore(nombre) {
  if (!almacenes.has(nombre)) almacenes.set(nombre, new Map());
  const m = almacenes.get(nombre);
  return {
    async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); },
  };
}
const rutaBlobs = require.resolve('@netlify/blobs', { paths: [path.join(__dirname, '../netlify/functions')] });
require.cache[rutaBlobs] = { id: rutaBlobs, filename: rutaBlobs, loaded: true, exports: { connectLambda() {}, getStore } };

const S = require('../netlify/functions/_hub/sesion');
const S_crearToken = S.crearToken;

const CLAVE_R = 'roberto-clave-larga-1';
const CLAVE_L = 'luis-clave-larga-22';
function entrada(nombre, clave, salt) { return `${nombre}:${salt}:${S.hashClave(clave, salt)}`; }
const ENV = {
  HUB_CLAVES: `${entrada('roberto', CLAVE_R, 'sal1')};${entrada('luis', CLAVE_L, 'sal2')};mal:formada`,
  HUB_SESION_SECRETO: 'x'.repeat(40),
  PIPO_TOKEN: 't'.repeat(40),
  PIPO_WHATSAPP: '+34 600 00 00 00',
  URL: 'https://ofipapel.netlify.app',
};
Object.assign(process.env, ENV);

async function main() {
  // La puerta es un módulo ESM para Deno; en Node se carga desde una copia .mjs.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puerta-'));
  const copia = path.join(tmp, 'hub-puerta.mjs');
  fs.copyFileSync(path.join(__dirname, '../netlify/edge-functions/hub-puerta.js'), copia);
  const P = await import(pathToFileURL(copia).href);
  const env = (k) => ENV[k];

  console.log('Claves');
  const cfg = S.configuracion(ENV);
  ok(cfg.claves.length === 2 && cfg.lista, 'lee las dos entradas buenas y salta la mal formada');
  ok(S.quienEs(CLAVE_R, cfg.claves)?.nombre === 'roberto', 'la clave de Roberto es de Roberto');
  ok(S.quienEs(CLAVE_L, cfg.claves)?.nombre === 'luis', 'la de Luis es de Luis');
  ok(S.quienEs('otra-cosa', cfg.claves) === null && S.quienEs('', cfg.claves) === null, 'una clave cualquiera no entra');
  ok(!/roberto-clave|luis-clave/.test(ENV.HUB_CLAVES), 'HUB_CLAVES no lleva ninguna clave en claro');

  console.log('Cookie: la firma Node y la acepta la puerta');
  const rob = cfg.claves[0];
  const caduca = Date.now() + 3600e3;
  const token = S_crearToken(rob, cfg.secreto, caduca);
  ok(S.verificarToken(token, cfg) === 'roberto', 'Node la acepta');
  ok(await P.verificarToken(token, cfg.claves, cfg.secreto) === 'roberto', 'la puerta la acepta igual');
  const caducado = S_crearToken(rob, cfg.secreto, Date.now() - 1000);
  ok(!S.verificarToken(caducado, cfg) && !(await P.verificarToken(caducado, cfg.claves, cfg.secreto)), 'caducada: ninguna la acepta');
  const tocado = token.replace('roberto.', 'luis.');
  ok(!S.verificarToken(tocado, cfg) && !(await P.verificarToken(tocado, cfg.claves, cfg.secreto)), 'cambiar el nombre a mano no sirve');
  const otroSecreto = 'y'.repeat(40);
  ok(!(await P.verificarToken(token, cfg.claves, otroSecreto)), 'cambiar HUB_SESION_SECRETO cierra todas las sesiones');
  const cfgNueva = S.configuracion({ ...ENV, HUB_CLAVES: `${entrada('roberto', 'clave-nueva-roberto', 'sal9')};${entrada('luis', CLAVE_L, 'sal2')}` });
  ok(!S.verificarToken(token, cfgNueva), 'cambiar la clave de Roberto cierra sus sesiones…');
  const tokL = S_crearToken(cfg.claves[1], cfg.secreto, caduca);
  ok(S.verificarToken(tokL, cfgNueva) === 'luis', '…y no las de Luis');

  console.log('Puerta: solo el hub, letra a letra');
  for (const p of ['/', '/index.html', '/inicio', '/inicio.html']) {
    const r = await P.decidir({ pathname: p, search: '', cookie: '', env });
    ok(!r.pasa && r.status === 401 && /type="password"/.test(r.html) && !/agentes|satellite|AGENTES/.test(r.html), `${p} sin sesión: formulario y nada del mapa`);
  }
  for (const p of ['/Index.html', '/finanzas.html', '/vacaciones.html', '/fichaje.html', '/control-pedidos.html',
    '/alquileres/', '/.netlify/functions/whatsapp-webhook', '/.netlify/functions/conversations', '/sw.js', '/manifest-inicio.json']) {
    const r = await P.decidir({ pathname: p, search: '', cookie: '', env });
    ok(r.pasa, `${p} no se toca`);
  }
  const conSesion = await P.decidir({ pathname: '/', search: '', cookie: `otra=1; hub_sesion=${encodeURIComponent(token)}`, env });
  ok(conSesion.pasa, 'con la cookie buena, el hub pasa');
  const sinConfig = await P.decidir({ pathname: '/', search: '', cookie: '', env: () => '' });
  ok(sinConfig.status === 503 && !/action="\/\.netlify\/functions\/hub-acceso"/.test(sinConfig.html), 'sin variables: «no configurado» y cerrado, nunca abierto');
  const malEscrito = await P.decidir({ pathname: '/', search: '?e=<script>alert(1)</script>', cookie: '', env });
  ok(!/<script>alert/.test(malEscrito.html), 'lo que venga en la URL no se pinta tal cual');
  const bloq = await P.decidir({ pathname: '/', search: '?e=bloqueado&m=7', cookie: '', env });
  ok(/Espera 7 min/.test(bloq.html), 'el aviso de bloqueo dice los minutos');
  ok(JSON.stringify(P.config.path.slice().sort()) === JSON.stringify([...P.RUTAS].sort()), 'las rutas del config de Netlify son las mismas que comprueba el código');

  console.log('Preparar la clave en el navegador (una sola clave para todos)');
  const entradaWeb = await P.entradaConSal('equipo', 'la-de-siempre-123', 'abcdef0123456789');
  ok(entradaWeb === entrada('equipo', 'la-de-siempre-123', 'abcdef0123456789'), 'el navegador calcula lo mismo que el servidor');
  const cfgUna = S.configuracion({ ...ENV, HUB_CLAVES: await P.prepararEntrada('equipo', 'la-de-siempre-123') });
  ok(S.quienEs('la-de-siempre-123', cfgUna.claves)?.nombre === 'equipo', 'con la entrada preparada, esa clave entra');
  ok(!/la-de-siempre/.test(await P.prepararEntrada('equipo', 'la-de-siempre-123')), 'la entrada no lleva la clave');
  ok(/Preparar la clave/.test(sinConfig.html), 'sin configurar, la página ofrece prepararla');
  const conPrep = await P.decidir({ pathname: '/', search: '?preparar=1', cookie: '', env });
  ok(/Preparar la clave/.test(conPrep.html) && /type="password" autocomplete="current-password"/.test(conPrep.html), 'con ?preparar=1 se puede preparar otra (para cambiarla) sin quitar el acceso');
  const normal = await P.decidir({ pathname: '/', search: '', cookie: '', env });
  ok(!/Preparar la clave/.test(normal.html), 'y la pantalla normal no la enseña');

  console.log('Entrar y salir');
  const A = require('../netlify/functions/hub-acceso');
  const post = (clave, extra = {}) => A.handler({
    httpMethod: 'POST',
    headers: { host: 'ofipapel.netlify.app', origin: 'https://ofipapel.netlify.app', 'x-nf-client-connection-ip': extra.ip || '1.1.1.1', ...extra.headers },
    body: new URLSearchParams({ clave, ...(extra.recordar ? { recordar: '1' } : {}) }).toString(),
  });
  const ajeno = await A.handler({ httpMethod: 'POST', headers: { host: 'ofipapel.netlify.app', origin: 'https://otra-web.com' }, body: `clave=${CLAVE_R}` });
  ok(ajeno.statusCode === 403, 'el formulario desde otra web se rechaza (CSRF)');
  const mal = await post('no-es');
  ok(mal.statusCode === 303 && mal.headers.Location === '/?e=mal' && !mal.headers['Set-Cookie'], 'clave mala: vuelve a la puerta con «clave incorrecta», sin cookie');
  const bien = await post(CLAVE_L, { recordar: true });
  const cookie = bien.headers['Set-Cookie'] || '';
  ok(bien.statusCode === 303 && bien.headers.Location === '/' && /HttpOnly/.test(cookie) && /Secure/.test(cookie) && /Max-Age=2592000/.test(cookie), 'clave buena + recordarme: cookie httpOnly de 30 días');
  const valor = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
  const tras = await P.decidir({ pathname: '/', search: '', cookie: `hub_sesion=${encodeURIComponent(valor)}`, env });
  ok(tras.pasa, 'y con esa cookie la puerta deja pasar');
  const corta = await post(CLAVE_R);
  ok(!/Max-Age/.test(corta.headers['Set-Cookie'] || 'Max-Age'), 'sin «recordarme»: cookie de sesión (se va al cerrar el navegador)');
  const salir = await A.handler({ httpMethod: 'GET', queryStringParameters: { salir: '1' }, headers: {} });
  ok(/Max-Age=0/.test(salir.headers['Set-Cookie'] || ''), '«Salir» borra la cookie');

  console.log('Freno de intentos');
  for (let i = 0; i < 10; i++) await post('mala', { ip: '9.9.9.9' });
  const bloqueado = await post(CLAVE_R, { ip: '9.9.9.9' });
  ok(/e=bloqueado/.test(bloqueado.headers.Location) && !bloqueado.headers['Set-Cookie'], 'tras 10 fallos, ni la clave buena entra desde esa IP');
  const otraIp = await post(CLAVE_R, { ip: '8.8.8.8' });
  ok(!!otraIp.headers['Set-Cookie'], 'otra IP entra normal');
  const guardado = [...(almacenes.get('hub-acceso') || new Map()).keys()].join(' ');
  ok(!guardado.includes('9.9.9.9'), 'la IP no se guarda tal cual');

  console.log('Pipo');
  const E = require('../netlify/functions/pipo-estado');
  const get = (c) => E.handler({ httpMethod: 'GET', headers: c ? { cookie: `hub_sesion=${encodeURIComponent(c)}` } : {} });
  const put = (cuerpo, tok = ENV.PIPO_TOKEN) => E.handler({ httpMethod: 'PUT', headers: { authorization: `Bearer ${tok}` }, body: JSON.stringify(cuerpo) });
  ok((await get()).statusCode === 401, 'sin sesión del hub no se lee');
  const vacio = JSON.parse((await get(valor)).body);
  ok(vacio.configurado === false && vacio.enlace === 'https://wa.me/34600000000', 'antes de la primera revisión: «sin datos» y el botón de WhatsApp');
  const bueno = {
    fecha: '2026-12-21',
    creditos: { ayer: 12.4, ciclo: 318, limite: 1000 },
    despliegues_fallidos: [{ sitio: 'ofipapel', cuando: '2026-12-20 18:02', motivo: 'build: npm ci' }],
    clientes_esperando: 2,
    vencimientos: [{ que: 'IGIC Mod.420 4T', fecha: '2027-01-20' }],
    avisos: ['Renovar el dominio en enero'],
    telefono_de_roberto: '600000000',
  };
  ok((await put(bueno, 'token-falso-pero-larguisimo-de-mas-de-32')).statusCode === 401, 'sin el token de Pipo no se escribe');
  ok((await put({ ...bueno, avisos: ['Llamar al 600 123 456'] })).statusCode === 400, 'un teléfono en un aviso se rechaza');
  ok((await put({ ...bueno, avisos: ['escribir a pepe@correo.es'] })).statusCode === 400, 'un correo también');
  const escrito = await put(bueno);
  ok(escrito.statusCode === 200, 'Pipo escribe su estado del día');
  const leido = JSON.parse((await get(valor)).body);
  ok(leido.configurado && leido.creditos.ciclo === 318 && leido.clientes_esperando === 2 && leido.vencimientos.length === 1, 'la tarjeta lo lee');
  const { enlace: _e, ...sinEnlace } = leido;
  ok(!('telefono_de_roberto' in leido) && !JSON.stringify(sinEnlace).includes('600000000'), 'lo que no es de la tarjeta (un teléfono, por ejemplo) no se guarda');

  console.log(fallos ? `\n${fallos} comprobaciones en rojo` : '\nPuerta del hub y Pipo: todo en verde');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => { console.error('✗', e); process.exit(1); });
