// Edge Function «pedido-proveedor-enviado» (Rober, 19/12/2026: la lista decía «Correo preparado: envíalo» de un pedido
// ya enviado desde Outlook). POST {} → repasa los borradores de pedido que el ERP preparó y aún no constan como
// enviados, mira en el buzón de compras si ya salieron y lo apunta en pedido_proveedor_correo.enviado_en.
// Solo LEE el buzón. verify_jwt = false (comprueba ella misma) y exige el permiso del Gestor de Pedidos o de Pedidos a proveedor.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const responder = (cuerpo: Record<string, unknown>, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-interna-clave' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return responder({})
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || '', { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } })
    const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
    // La puede llamar un usuario con permiso de pedidos, o el propio ERP con la clave interna (como a E-milio).
    const interna = req.headers.get('x-interna-clave') ?? ''
    const { data: esInterna } = interna ? await sb.rpc('fn_clave_interna_ok', { p_clave: interna }) : { data: false }
    if (esInterna !== true) {
      const [a, b] = await Promise.all([usuario.rpc('fn_puede', { p_codigo: '/gestor-pedidos-proveedor' }), usuario.rpc('fn_puede', { p_codigo: '/pedidos-proveedor' })])
      if (a.data !== true && b.data !== true) return responder({ ok: false, error: 'Sin permiso.' }, 403)
    }
    const desde = new Date(Date.now() - 45 * 86400000).toISOString()
    const { data: pend } = await sb.from('pedido_proveedor_correo').select('id, asunto, outlook_id, creado_en').is('enviado_en', null).not('outlook_id', 'is', null).gte('creado_en', desde).order('creado_en', { ascending: false }).limit(25)
    if (!pend?.length) return responder({ ok: true, enviados: 0 })
    const { data: emp } = await sb.from('empresa').select('correo_remitente_compras').limit(1).maybeSingle()
    const buzon = String(emp?.correo_remitente_compras ?? '').trim()
    if (!buzon) return responder({ ok: true, enviados: 0 })

    const r = await fetch(`https://login.microsoftonline.com/${Deno.env.get('AZURE_TENANT_ID') ?? ''}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: Deno.env.get('AZURE_LECTURA_CLIENT_ID') ?? '', client_secret: Deno.env.get('AZURE_LECTURA_CLIENT_SECRET') ?? '', scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    })
    const tk = await r.json()
    if (!r.ok || !tk.access_token) throw new Error('Microsoft no ha dado acceso de lectura.')
    const cab = { Authorization: `Bearer ${tk.access_token}` }
    const base = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(buzon)}`

    let enviados = 0
    for (const p of pend) {
      let cuando: string | null = null
      // 1) El mismo mensaje, si sigue con su identificador: ¿ha dejado de ser borrador?
      const m = await fetch(`${base}/messages/${encodeURIComponent(String(p.outlook_id))}?$select=isDraft,sentDateTime`, { headers: cab })
      if (m.ok) {
        const j = await m.json()
        if (j.isDraft === false) cuando = j.sentDateTime ?? new Date().toISOString()
        else continue // sigue en Borradores
      } else if (m.status === 404) {
        // 2) Al enviarse cambia de carpeta y de identificador: se busca en Enviados por el asunto, después del borrador.
        const asunto = String(p.asunto ?? '').replace(/'/g, "''")
        if (!asunto) continue
        const s = await fetch(`${base}/mailFolders/sentitems/messages?$filter=${encodeURIComponent(`sentDateTime ge ${new Date(p.creado_en).toISOString()} and subject eq '${asunto}'`)}&$select=sentDateTime&$top=1`, { headers: cab })
        if (s.ok) cuando = ((await s.json()).value ?? [])[0]?.sentDateTime ?? null
      }
      if (cuando) {
        await sb.from('pedido_proveedor_correo').update({ enviado_en: cuando }).eq('id', p.id)
        enviados++
      }
    }
    return responder({ ok: true, enviados })
  } catch (e) {
    return responder({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
