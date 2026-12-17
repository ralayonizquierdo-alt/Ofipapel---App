// Edge Function «espejo-cn-ingesta» — espejo de ContaNet (notas 614, 623 y 628, 17/12/2026).
//
// La llaman scripts/contanet/espejo_contanet.py (espejo diario) y muestras_contanet.py, desde el PC de Mónica:
//   POST { ping: true }                                         → comprueba la clave
//   POST { cn: { … } }                                          → espejo del diario y el plan (fn_cn_ingesta)
//   POST { muestra: { fichero, parte, total_partes, desde,
//                     tamano_fichero, modificado, datos_base64 } } → guarda ese trozo en cn_muestra
//
// Seguridad: como «espejo-gw-ingesta». verify_jwt = false porque llama un programa; exige «x-puente-clave»
// (en la base de datos solo está su huella, fn_reparto_gw_clave_ok). No devuelve datos: solo «ok».

import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const recibida = req.headers.get('x-puente-clave') ?? ''
  const { data: vale, error: eClave } = recibida.length >= 32 && recibida.length <= 200 ? await admin.rpc('fn_reparto_gw_clave_ok', { p_clave: recibida }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; vuelve a intentarlo.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave del puente incorrecta.' })

  const texto = await req.text()
  if (texto.length > 4_000_000) return responder(413, { ok: false, error: 'Demasiados datos en un solo envío.' })
  let cuerpo: Record<string, unknown>
  try {
    cuerpo = JSON.parse(texto)
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }
  const equipo = typeof cuerpo.equipo === 'string' ? cuerpo.equipo.slice(0, 60) : null

  if (cuerpo.ping === true) return responder(200, { ok: true, ping: true })

  // Espejo completo (espejo_contanet.py): { cn: { inicio } | { apuntes: { carga, filas } } | { cuentas: { carga, filas } } | { fin } }.
  // Toda la validación y el «todo o nada» viven en fn_cn_ingesta (solo service_role).
  const cn = cuerpo.cn
  if (cn && typeof cn === 'object' && !Array.isArray(cn)) {
    const { data, error } = await admin.rpc('fn_cn_ingesta', { p: cn, p_equipo: equipo })
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, (data ?? { ok: true }) as Record<string, unknown>)
  }

  const m = cuerpo.muestra as Record<string, unknown> | undefined
  if (m && typeof m === 'object') {
    const fichero = typeof m.fichero === 'string' ? m.fichero.trim() : ''
    const parte = Number(m.parte)
    const total = Number(m.total_partes)
    const datos = typeof m.datos_base64 === 'string' ? m.datos_base64 : ''
    if (!fichero || fichero.length > 200 || /[\\/]/.test(fichero)) return responder(400, { ok: false, error: 'Nombre de fichero no válido.' })
    if (!Number.isInteger(parte) || !Number.isInteger(total) || parte < 1 || total < parte || total > 500) return responder(400, { ok: false, error: 'Parte no válida.' })
    if (!datos || !BASE64.test(datos)) return responder(400, { ok: false, error: 'Los datos no son base64.' })
    const { error } = await admin.from('cn_muestra').upsert({
      fichero, parte, total_partes: total, desde: Number(m.desde) || 0,
      tamano_fichero: Number.isFinite(Number(m.tamano_fichero)) ? Number(m.tamano_fichero) : null,
      modificado: typeof m.modificado === 'string' ? m.modificado.slice(0, 40) : null,
      datos_base64: datos, equipo, subido_en: new Date().toISOString(),
    })
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }
  return responder(400, { ok: false, error: 'Petición no reconocida.' })
})
