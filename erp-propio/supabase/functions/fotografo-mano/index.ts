// Edge Function «fotografo-mano» — la «mano» del Fotógrafo (fase 3, 6/12/2026; migración 20261214_fotografo_mano.sql).
//
// La llama scripts/geminiswin/fotografo.py (PC de Mónica). Ese programa deja las fotos aprobadas en la carpeta de
// imágenes del servidor, sustituyendo la anterior (Rober: «sustituir las anteriores y ya está»).
//
//   POST { pendientes: n }                         → [{ id, fichero, url }]: fotos emparejadas con su código, con un
//                                                    enlace de descarga de 15 minutos (bucket privado «fotografo»)
//   POST { anterior: { id, ext, b64 } }            → guarda la foto VIEJA antes de sustituirla (<id>/anterior.<ext>):
//                                                    en la carpeta del servidor no queda nada más, y se puede volver atrás
//   POST { escrita: { id, ok, aviso?, copia? } }   → apunta cómo fue (fn_fotografo_escrita)
//   POST { informe: { resumen, ok, detalle? } }    → la pasada, en agente_actividad (fotografo, escribir)
//
// Seguridad, igual que espejo-gw-fotos: verify_jwt = false (llama un programa, no un empleado) y cabecera
// «x-puente-clave», de la que en la base solo está la huella (fn_reparto_gw_clave_ok). Solo lee fotos del bucket
// «fotografo», solo escribe ahí en <id>/anterior.*, y solo cambia el estado de las fotos emparejadas.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }
const entero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const recibida = req.headers.get('x-puente-clave') ?? ''
  const { data: vale, error: eClave } = recibida.length >= 32 && recibida.length <= 200 ? await admin.rpc('fn_reparto_gw_clave_ok', { p_clave: recibida }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; se reintenta en la siguiente pasada.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave del puente incorrecta.' })

  const texto = await req.text()
  if (texto.length > 8_000_000) return responder(413, { ok: false, error: 'Foto demasiado grande.' })
  let cuerpo: Record<string, unknown>
  try { cuerpo = JSON.parse(texto) } catch { return responder(400, { ok: false, error: 'Petición no válida.' }) }

  // ¿Qué hay que escribir?
  if ('pendientes' in cuerpo) {
    const limite = Math.min(entero(cuerpo.pendientes) ?? 40, 100)
    // Primero, emparejar con su código lo que el espejo acabe de traer (artículos dados de alta en GeminisWin): así la
    // foto sale en esta misma pasada, sin esperar al reloj de emparejar.
    await admin.rpc('fn_fotografo_emparejar')
    const { data, error } = await admin.rpc('fn_fotografo_para_escribir', { p_limite: limite })
    if (error) return responder(500, { ok: false, error: error.message })
    const fotos = []
    for (const f of (data ?? []) as { id: number; fichero: string; foto_ruta: string }[]) {
      const { data: firma } = await admin.storage.from('fotografo').createSignedUrl(f.foto_ruta, 900)
      if (firma?.signedUrl) fotos.push({ id: f.id, fichero: f.fichero, url: firma.signedUrl })
    }
    return responder(200, { ok: true, fotos })
  }

  // La foto vieja, antes de sustituirla.
  if (cuerpo.anterior && typeof cuerpo.anterior === 'object') {
    const a = cuerpo.anterior as Record<string, unknown>
    const id = entero(a.id)
    const ext = String(a.ext ?? '').toLowerCase().replace(/^\./, '')
    if (!id || !TIPOS[ext] || typeof a.b64 !== 'string') return responder(400, { ok: false, error: 'Foto anterior no válida.' })
    const { data: fila } = await admin.from('foto_articulo_nuevo').select('estado').eq('id', id).maybeSingle()
    if (fila?.estado !== 'emparejada') return responder(409, { ok: false, error: 'Esa foto no está para escribir.' })
    let bytes: Uint8Array
    try { bytes = Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)) } catch { return responder(400, { ok: false, error: 'Foto anterior mal codificada.' }) }
    const ruta = `${id}/anterior.${ext}`
    const { error } = await admin.storage.from('fotografo').upload(ruta, bytes, { contentType: TIPOS[ext], upsert: true })
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true, ruta })
  }

  // Cómo fue.
  if (cuerpo.escrita && typeof cuerpo.escrita === 'object') {
    const e = cuerpo.escrita as Record<string, unknown>
    const id = entero(e.id)
    if (!id) return responder(400, { ok: false, error: 'Falta la foto.' })
    const { error } = await admin.rpc('fn_fotografo_escrita', {
      p_id: id, p_ok: e.ok === true, p_aviso: typeof e.aviso === 'string' ? e.aviso.slice(0, 250) : null,
      p_copia_anterior: typeof e.copia === 'string' ? e.copia.slice(0, 200) : null,
    })
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }

  if (cuerpo.informe && typeof cuerpo.informe === 'object') {
    const i = cuerpo.informe as Record<string, unknown>
    await admin.from('agente_actividad').insert({
      agente: 'fotografo', tarea: 'escribir', resumen: String(i.resumen ?? '').slice(0, 300), ok: i.ok === true,
      detalle: typeof i.detalle === 'string' ? { texto: i.detalle.slice(0, 4000) } : null,
      equipo: typeof i.equipo === 'string' ? i.equipo.slice(0, 40) : null,
    })
    return responder(200, { ok: true })
  }

  return responder(400, { ok: false, error: 'Petición no válida.' })
})
