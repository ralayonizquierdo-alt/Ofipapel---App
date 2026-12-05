// Edge Function «fotografo» — el Fotógrafo busca fotos en Icecat (fase 2, 5/12/2026; migración
// 20261206_fotografo_sustituir_icecat.sql; diseño en erp-propio/docs/AGENTE_FOTOGRAFO.md).
//
//   POST { accion: 'icecat', limite?: 1-25 }  → busca en Icecat las siguientes filas sin foto de foto_articulo_nuevo
//                                                (artículos nuevos con EAN y fotos a sustituir), guarda la foto en el
//                                                bucket privado «fotografo» y la deja «para aprobar».
//                                                Devuelve { ok, buscadas, encontradas, quedan }.
//
// Icecat: cuenta PÚBLICA y gratuita «openIcecat-live» (Open Icecat). No es un secreto: no lleva contraseña ni clave,
// solo da el catálogo abierto (marcas patrocinadoras). Las marcas de pago contestan 403 y se apuntan como tales.
//
// Seguridad: la llama un empleado desde el ERP con su sesión. Todo se hace CON SU SESIÓN (sin clave de servicio):
// las políticas del bucket y las funciones fn_fotografo_* comprueban el permiso del Gestor de Pedidos a Proveedores,
// y como hay usuario, ninguna foto se aprueba sola. Solo se descargan fotos de images.icecat.biz.

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const responder = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const USUARIO_ICECAT = 'openIcecat-live' // cuenta pública de Open Icecat, no es una credencial
const MAX_FOTO = 10 * 1024 * 1024

// Marca normalizada para comparar la de GeminisWin con la de Icecat («H.P.» = «HP», «KIOSERA-MITA» ≈ «KYOCERA»).
const SINONIMOS: Record<string, string> = { KIOSERAMITA: 'KYOCERA', KYOCERAMITA: 'KYOCERA', KESINGSTON: 'KENSINGTON', DYMOESSELTE: 'DYMO', ESSELTEDYMO: 'DYMO', FABERCASTELL: 'FABERCASTELL' }
const normal = (m: string | null | undefined) => {
  const n = (m ?? '').toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, '')
  return SINONIMOS[n] ?? n
}
const genericas = /^(VARIAS|VARIASMARCAS|COMPATIBLE|COMPATIBLES|QOFFICE|QCONNECT|ALDEAS)/

interface Fila { id: number; eans: string[] | null; marca: string | null; descripcion: string | null }
interface Hallazgo { ean: string; marca: string; titulo: string; foto: string; ancho: number; alto: number }

async function buscarIcecat(ean: string): Promise<{ hallazgo?: Hallazgo; dePago?: boolean }> {
  const url = `https://live.icecat.biz/api?UserName=${USUARIO_ICECAT}&Language=es&GTIN=${encodeURIComponent(ean)}`
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (r.status === 403) return { dePago: true }
  if (!r.ok) return {}
  const d = await r.json().catch(() => null)
  const datos = d?.data
  const img = datos?.Image
  if (!img?.HighPic) return {}
  return {
    hallazgo: {
      ean,
      marca: String(datos?.GeneralInfo?.Brand ?? ''),
      titulo: String(datos?.GeneralInfo?.Title ?? ''),
      foto: String(img.HighPic),
      ancho: Number(img.HighPicWidth) || 0,
      alto: Number(img.HighPicHeight) || 0,
    },
  }
}

function tipoImagen(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8) return { ext: 'jpg', mime: 'image/jpeg' }
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', mime: 'image/png' }
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { ext: 'webp', mime: 'image/webp' }
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })

  const authorization = req.headers.get('Authorization') ?? ''
  const clavePublica = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', clavePublica, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const jwt = authorization.replace(/^Bearer\s+/i, '')
  const { data: usuario } = jwt ? await sb.auth.getUser(jwt) : { data: null }
  if (!usuario?.user) return responder(401, { ok: false, error: 'Inicia sesión en el ERP.' })
  const { data: puede } = await sb.rpc('fn_puede', { p_codigo: '/gestor-pedidos-proveedor' })
  if (puede !== true) return responder(403, { ok: false, error: 'No tienes permiso del Gestor de Pedidos a Proveedores.' })

  let cuerpo: { accion?: string; limite?: number }
  try {
    cuerpo = await req.json()
  } catch {
    return responder(400, { ok: false, error: 'Petición no válida.' })
  }
  if (cuerpo.accion !== 'icecat') return responder(400, { ok: false, error: 'Acción no válida.' })

  const limite = Math.min(Math.max(Number(cuerpo.limite) || 10, 1), 25)
  const { data: filas, error: eFilas } = await sb.rpc('fn_fotografo_para_icecat', { p_limite: limite })
  if (eFilas) return responder(500, { ok: false, error: eFilas.message })

  let encontradas = 0
  for (const f of (filas ?? []) as Fila[]) {
    const eans = (f.eans ?? []).filter((e) => /^\d{12,14}$/.test(e))
    if (!eans.length) {
      await sb.rpc('fn_fotografo_buscado', { p_id: f.id, p_aviso: 'Sin código de barras del fabricante: no se puede buscar en Icecat.' })
      continue
    }
    let hallazgo: Hallazgo | undefined
    let dePago = false
    for (const e of eans.slice(0, 8)) {
      try {
        const r = await buscarIcecat(e)
        if (r.dePago) dePago = true
        if (r.hallazgo) { hallazgo = r.hallazgo; break }
      } catch { /* Icecat no contesta: se prueba el siguiente código */ }
    }
    if (!hallazgo) {
      await sb.rpc('fn_fotografo_buscado', {
        p_id: f.id,
        p_aviso: dePago ? 'Esta marca solo está en el catálogo de pago de Icecat: buscar con Lens.' : 'No está en Icecat: buscar con Lens.',
      })
      continue
    }
    try {
      const u = new URL(hallazgo.foto)
      if (u.protocol !== 'https:' || u.hostname !== 'images.icecat.biz') throw new Error('Foto fuera de Icecat.')
      const r = await fetch(u, { signal: AbortSignal.timeout(30_000) })
      if (!r.ok) throw new Error(`Icecat no dio la foto (${r.status}).`)
      const bytes = new Uint8Array(await r.arrayBuffer())
      if (bytes.length > MAX_FOTO) throw new Error('La foto de Icecat pesa demasiado.')
      const t = tipoImagen(bytes)
      if (!t) throw new Error('Lo que dio Icecat no es una foto.')
      const ruta = `${f.id}/icecat-${Date.now()}.${t.ext}`
      const { error: eSub } = await sb.storage.from('fotografo').upload(ruta, bytes, { contentType: t.mime })
      if (eSub) throw new Error(eSub.message)

      // Revisión: la marca de Icecat tiene que ser la del artículo (salvo marcas genéricas o compatibles, que se
      // miran a ojo) y la foto, de 600 px o más.
      const nuestra = normal(f.marca), suya = normal(hallazgo.marca)
      const marcaOk = !nuestra || genericas.test(nuestra) || suya.includes(nuestra) || nuestra.includes(suya)
      const tamanoOk = hallazgo.ancho >= 600 && hallazgo.alto >= 600
      const motivo = !marcaOk
        ? `Icecat dice que este código de barras (${hallazgo.ean}) es de ${hallazgo.marca}, no de ${f.marca}: puede que el código esté mal en GeminisWin.`
        : !tamanoOk
          ? `La foto de Icecat es pequeña (${hallazgo.ancho} × ${hallazgo.alto} px).`
          : null
      const revision = { ok: marcaOk && tamanoOk, marca_icecat: hallazgo.marca, titulo_icecat: hallazgo.titulo, ean: hallazgo.ean, motivo }
      const { error: eFoto } = await sb.rpc('fn_fotografo_foto', {
        p_id: f.id, p_ruta: ruta, p_fuente: 'icecat', p_origen_url: hallazgo.foto,
        p_ancho: hallazgo.ancho || null, p_alto: hallazgo.alto || null, p_revision: revision,
      })
      if (eFoto) throw new Error(eFoto.message)
      await sb.rpc('fn_fotografo_buscado', { p_id: f.id, p_aviso: null })
      encontradas++
    } catch (e) {
      await sb.rpc('fn_fotografo_buscado', { p_id: f.id, p_aviso: `Icecat la tiene, pero no se pudo guardar: ${e instanceof Error ? e.message : 'error'}` })
    }
  }

  const { data: resto } = await sb.rpc('fn_fotografo_para_icecat', { p_limite: 25 })
  return responder(200, { ok: true, buscadas: (filas ?? []).length, encontradas, quedan: (resto ?? []).length })
})
