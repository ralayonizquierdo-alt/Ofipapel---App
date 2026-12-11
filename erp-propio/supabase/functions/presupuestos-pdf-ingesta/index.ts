// Edge Function «presupuestos-pdf-ingesta» (2/12/2026): el programa del PC de oficina sube aquí el PDF de un presupuesto que
// GeminisWin ha guardado en \\SERVER-OFIPAPEL\Aplicaciones\PDF_PRESUPUESTOS\<código del comercial>\ y el ERP se lo manda al
// comercial por correo (cola correo_pendiente → correo-enviar), con el PDF adjunto.
//
//   POST { comercial: '063', archivo: 'presupuesto123.pdf', pdf_base64: '…' }  →  { ok, correo_id, para }
//   POST { latido: true, pendientes, equipo } → { ok }  (cada 10 min, para Virgilio)
//
// Seguridad: verify_jwt = false (llama un programa); exige la cabecera «x-presupuestos-clave», de la que en la base de datos solo
// está la huella (reparto_privado.puente_presupuestos, fn_presupuestos_clave_ok). El comercial tiene que existir y estar activo.
// El adjunto del correo pesa como mucho 3 MB (correo-enviar): aquí se rechaza lo que pase de 2,8 MB.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const MAX_BYTES = 2_800_000
const responder = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const clave = req.headers.get('x-presupuestos-clave') ?? ''
  const { data: vale, error: eClave } = clave.length >= 32 && clave.length <= 200 ? await sb.rpc('fn_presupuestos_clave_ok', { p_clave: clave }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; reintenta en un momento.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave incorrecta.' })

  let c: { comercial?: string; archivo?: string; pdf_base64?: string } = {}
  try {
    c = await req.json()
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }
  // Latido del programa del PC (cada 10 min): para que Virgilio sepa que sigue vivo.
  if ((c as { latido?: boolean }).latido === true) {
    const l = c as { pendientes?: number; equipo?: string }
    const { error: eL } = await sb.rpc('fn_presupuestos_latido', { p_pendientes: Number(l.pendientes ?? 0) || 0, p_equipo: String(l.equipo ?? '').slice(0, 40) })
    return eL ? responder(500, { ok: false, error: eL.message }) : responder(200, { ok: true })
  }
  const comercial = String(c.comercial ?? '').trim()
  if (!/^[A-Za-z0-9]{1,10}$/.test(comercial)) return responder(400, { ok: false, error: 'El código del comercial no es válido.' })
  const archivo = String(c.archivo ?? '').replace(/[\\/:*?"<>|\r\n]+/g, '-').trim().slice(0, 120)
  if (!/\.pdf$/i.test(archivo)) return responder(400, { ok: false, error: 'El archivo tiene que ser un PDF.' })
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(String(c.pdf_base64 ?? '')), (x) => x.charCodeAt(0))
  } catch {
    return responder(400, { ok: false, error: 'El PDF no viene bien codificado.' })
  }
  if (bytes.length < 100 || String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') return responder(400, { ok: false, error: 'Eso no es un PDF.' })
  if (bytes.length > MAX_BYTES) return responder(413, { ok: false, error: `El PDF pesa más de ${MAX_BYTES / 1_000_000} MB: no cabe en un correo.` })

  const ruta = `${comercial}/${new Date().toISOString().replace(/[:.]/g, '-')}-${archivo}`
  const sube = await sb.storage.from('presupuestos_pdf').upload(ruta, bytes, { contentType: 'application/pdf' })
  if (sube.error) return responder(500, { ok: false, error: `No se ha podido guardar el PDF: ${sube.error.message}` })
  const { data, error } = await sb.rpc('fn_presupuesto_pdf_ingesta', { p_comercial: comercial, p_archivo: archivo, p_ruta: ruta })
  if (error) {
    await sb.storage.from('presupuestos_pdf').remove([ruta])
    return responder(400, { ok: false, error: error.message })
  }
  // Envío inmediato (Rober, 2/12/2026): no esperar a la pasada de la cola (erp_enviar_correos, cada minuto). Si esto falla,
  // el correo sigue en correo_pendiente y lo manda la cola igual.
  const envio = fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/correo-enviar`, {
    method: 'POST',
    // correo-enviar solo arranca con la clave de servicio, la clave interna o una sesión (migración 20261219k).
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''}` },
    body: '{}',
  }).catch(() => null)
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime
  if (rt?.waitUntil) rt.waitUntil(envio)
  else await envio
  return responder(200, data)
})
