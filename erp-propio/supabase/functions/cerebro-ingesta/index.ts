// Edge Function «cerebro-ingesta»: recibe el cerebro (RAX-OS, conocimiento/) y actualiza la copia que lee NEXA.
//
// - verify_jwt = false porque no llama una persona, sino GitHub Actions. No hay ninguna clave guardada: GitHub firma un
//   pase de unos minutos (OIDC) y aquí se comprueba la firma, el destinatario, el repositorio (por su número, que no
//   se puede imitar) y la rama. Todo lo demás se rechaza.
// - Migración 20261227b_nexa_cerebro.sql. Lo envía RAX-OS/herramientas/enviar-cerebro.py.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.1.0'
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const EMISOR = 'https://token.actions.githubusercontent.com'
const CLAVES = createRemoteJWKSet(new URL(`${EMISOR}/.well-known/jwks`))
const REPOSITORIO = '1295877215'
const RAMAS = ['refs/heads/main', 'refs/heads/claude/jolly-sagan-mzqoqt'] // la segunda, solo mientras se prueba

const responde = (estado: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responde(405, { error: 'Usa POST.' })
  try {
    const pase = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { payload } = await jwtVerify(pase, CLAVES, { issuer: EMISOR, audience: 'cerebro-ofipapel', algorithms: ['RS256'] })
    if (payload.repository_id !== REPOSITORIO || !RAMAS.includes(String(payload.ref))) return responde(403, { error: 'No autorizado.' })
  } catch {
    return responde(401, { error: 'Pase no válido.' })
  }
  const texto = await req.text()
  if (texto.length > 3_000_000) return responde(413, { error: 'Demasiado grande.' })
  let filas: unknown
  try { filas = JSON.parse(texto).filas } catch { return responde(400, { error: 'JSON no válido.' }) }
  if (!Array.isArray(filas)) return responde(400, { error: 'Faltan las filas.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await sb.rpc('fn_cerebro_cargar', { p_filas: filas })
  if (error) { console.error('cerebro-ingesta', error); return responde(500, { error: error.message }) }
  return responde(200, data)
})
