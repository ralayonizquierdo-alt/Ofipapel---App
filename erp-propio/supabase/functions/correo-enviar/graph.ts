// Envío de correo por Microsoft 365 (Microsoft Graph), la misma conexión que usa la app de Devoluciones (RAX-OS).
// App de Azure/Entra con permiso de aplicación «Mail.Send» y flujo client credentials: envía en nombre del buzón que
// se le diga (Archivo → Datos de Empresa → «Correo remitente»). Las claves son secretos de las funciones de Supabase:
// AZURE_TENANT_ID, AZURE_CLIENT_ID y AZURE_CLIENT_SECRET (nunca en la base de datos ni en el programa).
// Copia en cada función que lo usa (correo-enviar/graph.ts, nexa/graph.ts): el despliegue no comparte carpetas.

let cache: { token: string; hasta: number } | null = null

export const graphConfigurado = () =>
  !!(Deno.env.get('AZURE_TENANT_ID') && Deno.env.get('AZURE_CLIENT_ID') && Deno.env.get('AZURE_CLIENT_SECRET'))

async function token(): Promise<string> {
  if (cache && cache.hasta > Date.now() + 30_000) return cache.token
  const tenant = Deno.env.get('AZURE_TENANT_ID') ?? ''
  const r = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('AZURE_CLIENT_ID') ?? '',
      client_secret: Deno.env.get('AZURE_CLIENT_SECRET') ?? '',
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  })
  const d = await r.json()
  if (!r.ok || !d.access_token) throw new Error(`Microsoft no ha dado acceso: ${d.error_description ?? d.error ?? r.status}`)
  cache = { token: d.access_token, hasta: Date.now() + Number(d.expires_in ?? 3600) * 1000 }
  return cache.token
}

export interface CorreoGraph {
  desde: string
  para: string[]
  cc?: string[]
  responderA?: string | null
  asunto: string
  html: string
  adjuntos?: { nombre: string; base64: string; tipo?: string; cid?: string }[]
}

// Un envío directo (sendMail) admite como mucho ~3 MB de adjuntos. Por encima (Rober, 10/12/2026: los 11 albaranes de
// Revyrod en un solo correo, 5,8 MB) se hace como Outlook: borrador, adjuntos uno a uno (los de más de 3 MB por partes,
// con una sesión de subida) y enviar. Necesita el permiso Mail.ReadWrite, el mismo que ya usa pedido-proveedor-borrador.
const DIRECTO_MAX = 3 * 1024 * 1024
const PARTE = 320 * 1024 * 10 // múltiplo de 320 KiB, como pide Microsoft

const deBase64 = (b64: string) => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))

async function errorGraph(r: Response, desde: string): Promise<never> {
  const txt = await r.text()
  if (r.status === 403 || /ErrorAccessDenied|MailboxNotEnabled/i.test(txt))
    throw new Error(`Microsoft no deja enviar desde ${desde}: la app solo puede usar los buzones que tenga permitidos (habla con quien gestiona Microsoft 365).`)
  throw new Error(`Microsoft ha rechazado el correo (${r.status}): ${txt.slice(0, 300)}`)
}

async function enviarGrande(c: CorreoGraph, t: string): Promise<void> {
  const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.desde)}`
  const json = { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }
  const dir = (a: string) => ({ emailAddress: { address: a } })
  const r = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({
      subject: c.asunto,
      body: { contentType: 'HTML', content: c.html },
      toRecipients: c.para.map(dir),
      ...(c.cc?.length ? { ccRecipients: c.cc.map(dir) } : {}),
      ...(c.responderA ? { replyTo: [dir(c.responderA)] } : {}),
    }),
  })
  if (!r.ok) await errorGraph(r, c.desde)
  const id = (await r.json()).id as string
  try {
    for (const a of c.adjuntos ?? []) {
      const bytes = deBase64(a.base64)
      if (bytes.length < DIRECTO_MAX) {
        const ra = await fetch(`${base}/messages/${id}/attachments`, {
          method: 'POST',
          headers: json,
          body: JSON.stringify({
            '@odata.type': '#microsoft.graph.fileAttachment',
            name: a.nombre,
            contentType: a.tipo ?? 'application/pdf',
            contentBytes: a.base64,
            ...(a.cid ? { isInline: true, contentId: a.cid } : {}),
          }),
        })
        if (!ra.ok) await errorGraph(ra, c.desde)
        continue
      }
      const rs = await fetch(`${base}/messages/${id}/attachments/createUploadSession`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ AttachmentItem: { attachmentType: 'file', name: a.nombre, size: bytes.length, contentType: a.tipo ?? 'application/pdf' } }),
      })
      if (!rs.ok) await errorGraph(rs, c.desde)
      const url = (await rs.json()).uploadUrl as string
      for (let i = 0; i < bytes.length; i += PARTE) {
        const trozo = bytes.subarray(i, Math.min(i + PARTE, bytes.length))
        // La dirección de subida ya lleva el permiso: sin cabecera Authorization.
        const rp = await fetch(url, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream', 'Content-Range': `bytes ${i}-${i + trozo.length - 1}/${bytes.length}` },
          body: trozo,
        })
        if (!rp.ok) await errorGraph(rp, c.desde)
      }
    }
    const re = await fetch(`${base}/messages/${id}/send`, { method: 'POST', headers: { Authorization: `Bearer ${t}`, 'Content-Length': '0' } })
    if (!re.ok) await errorGraph(re, c.desde)
  } catch (e) {
    // No dejar el borrador a medias en el buzón.
    await fetch(`${base}/messages/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }).catch(() => {})
    throw e
  }
}

export async function enviarGraph(c: CorreoGraph): Promise<void> {
  const t = await token()
  const peso = (c.adjuntos ?? []).reduce((s, a) => s + Math.floor((a.base64.length * 3) / 4), 0)
  if (peso > DIRECTO_MAX) return enviarGrande(c, t)
  const dir = (a: string) => ({ emailAddress: { address: a } })
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.desde)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: c.asunto,
        body: { contentType: 'HTML', content: c.html },
        toRecipients: c.para.map(dir),
        ...(c.cc?.length ? { ccRecipients: c.cc.map(dir) } : {}),
        ...(c.responderA ? { replyTo: [dir(c.responderA)] } : {}),
        ...(c.adjuntos?.length
          ? {
              attachments: c.adjuntos.map((a) => ({
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: a.nombre,
                contentType: a.tipo ?? 'application/pdf',
                contentBytes: a.base64,
                ...(a.cid ? { isInline: true, contentId: a.cid } : {}),
              })),
            }
          : {}),
      },
      saveToSentItems: true,
    }),
  })
  if (!r.ok) {
    const txt = await r.text()
    if (r.status === 403 || /ErrorAccessDenied|MailboxNotEnabled/i.test(txt))
      throw new Error(`Microsoft no deja enviar desde ${c.desde}: la app solo puede usar los buzones que tenga permitidos (habla con quien gestiona Microsoft 365).`)
    throw new Error(`Microsoft ha rechazado el correo (${r.status}): ${txt.slice(0, 300)}`)
  }
}
