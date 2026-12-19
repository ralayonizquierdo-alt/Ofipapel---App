// Edge Function «correo-proveedores-texto» (Rober, 19/12/2026: «E-milio no ha procesado la propuesta de Grafoplás»).
// Causa: Grafoplás manda la confirmación del pedido ESCRITA en el propio correo, sin PDF, y E-milio solo mira correos
// con adjunto. Esta función busca esos correos (proveedor conocido, asunto de pedido, con líneas de artículos), guarda
// el texto como PDF en el mismo sitio que los demás y le deja a E-milio la orden «releer»: a partir de ahí el documento
// sigue el camino de siempre (clasificar, buscar el pedido y compararlo).
// Solo LEE el buzón. La llama pg_cron (erp_correo_proveedores_texto) con la clave interna, como a E-milio.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { PDFDocument, StandardFonts } from 'npm:pdf-lib@1.17.1'

const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
const responder = (c: Record<string, unknown>, estado = 200) => new Response(JSON.stringify(c), { status: estado, headers: { 'Content-Type': 'application/json' } })
const GENERICOS = new Set(['gmail.com', 'hotmail.com', 'hotmail.es', 'outlook.com', 'outlook.es', 'yahoo.com', 'yahoo.es', 'live.com', 'icloud.com', 'msn.com'])
const NOMBRE = 'Texto del correo.pdf'
const MAX_PASADA = 3

async function llamadaPermitida(req: Request): Promise<boolean> {
  const servicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (servicio && bearer === servicio) return true
  const interna = req.headers.get('x-interna-clave') ?? ''
  if (!interna) return false
  const { data } = await sb.rpc('fn_clave_interna_ok', { p_clave: interna })
  return data === true
}

/** Proveedor por el correo exacto de su ficha, por el dominio, o porque ya nos ha mandado documentos desde esa dirección. */
async function proveedorDe(correo: string): Promise<{ codigo: string; por: string } | null> {
  const dominio = correo.split('@')[1] ?? ''
  const { data: par } = await sb.from('parametro').select('valor').eq('clave', 'correo.remitentes_proveedor').maybeSingle()
  const cod = par?.valor && typeof par.valor === 'object' ? (par.valor as Record<string, unknown>)[correo] : null
  if (typeof cod === 'string' && cod) return { codigo: cod, por: 'agente' }
  const { data: ex } = await sb.from('proveedor').select('codigo, email').ilike('email', `%${correo}%`).limit(5)
  const exacto = (ex ?? []).find((p) => String(p.email ?? '').toLowerCase().split(/[;,\s]+/).includes(correo))
  if (exacto) return { codigo: exacto.codigo, por: 'correo' }
  const { data: antes } = await sb.from('correo_proveedor_documento').select('proveedor_codigo').eq('remitente', correo).not('proveedor_codigo', 'is', null).order('id', { ascending: false }).limit(1)
  if (antes?.[0]?.proveedor_codigo) return { codigo: antes[0].proveedor_codigo, por: 'correo' }
  if (dominio && !GENERICOS.has(dominio)) {
    const { data } = await sb.from('proveedor').select('codigo').or(`email.ilike.%@${dominio}%,web.ilike.%${dominio}%`).limit(3)
    if (data?.length === 1) return { codigo: data[0].codigo, por: 'dominio' }
  }
  return null
}

// Las columnas de la tabla del correo vienen separadas por tabuladores: se marcan con « | » para que no se peguen
// (la descripción «…MATTIO 14086» y la cantidad «10.000» se leían juntas).
const limpia = (s: string) =>
  s.replace(/\t/g, ' | ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u20AC/g, 'EUR').replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')

async function textoAPdf(titulo: string, texto: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const fuente = await doc.embedFont(StandardFonts.Courier)
  const tam = 7.5, ancho = 842, alto = 595, margen = 28, salto = 9.5
  const porLinea = Math.floor((ancho - margen * 2) / (tam * 0.6))
  const lineas: string[] = [limpia(titulo), '']
  for (const l of texto.replace(/\r/g, '').split('\n')) {
    let resto = limpia(l).replace(/\s+$/, '')
    if (!resto) { lineas.push(''); continue }
    while (resto.length > porLinea) { lineas.push(resto.slice(0, porLinea)); resto = '    ' + resto.slice(porLinea) }
    lineas.push(resto)
  }
  let pagina = doc.addPage([ancho, alto])
  let y = alto - margen
  for (const l of lineas.slice(0, 4000)) {
    if (y < margen) { pagina = doc.addPage([ancho, alto]); y = alto - margen }
    if (l) pagina.drawText(l, { x: margen, y, size: tam, font: fuente })
    y -= salto
  }
  return await doc.save()
}

Deno.serve(async (req) => {
  if (!(await llamadaPermitida(req))) return responder({ ok: false, error: 'No autorizado.' }, 401)
  try {
    const { data: ag } = await sb.from('agente').select('activo').eq('codigo', 'correo_proveedores').maybeSingle()
    if (ag && ag.activo === false) return responder({ ok: true, parado: true })
    const { data: emp } = await sb.from('empresa').select('correo_remitente_compras').order('codigo').limit(1).maybeSingle()
    const buzon = String(emp?.correo_remitente_compras ?? '').trim().toLowerCase()
    if (!buzon) return responder({ ok: true, nuevos: 0 })
    const propio = buzon.split('@')[1] ?? ''
    const r = await fetch(`https://login.microsoftonline.com/${Deno.env.get('AZURE_TENANT_ID') ?? ''}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: Deno.env.get('AZURE_LECTURA_CLIENT_ID') ?? '', client_secret: Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') ?? '', scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    })
    const tk = await r.json()
    if (!r.ok || !tk.access_token) throw new Error('Microsoft no ha dado acceso de lectura.')
    const cab = { Authorization: `Bearer ${tk.access_token}` }
    const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}`
    const filtro = encodeURIComponent(`receivedDateTime ge ${new Date(Date.now() - 3 * 86400000).toISOString()} and hasAttachments eq false`)
    type Msj = { id: string; internetMessageId?: string; receivedDateTime: string; subject?: string; from?: { emailAddress?: { address?: string; name?: string } } }
    // También la papelera: si el correo se borra antes de que pase E-milio, la propuesta no se puede perder.
    const mensajes: Msj[] = []
    for (const carpeta of ['inbox', 'deleteditems']) {
      const g = await fetch(`${base}/mailFolders/${carpeta}/messages?$filter=${filtro}&$orderby=receivedDateTime desc&$top=50&$select=id,internetMessageId,receivedDateTime,subject,from`, { headers: cab })
      if (!g.ok) { if (carpeta === 'inbox') throw new Error(`Microsoft (${g.status})`); continue }
      mensajes.push(...(((await g.json()).value ?? []) as Msj[]))
    }
    let nuevos = 0
    for (const m of mensajes) {
      if (nuevos >= MAX_PASADA) break
      if (!/pedido|propuesta|proforma|order/i.test(m.subject ?? '')) continue
      const remitente = String(m.from?.emailAddress?.address ?? '').toLowerCase().trim()
      if (!remitente.includes('@') || remitente.endsWith(`@${propio}`)) continue
      const idMensaje = m.internetMessageId || m.id
      const { data: ya } = await sb.from('correo_proveedor_documento').select('id').eq('mensaje_id', idMensaje).eq('adjunto_nombre', NOMBRE).maybeSingle()
      if (ya) continue
      const prov = await proveedorDe(remitente)
      if (!prov) continue
      const b = await fetch(`${base}/messages/${m.id}?$select=body`, { headers: { ...cab, Prefer: 'outlook.body-content-type="text"' } })
      if (!b.ok) continue
      const texto = String((await b.json()).body?.content ?? '').trim().slice(0, 200_000)
      // Tiene que traer líneas de artículos (varias líneas con precios): un «gracias, recibido» no es una propuesta.
      if ((texto.match(/^.*\d+[.,]\d{2,}.*$/gm) ?? []).length < 3) continue
      const asunto = (m.subject ?? '').slice(0, 300)
      const bytes = await textoAPdf(`${asunto} - ${remitente} - ${m.receivedDateTime}`, texto)
      const ruta = `${m.receivedDateTime.slice(0, 7)}/${crypto.randomUUID()}.pdf`
      const sube = await sb.storage.from('correo_proveedores').upload(ruta, bytes, { contentType: 'application/pdf' })
      if (sube.error) throw new Error(`No se ha podido guardar el PDF: ${sube.error.message}`)
      const { data: fila, error: ei } = await sb.from('correo_proveedor_documento').insert({
        buzon, mensaje_id: idMensaje, adjunto_nombre: NOMBRE, recibido_en: m.receivedDateTime, remitente, remitente_nombre: m.from?.emailAddress?.name ?? null,
        asunto, archivo: ruta, tamano: bytes.length, proveedor_codigo: prov.codigo, proveedor_por: prov.por, tipo: 'sin_clasificar', estado: 'nuevo',
        correo_texto: texto.replace(/\t/g, ' | ').replace(/ +/g, ' ').replace(/\n\s*\n+/g, '\n').slice(0, 6000),
      }).select('id').maybeSingle()
      if (ei || !fila) throw new Error(`No se ha podido apuntar el documento: ${ei?.message ?? ''}`)
      await sb.from('agente_orden').insert({ agente: 'correo_proveedores', orden: 'releer', parametros: { documento: fila.id }, pedida_por: 'E-milio (correo sin adjunto)' })
      nuevos++
    }
    return responder({ ok: true, nuevos })
  } catch (e) {
    return responder({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
