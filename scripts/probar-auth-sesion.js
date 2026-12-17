// La sesión de Supabase que exigen el chat de Finanzas y la lectura con IA de
// Compras (netlify/functions/auth-sesion.js, auditoría 15/12/2026). Se finge
// la respuesta de Supabase y se mide el EFECTO: sin token o con una cuenta de
// fuera no se entra; con una de la casa, sí; y un trabajo de lectura solo se
// lo entrega a quien lo empezó.
//   node scripts/probar-auth-sesion.js
const path = require('path');
const { sesionSupabase, reclamaTrabajo } = require(path.join(__dirname, '..', 'netlify/functions/auth-sesion.js'));

let fallos = 0;
const ok = (c, e) => { console.log(`  ${c ? '✔' : '✗'}  ${e}`); if (!c) fallos += 1; };
const usuarios = {
  'tok-rober': { id: 'u1', email: 'rober@ofipapel.internal' },
  'tok-luis': { id: 'u2', email: 'Luis@ofipapel.internal' },
  'tok-fuera': { id: 'u3', email: 'alguien@gmail.com' },
};
let llamadas = 0;
global.fetch = async (url, opt) => {
  llamadas += 1;
  const t = String(opt.headers.authorization).replace('Bearer ', '');
  if (t === 'tok-caido') throw new Error('red');
  const u = usuarios[t];
  return { ok: !!u, json: async () => u || {} };
};
const ev = (t) => ({ headers: t ? { authorization: `Bearer ${t}` } : {} });
const falla = async (t) => { try { await sesionSupabase(ev(t)); return null; } catch (e) { return e.status; } };

(async () => {
  ok(await falla(null) === 401, 'sin token: 401');
  ok(await falla('tok-inventado') === 401, 'token que Supabase no reconoce: 401');
  ok(await falla('tok-caido') === 401, 'Supabase no contesta: 401 (falla cerrado)');
  ok(await falla('tok-fuera') === 403, 'cuenta de fuera de la casa: 403');
  const r = await sesionSupabase(ev('tok-rober'));
  ok(r.email === 'rober@ofipapel.internal', 'cuenta de la casa: entra');
  const antes = llamadas; await sesionSupabase(ev('tok-rober'));
  ok(llamadas === antes, 'el mismo token no se vuelve a preguntar en un minuto');
  ok((await sesionSupabase(ev('tok-luis'))).email === 'luis@ofipapel.internal', 'el correo se compara en minúsculas');

  const blobs = new Map();
  const store = { get: async (k) => blobs.get(k) || null, setJSON: async (k, v) => { blobs.set(k, v); } };
  await reclamaTrabajo(store, 'job-1', { id: 'u1' });
  let ajeno = null; try { await reclamaTrabajo(store, 'job-1', { id: 'u2' }); } catch (e) { ajeno = e.status; }
  ok(ajeno === 403, 'un trabajo ajeno no se entrega: 403');
  let propio = true; try { await reclamaTrabajo(store, 'job-1', { id: 'u1' }); } catch { propio = false; }
  ok(propio, 'el dueño lo sigue recogiendo');

  console.log(fallos ? `\n✗ ${fallos} fallos\n` : '\n✔ Sin fallos\n');
  process.exit(fallos ? 1 : 0);
})();
