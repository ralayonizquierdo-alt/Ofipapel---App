// Edge Function «albaranes-pdf-ingesta» (Rober, 10/12/2026; notas 525-528): los albaranes en PDF que GeminisWin deja en
// \\SERVER-OFIPAPEL\Aplicaciones\PDF_ALBARANES\<código cliente>\ acaban en UN borrador de correo en compras@, con todos los PDF,
// para que Rober lo abra y lo envíe. El ERP no envía nada.
//
// La llama el programa del PC (scripts/presupuestos/enviar_presupuestos.py), con la misma clave que los presupuestos
// (cabecera «x-presupuestos-clave», huella en reparto_privado.puente_presupuestos):
//   POST { cliente: '01298', lote: '01298-20261210-...', archivo: 'Albaran 2472962.pdf', pdf_base64: '…' } → { ok }
//        un PDF del lote (se guarda en el bucket privado albaranes_pdf)
//   POST { cliente: '01298', lote: '…', cerrar: true } → { ok, para, enlace }
//        crea el borrador con todos los PDF del lote. Si falla, el lote queda «error» y el programa no mueve los PDF.
//
// Destinatario: el correo recordado del cliente (albaran_pdf_destino, el de la AGENDA de GeminisWin, que aún no está en el
// ERP). Sin él, el borrador sale sin destinatario y lo pone Rober. Firma: la de compras (empleado ROBER).
// Buzón: empresa.correo_remitente_compras, con la app de Microsoft de lectura (AZURE_LECTURA_*), que tiene Mail.ReadWrite
// en ese buzón: crear un borrador es escribir en el buzón, no enviar. Adjuntos de 3 MB o más, por partes (sesión de subida).

import { createClient } from 'jsr:@supabase/supabase-js@2'

const MAX_PDF = 10 * 1024 * 1024
const MAX_LOTE = 18 * 1024 * 1024
const DIRECTO_MAX = 3 * 1024 * 1024
const PARTE = 320 * 1024 * 10
const LOGO_URL = Deno.env.get('LOGO_FIRMA_URL') ?? 'https://ofipapel-erp-propio-preview.netlify.app/marca/logo-firma.png'
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const responder = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function tokenLectura(): Promise<string> {
  const tenant = Deno.env.get('AZURE_TENANT_ID') ?? ''
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('AZURE_LECTURA_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') ?? '',
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  })
  const d = await r.json()
  if (!r.ok || !d.access_token) throw new Error(`Microsoft no ha dado acceso al buzón: ${d.error_description ?? d.error ?? r.status}`)
  return d.access_token
}

async function comprobar(r: Response, que: string): Promise<void> {
  if (r.ok) return
  const t = await r.text()
  throw new Error(`${que} (${r.status}): ${t.slice(0, 300)}`)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Método no permitido.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const clave = req.headers.get('x-presupuestos-clave') ?? ''
  const { data: vale, error: eClave } = clave.length >= 32 && clave.length <= 200 ? await sb.rpc('fn_presupuestos_clave_ok', { p_clave: clave }) : { data: false, error: null }
  if (eClave) return responder(503, { ok: false, error: 'El servidor está ocupado; reintenta en un momento.' })
  if (vale !== true) return responder(401, { ok: false, error: 'Clave incorrecta.' })

  let c: { cliente?: string; lote?: string; archivo?: string; pdf_base64?: string; cerrar?: boolean } = {}
  try {
    c = await req.json()
  } catch {
    return responder(400, { ok: false, error: 'El contenido no es JSON.' })
  }
  const cliente = String(c.cliente ?? '').trim()
  const lote = String(c.lote ?? '').trim()
  if (!/^\d{1,10}$/.test(cliente)) return responder(400, { ok: false, error: 'El código del cliente no es válido.' })
  if (!/^[\w-]{6,80}$/.test(lote)) return responder(400, { ok: false, error: 'El lote no es válido.' })
  const { data: cli } = await sb.from('cliente').select('codigo, nombre').eq('codigo', cliente).maybeSingle()
  if (!cli) return responder(400, { ok: false, error: `No existe el cliente ${cliente}.` })

  // Mes de los albaranes: las copias se facturan a mes vencido (lo de noviembre sale a primeros de diciembre).
  const hoy = new Date()
  const mesAnt = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)
  const mesTxt = `${MESES[mesAnt.getMonth()]} ${mesAnt.getFullYear()}`

  let { data: env } = await sb.from('albaran_pdf_envio').select('*').eq('lote', lote).maybeSingle()
  if (env && env.estado === 'borrador') return responder(200, { ok: true, ya: true, para: env.para, enlace: env.borrador_enlace })
  if (!env) {
    const { data: dest } = await sb.from('albaran_pdf_destino').select('para').eq('cliente_codigo', cliente).maybeSingle()
    const ins = await sb
      .from('albaran_pdf_envio')
      .insert({
        lote, cliente_codigo: cliente, cliente_nombre: cli.nombre, para: dest?.para ?? '', estado: 'subiendo',
        asunto: `Albaranes copias ${mesTxt} · ${cli.nombre ?? cliente}`,
        texto: `Buenos días:\n\nLes adjuntamos los albaranes de copias de ${mesTxt}.\n\nUn saludo.`,
        archivos: [], creado_por: 'programa PDF_ALBARANES',
      })
      .select('*')
      .single()
    if (ins.error) return responder(500, { ok: false, error: ins.error.message })
    env = ins.data
  }
  if (env.cliente_codigo !== cliente) return responder(400, { ok: false, error: 'Ese lote es de otro cliente.' })
  const archivos = (env.archivos ?? []) as { ruta: string; nombre: string; bytes: number }[]

  // Un PDF del lote.
  if (!c.cerrar) {
    const archivo = String(c.archivo ?? '').replace(/[\\/:*?"<>|\r\n]+/g, '-').trim().slice(0, 120)
    if (!/\.pdf$/i.test(archivo)) return responder(400, { ok: false, error: 'El archivo tiene que ser un PDF.' })
    let bytes: Uint8Array
    try {
      bytes = Uint8Array.from(atob(String(c.pdf_base64 ?? '')), (x) => x.charCodeAt(0))
    } catch {
      return responder(400, { ok: false, error: 'El PDF no viene bien codificado.' })
    }
    if (bytes.length < 100 || String.fromCharCode(...bytes.subarray(0, 4)) !== '%PDF') return responder(400, { ok: false, error: 'Eso no es un PDF.' })
    if (bytes.length > MAX_PDF) return responder(413, { ok: false, error: 'El PDF pesa más de 10 MB.' })
    if (archivos.some((a) => a.nombre === archivo)) return responder(200, { ok: true, ya: true })
    const total = archivos.reduce((s, a) => s + a.bytes, 0) + bytes.length
    if (total > MAX_LOTE) return responder(413, { ok: false, error: 'Los PDF de este cliente pasan de 18 MB: no caben en un correo.' })
    const ruta = `${cliente}/${lote}/${archivo}`
    const sube = await sb.storage.from('albaranes_pdf').upload(ruta, bytes, { contentType: 'application/pdf', upsert: true })
    if (sube.error) return responder(500, { ok: false, error: `No se ha podido guardar el PDF: ${sube.error.message}` })
    const { error: eU } = await sb.from('albaran_pdf_envio').update({ archivos: [...archivos, { ruta, nombre: archivo, bytes: bytes.length }], estado: 'subiendo', error: null }).eq('id', env.id)
    if (eU) return responder(500, { ok: false, error: eU.message })
    return responder(200, { ok: true })
  }

  // Cerrar el lote: el borrador con todos los PDF.
  if (!archivos.length) return responder(400, { ok: false, error: 'Ese lote no tiene ningún PDF.' })
  const marcarError = async (msg: string) => {
    await sb.from('albaran_pdf_envio').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', env.id)
    return responder(502, { ok: false, error: msg })
  }
  if (!Deno.env.get('AZURE_LECTURA_CLIENT_ID') || !Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') || !Deno.env.get('AZURE_TENANT_ID'))
    return marcarError('Falta la conexión con Microsoft para el buzón de compras.')
  const { data: emp } = await sb.from('empresa').select('correo_remitente_compras').order('codigo').limit(1).maybeSingle()
  const buzon = String(emp?.correo_remitente_compras ?? '').trim()
  if (!buzon) return marcarError('Falta el correo de compras en Archivo → Empresa.')

  let firma = String((await sb.rpc('fn_firma_correo_html', { p_empleado: 'ROBER' })).data ?? '')
  let logo: string | null = null
  if (firma.includes('cid:logo-ofipapel')) {
    try {
      const r = await fetch(LOGO_URL)
      if (r.ok && (r.headers.get('content-type') ?? '').startsWith('image/')) logo = aBase64(new Uint8Array(await r.arrayBuffer()))
    } catch {
      /* sin logo */
    }
    if (!logo) firma = firma.replace(/<img [^>]*cid:logo-ofipapel[^>]*>/g, '')
  }
  const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${escapar(String(env.texto)).replace(/\n/g, '<br>')}</div>${firma ? `<br>${firma}` : ''}`
  const para = String(env.para ?? '').split(/[;,]\s*/).map((x) => x.trim()).filter(Boolean)

  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}`
  let id = ''
  let t = ''
  try {
    t = await tokenLectura()
    const json = { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }
    const r = await fetch(`${base}/messages`, {
      method: 'POST',
      headers: json,
      body: JSON.stringify({
        subject: env.asunto,
        body: { contentType: 'HTML', content: html },
        ...(para.length ? { toRecipients: para.map((address) => ({ emailAddress: { address } })) } : {}),
        ...(logo ? { attachments: [{ '@odata.type': '#microsoft.graph.fileAttachment', name: 'logo-ofipapel.png', contentType: 'image/png', contentBytes: logo, contentId: 'logo-ofipapel', isInline: true }] } : {}),
      }),
    })
    await comprobar(r, 'Outlook no ha dejado crear el borrador')
    const m = await r.json()
    id = m.id
    for (const a of archivos) {
      const { data: f, error: eF } = await sb.storage.from('albaranes_pdf').download(a.ruta)
      if (eF || !f) throw new Error(`No se ha podido leer «${a.nombre}».`)
      const bytes = new Uint8Array(await f.arrayBuffer())
      if (bytes.length < DIRECTO_MAX) {
        const ra = await fetch(`${base}/messages/${id}/attachments`, {
          method: 'POST',
          headers: json,
          body: JSON.stringify({ '@odata.type': '#microsoft.graph.fileAttachment', name: a.nombre, contentType: 'application/pdf', contentBytes: aBase64(bytes) }),
        })
        await comprobar(ra, `No se ha podido adjuntar «${a.nombre}»`)
        continue
      }
      const rs = await fetch(`${base}/messages/${id}/attachments/createUploadSession`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ AttachmentItem: { attachmentType: 'file', name: a.nombre, size: bytes.length, contentType: 'application/pdf' } }),
      })
      await comprobar(rs, `No se ha podido adjuntar «${a.nombre}»`)
      const url = (await rs.json()).uploadUrl as string
      for (let i = 0; i < bytes.length; i += PARTE) {
        const trozo = bytes.subarray(i, Math.min(i + PARTE, bytes.length))
        const rp = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${i}-${i + trozo.length - 1}/${bytes.length}` }, body: trozo })
        await comprobar(rp, `No se ha podido adjuntar «${a.nombre}»`)
      }
    }
    const rl = await fetch(`${base}/messages/${id}?$select=webLink`, { headers: { Authorization: `Bearer ${t}` } })
    const enlace = rl.ok ? ((await rl.json()).webLink as string | undefined) ?? null : null
    await sb.from('albaran_pdf_envio').update({ estado: 'borrador', borrador_id: id, borrador_enlace: enlace, error: null }).eq('id', env.id)
    return responder(200, { ok: true, para: para.join('; '), enlace, pdfs: archivos.length })
  } catch (e) {
    // Un borrador a medias no se deja en el buzón.
    if (id) await fetch(`${base}/messages/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }).catch(() => {})
    return marcarError(e instanceof Error ? e.message : String(e))
  }
})
