// Edge Function «tarifas-ingesta» (29/11/2026): Gemma (PC de Rober) sube aquí las tarifas de proveedor ya normalizadas.
//
//   POST { proveedor: '05520', archivo: 'APLI TARIFA 2027.xlsx', fecha: '2027-01-01', tipo_precio: 'bruto'|'neto'|'dudoso',
//          lineas: [{ n, r (referencia), e (código de barras), d (descripción), p (precio), u (unidad_precio), emb, t }] }
//     → { ok, tarifa, activa: false, guardadas, emparejadas, por_referencia, por_ean, sin_emparejar, … }
//
// La tarifa queda SIEMPRE inactiva (activarla es un paso aparte, ver fn_tarifa_ingesta). No toca descuentos.
// Seguridad: verify_jwt = false (llama un programa); exige la cabecera «x-tarifas-clave», de la que en la base de datos solo
// está la huella (reparto_privado.puente_tarifas, fn_tarifas_clave_ok).

import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const clave = req.headers.get('x-tarifas-clave') ?? ''
  const { data: vale, error: eClave } = clave.length >= 32 && clave.length <= 200 ? await sb.rpc('fn_tarifas_clave_ok', { p_clave: clave }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; reintenta en un momento.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave incorrecta.' })

  let c: { tipo?: string; proveedor?: string; archivo?: string; factura?: string; fecha?: string; base?: number; tipo_precio?: string; lineas?: unknown } = {}
  try {
    c = await req.json()
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }
  if (c.tipo === 'factura') {
    if (typeof c.proveedor !== 'string' || typeof c.factura !== 'string' || !Array.isArray(c.lineas)) {
      return responder(400, { ok: false, error: 'Faltan proveedor, factura o lineas.' })
    }
    const { data: f, error: eF } = await sb.rpc('fn_factura_ingesta', {
      p_proveedor: c.proveedor,
      p_factura: c.factura,
      p_fecha: c.fecha ?? null,
      p_base: typeof c.base === 'number' ? c.base : null,
      p_lineas: c.lineas,
    })
    if (eF) return responder(400, { ok: false, error: eF.message })
    return responder(200, f)
  }
  if (typeof c.proveedor !== 'string' || typeof c.archivo !== 'string' || !Array.isArray(c.lineas)) {
    return responder(400, { ok: false, error: 'Faltan proveedor, archivo o lineas.' })
  }
  const { data, error } = await sb.rpc('fn_tarifa_ingesta', {
    p_proveedor: c.proveedor,
    p_archivo: c.archivo,
    p_fecha: c.fecha ?? null,
    p_tipo_defecto: c.tipo_precio ?? null,
    p_lineas: c.lineas,
  })
  if (error) return responder(400, { ok: false, error: error.message })
  return responder(200, data)
})
