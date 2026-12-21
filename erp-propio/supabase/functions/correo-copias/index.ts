// Edge Function «correo-copias» (Rober, 28/11/2026): lo que E-milio ha cogido del correo y hay que dejar en las carpetas de
// la oficina. La nube no llega a esas carpetas, así que las copia el programa del PC scripts/correo/copiar_correo.py, que llama aquí:
//
//   POST { pendientes: true, tipos?: [...] }  → [{ id, tipo, nombre, proveedor, url }] (url firmada, 15 min) de lo que aún no se
//                                               ha copiado. tipos = los que ese PC sabe dónde dejar (sin tipos, programa antiguo:
//                                               solo tarifa, factura y plantilla). Siempre dentro de parámetro correo.copiar_tipos.
//                                               Tipo «pedido_gw» (4/12/2026): los Excel de GeminisWin de los pedidos del ERP, para
//                                               que Gemma los importe (compra_pedido_gw_envio); su id es «pedido:<n>».
//                                               Con cada uno va la confirmación del proveedor recibida por correo, si la hay
//                                               (id «pedidodoc:<n>», 21/12/2026).
//   POST { copiado: id, rutas: ['C:\…', …] } → apunta copiado_en / copia_ruta
//   (4/12/2026) Con capacidades ['retirar'] (programa nuevo), la lista trae también «retirar»: [{ id, rutas, url }], copias en
//   la red que sobran (copia_retirar). El programa borra cada ruta SOLO si el fichero es idéntico al del ERP y contesta
//   POST { retirado: id, quedan: [rutas que no ha podido borrar] }. Al programa antiguo no se le dan los documentos que tienen
//   copias por retirar (las volvería a dejar sueltas en la carpeta de tarifas, sin subcarpeta del año).
//
// Documentos sin nombre ordenado (desgloses, propuestas, albaranes): se les pone «PROVEEDOR TIPO Nº.ext».
//
// Seguridad: verify_jwt = false (llama un programa); exige la cabecera «x-copias-clave», de la que en la base de datos solo
// está la huella (reparto_privado.puente_copias, fn_correo_copias_clave_ok). Solo da ficheros de E-milio y de la cola de Gemma,
// y solo apunta copias.

import { createClient } from 'jsr:@supabase/supabase-js@2'

const limpio = (t: string) => t.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60)
const responder = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const clave = req.headers.get('x-copias-clave') ?? ''
  const { data: vale, error: eClave } = clave.length >= 32 && clave.length <= 200 ? await sb.rpc('fn_correo_copias_clave_ok', { p_clave: clave }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; se reintenta en la siguiente pasada.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave incorrecta.' })

  let cuerpo: { pendientes?: boolean; tipos?: unknown; capacidades?: unknown; copiado?: number | string; rutas?: unknown; retirado?: number; quedan?: unknown } = {}
  try {
    cuerpo = await req.json()
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }

  if (cuerpo.pendientes === true) {
    const { data: par } = await sb.from('parametro').select('valor').eq('clave', 'correo.copiar_tipos').maybeSingle()
    const permitidos = Array.isArray(par?.valor) ? (par!.valor as string[]) : ['tarifa']
    const pide = Array.isArray(cuerpo.tipos) ? cuerpo.tipos.map(String) : ['tarifa', 'factura', 'plantilla']
    const tipos = [...permitidos, 'pedido_gw'].filter((t) => pide.includes(t))
    const tiposDoc = tipos.filter((t) => t !== 'pedido_gw')
    const nuevo = Array.isArray(cuerpo.capacidades) && cuerpo.capacidades.includes('retirar')
    const lista: { id: number | string; tipo: string; nombre: string; proveedor: string | null; url: string }[] = []
    if (tipos.includes('pedido_gw')) {
      const { data: env, error } = await sb
        .from('compra_pedido_gw_envio')
        .select('id, nombre, archivo, estado, proveedor:proveedor_codigo(nombre)')
        .is('copiado_en', null)
        .in('estado', ['pendiente', 'repetido'])
        .order('id')
        .limit(30)
      if (error) return responder(500, { ok: false, error: error.message })
      for (const e of env ?? []) {
        const { data: f } = await sb.storage.from('pedidos_gw').createSignedUrl(e.archivo as string, 900)
        const prov = (e.proveedor as unknown as { nombre?: string } | null)?.nombre ?? null
        // «repetido»: el pedido ya se subió a GeminisWin; va solo al archivo, nunca a la carpeta que importa Gemma.
        if (f?.signedUrl) lista.push({ id: `pedido:${e.id}`, tipo: e.estado === 'repetido' ? 'pedido_gw_repetido' : 'pedido_gw', nombre: e.nombre as string, proveedor: prov, url: f.signedUrl })
      }
      // (21/12/2026) Junto al Excel va la confirmación del proveedor que llegó por correo (Grafoplás y similares no mandan
      // factura con el pedido): Gemma la tiene a mano para comprobar. Su id es «pedidodoc:<n>» y se apunta aparte, para que
      // un fallo al copiarla no se pierda. Solo pedidos que Gemma aún no ha subido, de la última semana.
      const { data: sinDoc } = await sb
        .from('compra_pedido_gw_envio')
        .select('id, nombre, tienda_terminal_codigo, numero, proveedor:proveedor_codigo(nombre)')
        .is('confirmacion_copiada_en', null)
        .eq('estado', 'pendiente')
        .gte('creado_en', new Date(Date.now() - 7 * 86400000).toISOString())
        .order('id')
        .limit(30)
      for (const e of sinDoc ?? []) {
        const { data: ds } = await sb
          .from('correo_proveedor_documento')
          .select('archivo, asunto')
          .eq('tipo', 'propuesta')
          .eq('pedido_origen', 'ERP')
          .eq('pedido_tienda', e.tienda_terminal_codigo)
          .eq('pedido_numero', e.numero)
          .neq('estado', 'descartado')
          .not('archivo', 'is', null)
          .order('recibido_en', { ascending: false })
          .limit(10)
        // La confirmación del proveedor, no un «RE:» de la conversación (ese arrastra la primera versión citada).
        const d = (ds ?? []).find((x: { asunto: string | null }) => !/^\s*(re|rv|fw|fwd)\s*:/i.test(x.asunto ?? '')) ?? (ds ?? [])[0]
        if (!d?.archivo) continue
        const { data: f } = await sb.storage.from('correo_proveedores').createSignedUrl(d.archivo as string, 900)
        const ext = String(d.archivo).match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'pdf'
        const prov = (e.proveedor as unknown as { nombre?: string } | null)?.nombre ?? null
        if (f?.signedUrl) lista.push({ id: `pedidodoc:${e.id}`, tipo: 'pedido_gw', nombre: `${String(e.nombre).replace(/\.[^.]+$/, '')} - CONFIRMACION PROVEEDOR.${ext}`, proveedor: prov, url: f.signedUrl })
      }
    }
    if (tiposDoc.length) {
      const { data, error } = await sb
        .from('correo_proveedor_documento')
        .select('id, tipo, nombre_ordenado, archivo, adjunto_nombre, documento_numero, recibido_en, copia_retirar, proveedor:proveedor_codigo(nombre)')
        .in('tipo', tiposDoc)
        .is('copiado_en', null)
        .neq('estado', 'descartado')
        .not('archivo', 'is', null)
        .order('id')
        .limit(50)
      if (error) return responder(500, { ok: false, error: error.message })
      for (const d of data ?? []) {
        if (!nuevo && d.copia_retirar) continue
        const prov = (d.proveedor as unknown as { nombre?: string } | null)?.nombre ?? null
        const ext = String(d.archivo).match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'pdf'
        const nombre = (d.nombre_ordenado as string | null) ?? `${limpio(prov ?? 'PROVEEDOR')} ${String(d.tipo).toUpperCase()} ${limpio(String(d.documento_numero ?? String(d.adjunto_nombre ?? '').replace(/\.[^.]+$/, '')))}.${ext}`
        const { data: f } = await sb.storage.from('correo_proveedores').createSignedUrl(d.archivo as string, 900)
        if (f?.signedUrl) lista.push({ id: d.id, tipo: d.tipo, nombre, proveedor: prov, url: f.signedUrl })
      }
    }
    const retirar: { id: number; rutas: string[]; url: string }[] = []
    if (nuevo) {
      const { data: ret } = await sb.from('correo_proveedor_documento').select('id, archivo, copia_retirar').not('copia_retirar', 'is', null).not('archivo', 'is', null).order('id').limit(50)
      for (const d of ret ?? []) {
        const { data: f } = await sb.storage.from('correo_proveedores').createSignedUrl(d.archivo as string, 900)
        const rutas = String(d.copia_retirar).split(' | ').map((r) => r.trim()).filter(Boolean)
        if (f?.signedUrl && rutas.length) retirar.push({ id: d.id as number, rutas, url: f.signedUrl })
      }
    }
    return responder(200, { ok: true, tipos, documentos: lista, retirar })
  }

  const pedidoDoc = typeof cuerpo.copiado === 'string' ? Number(String(cuerpo.copiado).match(/^pedidodoc:(\d+)$/)?.[1]) : NaN
  if (Number.isFinite(pedidoDoc)) {
    const rutas = Array.isArray(cuerpo.rutas) ? cuerpo.rutas.map(String).map((r) => r.slice(0, 300)).slice(0, 5) : []
    const { error } = await sb.from('compra_pedido_gw_envio').update({ confirmacion_copiada_en: new Date().toISOString(), confirmacion_ruta: rutas.join(' | ') || null }).eq('id', pedidoDoc)
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }
  const pedido = typeof cuerpo.copiado === 'string' ? Number(String(cuerpo.copiado).match(/^pedido:(\d+)$/)?.[1]) : NaN
  if (typeof cuerpo.copiado === 'number' || Number.isFinite(pedido)) {
    const rutas = Array.isArray(cuerpo.rutas) ? cuerpo.rutas.map(String).map((r) => r.slice(0, 300)).slice(0, 5) : []
    const cambios = { copiado_en: new Date().toISOString(), copia_ruta: rutas.join(' | ') || null }
    const { error } = Number.isFinite(pedido)
      ? await sb.from('compra_pedido_gw_envio').update(cambios).eq('id', pedido)
      : await sb.from('correo_proveedor_documento').update(cambios).eq('id', cuerpo.copiado as number)
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }
  if (typeof cuerpo.retirado === 'number') {
    const quedan = Array.isArray(cuerpo.quedan) ? cuerpo.quedan.map(String).map((r) => r.slice(0, 300)).slice(0, 5) : []
    const { error } = await sb.from('correo_proveedor_documento').update({ copia_retirar: quedan.join(' | ') || null }).eq('id', cuerpo.retirado)
    if (error) return responder(500, { ok: false, error: error.message })
    return responder(200, { ok: true })
  }
  return responder(400, { ok: false, error: 'No entiendo la petición.' })
})
