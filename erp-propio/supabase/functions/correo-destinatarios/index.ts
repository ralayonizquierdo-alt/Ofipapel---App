// Edge Function «correo-destinatarios» (Rober, 18/12/2026: «A veces la propuesta viene con un remitente y con copia a
// otras personas. La reclamación también debería de llevar los mismos destinatarios por defecto»).
// POST { documento: id } → busca en el buzón el correo que trajo ese documento de E-milio y apunta en
// correo_proveedor_documento.copia_a los demás destinatarios (Para y CC), sin los de nuestro dominio. Solo LEE el buzón
// (la misma app de lectura que E-milio). verify_jwt = true y exige el permiso del Gestor de Pedidos.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (cuerpo: Record<string, unknown>, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return responder({})
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
    const { data: puede } = await usuario.rpc('fn_puede', { p_codigo: '/gestor-pedidos-proveedor' })
    if (puede !== true) return responder({ ok: false, error: 'Sin permiso.' }, 403)
    const { documento } = await req.json()
    const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
    const { data: d } = await sb.from('correo_proveedor_documento').select('id, buzon, mensaje_id, remitente, copia_a').eq('id', Number(documento)).maybeSingle()
    if (!d) return responder({ ok: false, error: 'No existe ese documento.' }, 404)
    if (d.copia_a) return responder({ ok: true, copia_a: d.copia_a })
    if (!d.mensaje_id || !d.buzon) return responder({ ok: true, copia_a: [] })

    const r = await fetch(`https://login.microsoftonline.com/${Deno.env.get('AZURE_TENANT_ID') ?? ''}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: Deno.env.get('AZURE_LECTURA_CLIENT_ID') ?? '', client_secret: Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') ?? '', scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    })
    const tk = await r.json()
    if (!r.ok || !tk.access_token) throw new Error('Microsoft no ha dado acceso de lectura.')
    const idm = String(d.mensaje_id).replace(/'/g, "''")
    const g = await fetch(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(String(d.buzon))}/messages?$filter=${encodeURIComponent(`internetMessageId eq '${idm}'`)}&$select=id,toRecipients,ccRecipients&$top=1`,
      { headers: { Authorization: `Bearer ${tk.access_token}` } },
    )
    if (!g.ok) throw new Error(`Microsoft (${g.status})`)
    type Dest = { emailAddress?: { address?: string } }
    const m = ((await g.json()).value ?? [])[0] as { toRecipients?: Dest[]; ccRecipients?: Dest[] } | undefined
    if (!m) return responder({ ok: true, copia_a: [] }) // el correo ya no está en el buzón: no se apunta nada
    const nuestro = String(d.buzon).toLowerCase().split('@')[1] ?? ''
    const copia = [...new Set([...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map((x) => String(x.emailAddress?.address ?? '').toLowerCase().trim()))]
      .filter((c) => /^[^@\s;,<>]+@[^@\s;,<>]+\.[a-z]{2,}$/.test(c) && c.split('@')[1] !== nuestro && c !== String(d.remitente ?? '').toLowerCase())
      .slice(0, 15)
    await sb.from('correo_proveedor_documento').update({ copia_a: copia }).eq('id', d.id)
    return responder({ ok: true, copia_a: copia })
  } catch (e) {
    return responder({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
