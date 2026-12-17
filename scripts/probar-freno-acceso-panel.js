// Freno a la fuerza bruta en el acceso al panel del bot (auditoría 15/12/2026).
// Mide el EFECTO: al décimo fallo desde una IP, 429 aunque la contraseña sea la
// buena; otra IP entra; una sesión ya abierta (cookie) entra siempre; y un
// acierto antes del tope limpia la cuenta. Sin Upstash: cuenta en memoria.
//   node scripts/probar-freno-acceso-panel.js
const path = require('path');
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.env.DASHBOARD_PASSWORD = 'clave-de-prueba';
process.env.URL = 'https://ejemplo.netlify.app';
const panel = require(path.join(__dirname, '..', 'netlify/functions/conversations.js'));

let fallos = 0;
const ok = (c, e, x) => { console.log(`  ${c ? '✔' : '✗'}  ${e}${c || !x ? '' : `  — ${x}`}`); if (!c) fallos += 1; };
const login = (ip, password) => panel.handler({
  httpMethod: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-nf-client-connection-ip': ip, origin: process.env.URL },
  body: new URLSearchParams({ action: 'login', password }).toString(),
});

(async () => {
  console.log('\n=== Diez fallos cierran esa IP\n');
  for (let i = 0; i < 10; i++) await login('1.1.1.1', 'mala');
  const r = await login('1.1.1.1', 'clave-de-prueba');
  ok(r.statusCode === 429, 'al undécimo intento, 429 aunque la clave sea buena', String(r.statusCode));
  ok(Number(r.headers['Retry-After']) > 0, 'lleva Retry-After');

  console.log('\n=== Lo demás no se ve afectado\n');
  const otra = await login('2.2.2.2', 'clave-de-prueba');
  ok(otra.statusCode === 303, 'otra IP entra con la buena', String(otra.statusCode));
  const cookie = otra.headers['Set-Cookie'].split(';')[0];
  const conCookie = await panel.handler({ httpMethod: 'GET', headers: { cookie, 'x-nf-client-connection-ip': '1.1.1.1' }, queryStringParameters: {} });
  ok(conCookie.statusCode !== 401 && conCookie.statusCode !== 429, 'una sesión abierta entra desde la IP bloqueada', String(conCookie.statusCode));
  const visita = await panel.handler({ httpMethod: 'GET', headers: { 'x-nf-client-connection-ip': '3.3.3.3' }, queryStringParameters: {} });
  ok(visita.statusCode === 401, 'ver el login sin credenciales no cuenta como fallo');

  console.log('\n=== Un acierto limpia la cuenta\n');
  for (let i = 0; i < 9; i++) await login('4.4.4.4', 'mala');
  await login('4.4.4.4', 'clave-de-prueba');
  const tras = await login('4.4.4.4', 'mala');
  ok(tras.statusCode === 401, 'tras acertar, un fallo vuelve a ser solo un fallo', String(tras.statusCode));

  console.log(fallos ? `\n✗ ${fallos} fallos\n` : '\n✔ Sin fallos\n');
  process.exit(fallos ? 1 : 0);
})();
