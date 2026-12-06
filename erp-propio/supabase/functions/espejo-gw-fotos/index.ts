// Edge Function «espejo-gw-fotos» — fotos de GeminisWin para la web nueva (4/12/2026).
//
// La llama scripts/geminiswin/espejo_geminiswin.py (PC de Mónica) tras cada pasada del espejo. Las fotos están
// en una carpeta de red del servidor; el programa las lee SOLO LECTURA y manda solo las que han cambiado.
//
//   POST { fotos: 'pendientes' }                          → artículos publicados en la web: [{c, n?, h?}]
//                                                            (código, nombre del campo IMAGEN, huella ya subida)
//   POST { foto: { c, tipo, ext, h, b64 } }               → guarda la foto en el bucket «web» (gw/<c>.<ext>)
//                                                            y apunta su dirección en articulo.imagen_url
//   POST { foto: { c, n, tipo, ext, h, b64 } }            → foto EXTRA nº n (1-12) de la galería: gw/<c>/<n>.<ext>;
//                                                            solo la guarda y devuelve su dirección
//   POST { galeria: { c, urls, h } }                      → apunta la lista de fotos extra en articulo.imagenes_gw
//                                                            (h = huella del conjunto)
//   Desde el 6/12/2026 el espejo las manda en WebP; al guardar una, se borra la misma foto en otro formato.
//   POST { informe_fotos: { resumen, ok, detalle } }      → apunta en agente_actividad (pc_monica, fotos_web) cómo
//                                                            ha ido: se ve sin abrir el registro del PC
//
// Va aparte de «espejo-gw-ingesta» para no tocar el espejo de datos. Misma seguridad: verify_jwt = false (llama un
// programa, no un empleado) y cabecera «x-puente-clave», de la que en la base solo está la huella
// (fn_reparto_gw_clave_ok). Solo escribe en gw/ del bucket «web» y en articulo.imagen_url/imagen_huella/imagenes_gw/imagenes_gw_huella, más el informe en agente_actividad.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }

// La misma foto en otro formato (antes JPG; desde el 6/12/2026 WebP) sobra: se borra, para no ocupar el doble.
// Solo DESPUÉS de que la ficha apunte ya a la nueva: si algo falla a medias, no queda ninguna foto rota.
// deno-lint-ignore no-explicit-any
async function quitarOtrosFormatos(admin: any, rutas: string[]) {
  const viejas: string[] = []
  for (const r of rutas) {
    const sinExt = r.replace(/\.[a-z]+$/, '')
    for (const x of ['jpg', 'png', 'webp', 'gif']) if (`${sinExt}.${x}` !== r) viejas.push(`${sinExt}.${x}`)
  }
  if (viejas.length) await admin.storage.from('web').remove(viejas)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const recibida = req.headers.get('x-puente-clave') ?? ''
  const { data: vale, error: eClave } = recibida.length >= 32 && recibida.length <= 200 ? await admin.rpc('fn_reparto_gw_clave_ok', { p_clave: recibida }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; se reintenta en la siguiente pasada.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave del puente incorrecta.' })

  const texto = await req.text()
  if (texto.length > 4_000_000) return responder(413, { ok: false, error: 'Foto demasiado grande.' })
  let cuerpo: Record<string, unknown>
  try {
    cuerpo = JSON.parse(texto)
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }

  if (cuerpo.ping === true) return responder(200, { ok: true, ping: true })

  if (cuerpo.fotos === 'pendientes') {
    const { data, error } = await admin.rpc('fn_espejo_gw_fotos_pendientes')
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true, articulos: data ?? [] })
  }

  const f = cuerpo.foto as Record<string, unknown> | undefined
  if (f && typeof f === 'object') {
    const codigo = String(f.c ?? '')
    const ext = String(f.ext ?? '').toLowerCase()
    const huella = String(f.h ?? '')
    if (!/^[A-Za-z0-9._-]{1,30}$/.test(codigo) || !TIPOS[ext] || !/^[0-9a-f]{40}$/.test(huella) || typeof f.b64 !== 'string')
      return responder(400, { ok: false, error: 'Foto mal formada.' })
    let bytes: Uint8Array
    try {
      bytes = Uint8Array.from(atob(f.b64), (ch) => ch.charCodeAt(0))
    } catch {
      return responder(400, { ok: false, error: 'La foto no viene en base64.' })
    }
    // Comprobación mínima de que es una imagen de verdad (cabecera del fichero).
    const cab = Array.from(bytes.slice(0, 12))
    const esImagen =
      (cab[0] === 0xff && cab[1] === 0xd8) || // JPEG
      (cab[0] === 0x89 && cab[1] === 0x50 && cab[2] === 0x4e && cab[3] === 0x47) || // PNG
      (cab[0] === 0x47 && cab[1] === 0x49 && cab[2] === 0x46) || // GIF
      (cab[8] === 0x57 && cab[9] === 0x45 && cab[10] === 0x42 && cab[11] === 0x50) // WEBP
    if (!esImagen) return responder(400, { ok: false, error: 'El fichero no es una imagen.' })
    const base = `gw/${codigo.replace(/[^A-Za-z0-9_-]/g, '_')}`
    const extra = f.n === undefined || f.n === null ? 0 : Number(f.n)
    if (!Number.isInteger(extra) || extra < 0 || extra > 12) return responder(400, { ok: false, error: 'Número de foto extra no válido.' })
    const ruta = `${extra ? `${base}/${extra}` : base}.${ext === 'jpeg' ? 'jpg' : ext}`
    const { error: eSub } = await admin.storage.from('web').upload(ruta, bytes, { contentType: TIPOS[ext], upsert: true, cacheControl: '604800' })
    if (eSub) return responder(500, { ok: false, error: `No se pudo guardar la foto: ${eSub.message}` })
    // ?v= cambia con la huella: el navegador no se queda con la foto vieja si en GeminisWin la cambian.
    const url = `${admin.storage.from('web').getPublicUrl(ruta).data.publicUrl}?v=${huella.slice(0, 10)}`
    if (extra) return responder(200, { ok: true, url })
    const { data, error } = await admin.rpc('fn_espejo_gw_foto_guardada', { p_codigo: codigo, p_url: url, p_huella: huella })
    if (error) return responder(500, { ok: false, error: error.message })
    if (data === true) await quitarOtrosFormatos(admin, [ruta])
    return responder(200, { ok: true, guardada: data === true })
  }
  const inf = cuerpo.informe_fotos as Record<string, unknown> | undefined
  if (inf && typeof inf === 'object') {
    const detalle = JSON.stringify(inf.detalle ?? {})
    const { error } = await admin.from('agente_actividad').insert({
      agente: 'pc_monica',
      tarea: 'fotos_web',
      resumen: String(inf.resumen ?? '').slice(0, 500),
      ok: inf.ok === true,
      detalle: detalle.length <= 20000 ? JSON.parse(detalle) : { recortado: true },
      equipo: String(cuerpo.equipo ?? '').slice(0, 60) || null,
    })
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }
  const g = cuerpo.galeria as Record<string, unknown> | undefined
  if (g && typeof g === 'object') {
    const codigo = String(g.c ?? '')
    if (!/^[A-Za-z0-9._-]{1,30}$/.test(codigo) || !Array.isArray(g.urls) || !/^[0-9a-f]{40}$/.test(String(g.h ?? '')))
      return responder(400, { ok: false, error: 'Galería mal formada.' })
    const { data, error } = await admin.rpc('fn_espejo_gw_galeria_guardada', { p_codigo: codigo, p_urls: g.urls, p_huella: String(g.h) })
    if (error) return responder(400, { ok: false, error: error.message })
    if (data === true) {
      const rutas = (g.urls as unknown[]).map((u) => String(u).split('?')[0].split('/object/public/web/')[1]).filter((r): r is string => !!r && r.startsWith('gw/'))
      await quitarOtrosFormatos(admin, rutas)
    }
    return responder(200, { ok: true, guardada: data === true })
  }
  return responder(400, { ok: false, error: 'No entiendo la petición.' })
})
