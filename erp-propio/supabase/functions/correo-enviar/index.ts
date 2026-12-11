// Edge Function «correo-enviar» (Luis, 01/11/2026): envía los correos que esperan en la cola
// correo_pendiente (avisos de recibos devueltos, recordatorios…) con el correo de la empresa.
//
// · Desde el 03/11/2026 (Rober) sale por Microsoft 365 (graph.ts) desde el buzón de Archivo → Datos de Empresa →
//   «Correo remitente» (de momento ofipapelsl@ofipapelsl.com), si están los secretos AZURE_*. Si no, por SMTP:
// · Datos del servidor: Archivo → Datos de Empresa (smtp_servidor, smtp_usuario, smtp_puerto, smtp_ssl).
//   Usad el puerto 465 con SSL: las funciones de Supabase no permiten salir por el 25 ni el 587.
// · La contraseña es el secreto SMTP_PASSWORD de las funciones (Project Settings → Edge Functions →
//   Secrets). No está en la base de datos ni en el programa.
// · La llama pg_cron cada 10 minutos (migración 20261101_avisos_correo_y_cuentas_remesa). Se despliega
//   con verify_jwt = false: lo único que hace es enviar lo que ya está en la cola, una sola vez, así que
//   llamarla de más no hace daño. Como mucho 20 correos por llamada y 5 intentos por correo.
// · Adjuntos (12/11/2026, Gestor de Roturas): correo_pendiente.adjuntos = [{ bucket, ruta, nombre }]. Se leen del
//   almacenamiento PRIVADO con la clave de servicio. Como mucho 18 MB en total por correo (desde el 10/12/2026;
//   antes 3 MB). Más de 3 MB sale por borrador + subida por partes (graph.ts); si se pasa de 18, queda con error y no sale a medias.
// · Remitente propio (22/11/2026, presupuestos de los comerciales): correo_pendiente.remitente = buzón de quien lo envía.
//   Sale SOLO de ese buzón (queda en sus Enviados). Si Microsoft no lo deja, el correo queda con error: nunca sale de otro
//   buzón (Rober: sin correo propio configurado no se envía).
// · Firma (22/11/2026): si el HTML trae «cid:logo-ofipapel» (fn_firma_correo_html), se adjunta el logo incrustado. El logo
//   se descarga de la web del ERP (public/marca/logo-firma.png; otra dirección con el secreto LOGO_FIRMA_URL). Si no se
//   puede descargar, el correo sale sin logo (se quita la imagen) en vez de con un hueco roto.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'
import { enviarGraph, graphConfigurado } from './graph.ts'

interface AdjuntoCola {
  bucket: string
  ruta: string
  nombre?: string
}
// 18 MB: lo que admiten sin problema casi todos los buzones de los clientes (Microsoft llega a 150 MB).
const MAX_ADJUNTOS = 18 * 1024 * 1024
const LOGO_URL = Deno.env.get('LOGO_FIRMA_URL') ?? 'https://ofipapel-erp-propio-preview.netlify.app/marca/logo-firma.png'
let logoCache: string | null | undefined

async function logoFirma(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache
  try {
    const r = await fetch(LOGO_URL)
    const tipo = r.headers.get('content-type') ?? ''
    logoCache = r.ok && tipo.startsWith('image/') ? aBase64(new Uint8Array(await r.arrayBuffer())) : null
  } catch {
    logoCache = null
  }
  return logoCache
}

/** Con firma: el logo incrustado, o el HTML sin la imagen si no se ha podido descargar. */
async function prepararFirma(html: string): Promise<{ html: string; logo: string | null }> {
  if (!html.includes('cid:logo-ofipapel')) return { html, logo: null }
  const logo = await logoFirma()
  return logo ? { html, logo } : { html: html.replace(/<img [^>]*cid:logo-ofipapel[^>]*>/g, ''), logo: null }
}

function aBase64(bytes: Uint8Array) {
  let binario = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binario)
}

// Las pantallas del ERP la despiertan desde el navegador (supabase.functions.invoke): necesita CORS.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

// Quién puede despertarla (Rober, 6/12/2026: «hay que bloquear eso»; migración 20261219k): la tarea programada
// (cabecera x-interna-clave, clave del Vault), otras funciones (clave de servicio) o un empleado con sesión (Ventas y
// Roturas la despiertan al enviar). Cualquier otro: 401, sin tocar la cola.
// deno-lint-ignore no-explicit-any
async function llamadaPermitida(req: Request, sb: any): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const servicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (servicio && bearer === servicio) return true
  const interna = req.headers.get('x-interna-clave') ?? ''
  if (interna) {
    const { data } = await sb.rpc('fn_clave_interna_ok', { p_clave: interna })
    if (data === true) return true
  }
  const publica = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  if (!bearer || bearer === publica) return false
  const { data } = await createClient(url, publica, { auth: { persistSession: false } }).auth.getUser(bearer)
  return !!data?.user
}

Deno.serve(async (req) => {
  const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const responder = (cuerpo: Record<string, unknown>, estado = 200) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (!(await llamadaPermitida(req, sb))) return responder({ ok: false, error: 'No autorizado.' }, 401)

  /** Lee los adjuntos de un correo del almacenamiento privado. Lanza un error legible si falta alguno o pesan demasiado. */
  const cargarAdjuntos = async (lista: unknown): Promise<{ nombre: string; base64: string; tipo: string; bytes: Uint8Array }[]> => {
    if (!Array.isArray(lista) || !lista.length) return []
    const salida: { nombre: string; base64: string; tipo: string; bytes: Uint8Array }[] = []
    let total = 0
    for (const a of lista as AdjuntoCola[]) {
      if (!a?.bucket || !a?.ruta) throw new Error('Adjunto mal definido en la cola de correo.')
      const { data, error: errDesc } = await sb.storage.from(a.bucket).download(a.ruta)
      if (errDesc || !data) throw new Error(`No se ha podido leer el adjunto «${a.nombre ?? a.ruta}».`)
      const bytes = new Uint8Array(await data.arrayBuffer())
      total += bytes.length
      if (total > MAX_ADJUNTOS) throw new Error('Los adjuntos pesan más de 18 MB: quita alguno y vuelve a enviarlo.')
      salida.push({ nombre: a.nombre ?? a.ruta.split('/').pop() ?? 'adjunto', base64: aBase64(bytes), tipo: data.type || 'application/octet-stream', bytes })
    }
    return salida
  }

  const { data: cola, error } = await sb
    .from('correo_pendiente')
    .select('id, para, asunto, cuerpo_html, intentos, buzon, adjuntos, remitente')
    .is('enviado_en', null)
    .lt('intentos', 5)
    .order('id')
    .limit(20)
  if (error) return responder({ error: error.message }, 500)
  if (!cola?.length) return responder({ enviados: 0 })

  const fallo = async (motivo: string) => {
    for (const c of cola) await sb.from('correo_pendiente').update({ intentos: c.intentos + 1, error: motivo }).eq('id', c.id)
    return responder({ enviados: 0, error: motivo })
  }

  const { data: emp } = await sb
    .from('empresa')
    .select('nombre, email, smtp_servidor, smtp_usuario, smtp_puerto, smtp_ssl, correo_remitente, correo_responder_a, correo_remitente_compras, correo_remitente_administracion')
    .order('codigo')
    .limit(1)
    .maybeSingle()

  // Microsoft 365
  if (graphConfigurado()) {
    // Pedidos y reclamaciones a proveedores: salen de Compras y las respuestas vuelven a Compras.
    const general = (emp?.correo_remitente ?? '').trim()
    const compras = (emp?.correo_remitente_compras ?? '').trim()
    // Cobros a clientes (recibos devueltos, recordatorios, reclamaciones de deuda): desde Administración.
    const administracion = (emp?.correo_remitente_administracion ?? '').trim()
    let enviados = 0
    for (const c of cola) {
      try {
        const esCompras = c.buzon === 'compras'
        const esAdmin = c.buzon === 'administracion'
        const desde = esCompras ? compras : esAdmin ? administracion : general
        if (!desde) throw new Error(`Falta el buzón ${esCompras ? 'de Compras' : esAdmin ? 'de Administración' : 'del ERP'} en Archivo → Datos de Empresa.`)
        const adjuntos = await cargarAdjuntos(c.adjuntos)
        const firma = await prepararFirma(String(c.cuerpo_html))
        const base = {
          para: String(c.para).split(/[;,]/).map((x) => x.trim()).filter(Boolean),
          asunto: c.asunto,
          html: firma.html,
          adjuntos: [
            ...adjuntos.map((a) => ({ nombre: a.nombre, base64: a.base64, tipo: a.tipo })),
            ...(firma.logo ? [{ nombre: 'logo-ofipapel.png', base64: firma.logo, tipo: 'image/png', cid: 'logo-ofipapel' }] : []),
          ],
        }
        // Remitente propio (22/11/2026: presupuestos de los comerciales): sale solo del buzón de quien lo envía.
        const propio = String(c.remitente ?? '').trim()
        if (propio) {
          await enviarGraph({ ...base, desde: propio, responderA: propio })
        } else {
          await enviarGraph({ ...base, desde, responderA: esCompras || esAdmin ? desde : emp?.correo_responder_a || null })
        }
        await sb.from('correo_pendiente').update({ enviado_en: new Date().toISOString(), intentos: c.intentos + 1, error: null }).eq('id', c.id)
        enviados++
      } catch (e) {
        await sb.from('correo_pendiente').update({ intentos: c.intentos + 1, error: String((e as Error).message ?? e).slice(0, 500) }).eq('id', c.id)
      }
    }
    return responder({ enviados, pendientes: cola.length - enviados, via: 'microsoft' })
  }

  const clave = Deno.env.get('SMTP_PASSWORD') ?? ''
  if (!emp?.smtp_servidor || !emp?.smtp_usuario) return fallo('Falta el servidor o el usuario de correo en Archivo → Datos de Empresa.')
  if (!clave) return fallo('Falta la contraseña del correo (secreto SMTP_PASSWORD de las funciones de Supabase).')
  const puerto = Number(emp.smtp_puerto) || 465
  if (puerto === 25 || puerto === 587) return fallo(`El puerto ${puerto} no está permitido desde el servidor: usad el 465 con SSL.`)

  const transporte = nodemailer.createTransport({
    host: emp.smtp_servidor,
    port: puerto,
    secure: emp.smtp_ssl ?? puerto === 465,
    auth: { user: emp.smtp_usuario, pass: clave },
  })
  const remitente = `"${(emp.nombre ?? 'Ofipapel').replace(/"/g, '')} · Avatar" <${emp.email || emp.smtp_usuario}>`

  let enviados = 0
  for (const c of cola) {
    try {
      // Por SMTP solo hay una cuenta: un correo con remitente propio no sale por aquí.
      if (c.remitente) throw new Error(`No se puede enviar desde ${c.remitente}: el correo de la empresa no está conectado a Microsoft 365.`)
      const adjuntos = await cargarAdjuntos(c.adjuntos)
      const firma = await prepararFirma(String(c.cuerpo_html))
      await transporte.sendMail({
        from: remitente,
        to: c.para,
        subject: c.asunto,
        html: firma.html,
        attachments: [
          ...adjuntos.map((a) => ({ filename: a.nombre, content: a.base64, encoding: 'base64', contentType: a.tipo })),
          ...(firma.logo ? [{ filename: 'logo-ofipapel.png', content: firma.logo, encoding: 'base64', contentType: 'image/png', cid: 'logo-ofipapel' }] : []),
        ],
      })
      await sb.from('correo_pendiente').update({ enviado_en: new Date().toISOString(), intentos: c.intentos + 1, error: null }).eq('id', c.id)
      enviados++
    } catch (e) {
      await sb
        .from('correo_pendiente')
        .update({ intentos: c.intentos + 1, error: String((e as Error).message ?? e).slice(0, 500) })
        .eq('id', c.id)
    }
  }
  return responder({ enviados, pendientes: cola.length - enviados })
})
