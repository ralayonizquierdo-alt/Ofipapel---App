// Pedido a proveedor → borrador de correo en compras@ (Rober, 08/12/2026).
//
// «Solamente se envía referencia, descripción y cantidad. Hasta que cambie los correos de los proveedores, me lo tienes
// que dejar como borrador, pero sin el correo del proveedor apuntado.»
//
// · La ficha del pedido hace el PDF en el navegador (pedidoProveedorPdf.ts: referencia, descripción y cantidad, sin
//   precios), lo sube a Storage (correo_proveedores/pedidos/…) y llama aquí.
// · Esta función deja el correo en la carpeta Borradores del buzón de compras (empresa.correo_remitente_compras), con
//   el PDF adjunto y la firma de quien lo prepara. No envía nada: la persona lo abre en Outlook, lo revisa y lo envía.
// · Destinatario: solo si el proveedor ya está repasado en Gestor 2.0 → «Correos de proveedores» con un correo para
//   pedidos (fn_proveedor_correo_para). Si no, el borrador sale SIN destinatario y lo pone la persona.
// · Usa la app de Microsoft de lectura (AZURE_LECTURA_*), que tiene Mail.ReadWrite limitado en Exchange a ese buzón:
//   crear un borrador es escribir en el buzón, no enviar.
// · Exige sesión del ERP y permiso de pedidos a proveedor (o del Gestor 2.0). El pedido se comprueba con la sesión de
//   la persona (RLS); el PDF se descarga con la clave de servicio y solo de la carpeta «pedidos/».
// · Apunta cada borrador en pedido_proveedor_correo (con auditoría).

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const MAX_PDF = 3 * 1024 * 1024 // Graph admite adjuntos de hasta 3 MB en una sola llamada
const LOGO_URL = Deno.env.get('LOGO_FIRMA_URL') ?? 'https://ofipapel-erp-propio-preview.netlify.app/marca/logo-firma.png'

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const fallo = (error: string, status = 200) => json({ ok: false, error }, status)

function aBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function logoFirma(): Promise<string | null> {
  try {
    const r = await fetch(LOGO_URL)
    const tipo = r.headers.get('content-type') ?? ''
    return r.ok && tipo.startsWith('image/') ? aBase64(new Uint8Array(await r.arrayBuffer())) : null
  } catch {
    return null
  }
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return fallo('Método no permitido.', 405)

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const authorization = req.headers.get('Authorization') ?? ''
  const clavePublica = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const sb = createClient(url, clavePublica, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const jwt = authorization.replace(/^Bearer\s+/i, '')
  const { data: usuario } = jwt ? await sb.auth.getUser(jwt) : { data: null }
  if (!usuario?.user) return fallo('Inicia sesión en el ERP.', 401)
  const [{ data: p1 }, { data: p2 }] = await Promise.all([
    sb.rpc('fn_puede', { p_codigo: '/pedidos-proveedor' }),
    sb.rpc('fn_puede', { p_codigo: '/gestor-pedidos-proveedor' }),
  ])
  if (p1 !== true && p2 !== true) return fallo('No tienes permiso de pedidos a proveedores.', 403)

  let c: { tienda?: string; numero?: number; archivo?: string; asunto?: string; cuerpo?: string; nombre_pdf?: string; lineas?: number }
  try {
    c = await req.json()
  } catch {
    return fallo('Petición no válida.', 400)
  }
  const tienda = String(c.tienda ?? '').trim()
  const numero = Number(c.numero)
  const archivo = String(c.archivo ?? '').trim()
  const asunto = String(c.asunto ?? '').trim().slice(0, 250)
  const texto = String(c.cuerpo ?? '').trim().slice(0, 4000)
  const nombrePdf = (String(c.nombre_pdf ?? '').trim() || `Pedido ${numero}.pdf`).replace(/[\\/:*?"<>|]/g, '-').slice(0, 120)
  if (!tienda || !Number.isFinite(numero)) return fallo('Falta el pedido.', 400)
  if (!archivo.startsWith('pedidos/') || archivo.includes('..')) return fallo('El PDF no está donde debe.', 400)
  if (!asunto) return fallo('Falta el asunto.', 400)

  // El pedido, con la sesión de la persona: si no lo puede ver, no hay borrador.
  const { data: ped } = await sb.from('pedido_proveedor').select('numero, proveedor_codigo').eq('tienda_terminal_codigo', tienda).eq('numero', numero).maybeSingle()
  if (!ped) return fallo('No encuentro ese pedido.', 404)

  if (!Deno.env.get('AZURE_LECTURA_CLIENT_ID') || !Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') || !Deno.env.get('AZURE_TENANT_ID')) {
    return fallo('Falta la conexión con Microsoft para el buzón de compras.')
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: emp } = await admin.from('empresa').select('correo_remitente_compras').order('codigo').limit(1).maybeSingle()
  const buzon = String(emp?.correo_remitente_compras ?? '').trim()
  if (!buzon) return fallo('Falta el correo de compras en Archivo → Empresa.')

  const { data: f, error: errF } = await admin.storage.from('correo_proveedores').download(archivo)
  if (errF || !f) return fallo('No encuentro el PDF del pedido. Vuelve a intentarlo.')
  const pdf = new Uint8Array(await f.arrayBuffer())
  if (pdf.length > MAX_PDF) return fallo('El PDF pesa demasiado para el correo (más de 3 MB).')

  // Firma de quien lo prepara (la misma que en el resto de correos del ERP).
  let firma = ''
  try {
    const { data: yo } = await sb.rpc('fn_empleado_actual')
    if (yo) firma = String((await sb.rpc('fn_firma_correo_html', { p_empleado: yo })).data ?? '')
  } catch {
    /* sin firma */
  }
  let logo: string | null = null
  if (firma.includes('cid:logo-ofipapel')) {
    logo = await logoFirma()
    if (!logo) firma = firma.replace(/<img [^>]*cid:logo-ofipapel[^>]*>/g, '')
  }
  const { data: paraTxt } = await sb.rpc('fn_proveedor_correo_para', { p_proveedor: ped.proveedor_codigo, p_uso: 'pedidos' })
  const para = String(paraTxt ?? '').split(/;\s*/).map((x) => x.trim()).filter(Boolean)
  const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${escapar(texto).replace(/\n/g, '<br>')}</div>${firma ? `<br>${firma}` : ''}`

  const adjuntos: Record<string, unknown>[] = [
    { '@odata.type': '#microsoft.graph.fileAttachment', name: nombrePdf, contentType: 'application/pdf', contentBytes: aBase64(pdf) },
  ]
  if (logo) adjuntos.push({ '@odata.type': '#microsoft.graph.fileAttachment', name: 'logo-ofipapel.png', contentType: 'image/png', contentBytes: logo, contentId: 'logo-ofipapel', isInline: true })

  let mensaje: { id?: string; webLink?: string }
  try {
    const token = await tokenLectura()
    const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      // Sin toRecipients si el proveedor no está repasado: el correo lo pone la persona en Outlook.
      body: JSON.stringify({
        subject: asunto,
        body: { contentType: 'HTML', content: html },
        attachments: adjuntos,
        ...(para.length ? { toRecipients: para.map((address) => ({ emailAddress: { address } })) } : {}),
      }),
    })
    mensaje = await r.json()
    if (!r.ok || !mensaje.id) throw new Error((mensaje as { error?: { message?: string } }).error?.message ?? `error ${r.status}`)
  } catch (e) {
    return fallo(`Outlook no ha dejado crear el borrador: ${e instanceof Error ? e.message : e}`)
  }

  const lineas = Number.isFinite(Number(c.lineas)) ? Math.max(0, Math.trunc(Number(c.lineas))) : 0
  await admin.from('pedido_proveedor_correo').insert({
    tienda_terminal_codigo: tienda, numero, tipo: 'borrador', archivo, asunto, lineas,
    outlook_id: mensaje.id, outlook_enlace: mensaje.webLink ?? null, creado_por: usuario.user.id,
  })

  return json({ ok: true, buzon, enlace: mensaje.webLink ?? null, para })
})
