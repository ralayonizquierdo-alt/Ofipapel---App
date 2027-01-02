// Edge Function «b2brouter» (Rober, 2/1/2027): manda a B2Brouter, por su API, las facturas electrónicas (Facturae 3.2.1)
// que genera el ERP en Facturación → Facturas electrónicas. Así no hace falta guardarlas en C:\IMPORTXML\IMPORTXML ni
// entrar en su web. La clave de la API vive solo aquí (secreto B2BROUTER_API_KEY); nunca en el navegador.
//
// Secretos: B2BROUTER_API_KEY (obligatorio), B2BROUTER_ACCOUNT (opcional: si falta, la primera cuenta de GET /accounts),
// B2BROUTER_URL (opcional: https://api.b2brouter.net; para pruebas, https://api-staging.b2brouter.net),
// B2BROUTER_API_VERSION (opcional; por defecto 2026-06-26).
//
// Llamadas (solo empleados con permiso de /facturacion/electronicas):
//   { accion: 'estado' }                                         → { ok, configurada, cuenta }
//   { accion: 'importar', oficina, id_factura, numero, xml, enviar } → { ok, id, estado, errores }
//       enviar=false: queda en B2Brouter como ahora con la carpeta, para enviarla desde su web.
//       enviar=true: B2Brouter la envía sola (send_after_import) si la valida.
//   { accion: 'consultar', oficina, id_factura }                  → { ok, estado, errores }
//   { accion: 'borrar', oficina, id_factura }                     → { ok }  (solo borradores; vuelve a pendiente)

import { createClient } from 'jsr:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const API = (Deno.env.get('B2BROUTER_URL') || 'https://api.b2brouter.net').replace(/\/+$/, '')
const CLAVE = Deno.env.get('B2BROUTER_API_KEY') ?? ''

// Versión de la API pedida siempre de forma explícita (2/1/2027): sin ella B2Brouter usa la de la cuenta, que es antigua y
// solo vale en app.b2brouter.net («api_version_subdomain_mismatch»). Esta función está hecha para la versión de hoy.
const VERSION = Deno.env.get('B2BROUTER_API_VERSION') || '2026-06-26'
const cab = (extra: Record<string, string> = {}) => ({ 'X-B2B-API-Key': CLAVE, 'X-B2B-API-Version': VERSION, Accept: 'application/json', ...extra })

let cuentaCache: string | null = null
async function cuenta(): Promise<string> {
  if (Deno.env.get('B2BROUTER_ACCOUNT')) return Deno.env.get('B2BROUTER_ACCOUNT')!
  if (cuentaCache) return cuentaCache
  const r = await fetch(`${API}/accounts?limit=5`, { headers: cab() })
  const t = await r.text()
  if (!r.ok) throw new Error(`B2Brouter no acepta la clave (${r.status}): ${t.slice(0, 200)}`)
  let d: Record<string, unknown> = {}
  try {
    d = JSON.parse(t)
  } catch {
    throw new Error(`B2Brouter ha contestado algo que no es JSON al pedir las cuentas: ${t.slice(0, 200)}`)
  }
  const lista = (Array.isArray(d) ? d : (d.accounts ?? d.data ?? [])) as { id?: number; identifier?: string }[]
  const c = lista[0]
  if (!c) throw new Error('La clave de B2Brouter no tiene ninguna cuenta.')
  cuentaCache = String(c.id)
  return cuentaCache
}

// Texto legible de un error de B2Brouter, venga como venga ({error:{code,message}}, {errors:[...]}, texto…).
const textoError = (d: unknown, crudo: string): string => {
  const o = d as Record<string, unknown>
  const e = o?.error ?? o?.errors ?? o?.message
  if (!e) return crudo
  if (typeof e === 'string') return e
  if (Array.isArray(e)) return e.map((x) => (typeof x === 'string' ? x : ((x as Record<string, unknown>)?.message ?? (x as Record<string, unknown>)?.error ?? JSON.stringify(x)))).join(' · ')
  const m = e as Record<string, unknown>
  return String(m.message ?? m.code ?? JSON.stringify(e))
}

const errores = (inv: Record<string, unknown>) => {
  const e = [inv.error_message, ...(Array.isArray(inv.errors) ? inv.errors : []), ...(Array.isArray(inv.state_reasons) ? (inv.state_reasons as { text?: string }[]).map((x) => x?.text) : [])]
  return e.filter(Boolean).map(String).join(' · ') || null
}

Deno.serve(async (req) => {
  const responder = (cuerpo: Record<string, unknown>, estado = 200) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return responder({ ok: false, error: 'Método no permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const publica = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
  // Quién puede llamarla: un empleado con permiso de /facturacion/electronicas, o el propio servidor con la clave interna
  // del Vault (cabecera x-interna-clave, como correo-enviar). verify_jwt va apagado: la comprobación es esta.
  const interna = req.headers.get('x-interna-clave') ?? ''
  const internaOk = interna ? (await sb.rpc('fn_clave_interna_ok', { p_clave: interna })).data === true : false
  if (!internaOk) {
    const bearer = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!bearer || bearer === publica) return responder({ ok: false, error: 'No autorizado.' }, 401)
    const usuario = createClient(url, publica, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${bearer}` } } })
    const { data: puede } = await usuario.rpc('fn_puede', { p_codigo: '/facturacion/electronicas' })
    if (puede !== true) return responder({ ok: false, error: 'No tienes permiso de Facturación.' }, 403)
  }

  try {
    const p = await req.json()
    if (p.accion === 'estado') {
      if (!CLAVE) return responder({ ok: true, configurada: false })
      return responder({ ok: true, configurada: true, cuenta: await cuenta() })
    }
    if (!CLAVE) return responder({ ok: false, error: 'Falta la clave de la API de B2Brouter (secreto B2BROUTER_API_KEY en Supabase).' })
    const oficina = String(p.oficina ?? '')
    const idFactura = Number(p.id_factura)
    if (!oficina || !idFactura) return responder({ ok: false, error: 'Falta la factura.' }, 400)

    if (p.accion === 'importar') {
      const xml = String(p.xml ?? '')
      if (!xml.includes('<fe:Facturae')) return responder({ ok: false, error: 'No es un fichero Facturae.' }, 400)
      const enviar = p.enviar === true
      const r = await fetch(`${API}/accounts/${encodeURIComponent(await cuenta())}/invoices/import?send_after_import=${enviar}`, {
        method: 'POST',
        headers: cab({ 'Content-Type': 'application/octet-stream' }),
        body: new TextEncoder().encode(xml),
      })
      const t = await r.text()
      let d: Record<string, unknown> = {}
      try {
        d = JSON.parse(t)
      } catch {
        /* respuesta sin JSON */
      }
      const inv = (d.invoice ?? {}) as Record<string, unknown>
      const error = r.ok ? errores(inv) : `B2Brouter (${r.status}): ${textoError(d, t).slice(0, 400)}`
      await sb.from('factura_electronica_generada').upsert(
        {
          oficina,
          id_factura: idFactura,
          numero: Number(p.numero) || 0,
          b2b_id: inv.id ?? null,
          b2b_estado: r.ok ? String(inv.state ?? '') : 'error',
          b2b_error: error,
          b2b_subida_en: new Date().toISOString(),
        },
        { onConflict: 'oficina,id_factura' },
      )
      if (!r.ok) return responder({ ok: false, error })
      return responder({ ok: true, id: inv.id, estado: inv.state, errores: error })
    }

    // Quitar de B2Brouter una factura subida por error (solo si sigue como borrador, sin enviar). Vuelve a «pendiente».
    if (p.accion === 'borrar') {
      const { data: g } = await sb.from('factura_electronica_generada').select('b2b_id, b2b_estado').eq('oficina', oficina).eq('id_factura', idFactura).maybeSingle()
      if (!g?.b2b_id) return responder({ ok: false, error: 'Esa factura no se ha subido a B2Brouter desde el ERP.' })
      const c = await fetch(`${API}/invoices/${g.b2b_id}`, { headers: cab() })
      const dc = await c.json().catch(() => ({}))
      const estado = String((dc as { invoice?: { state?: string } }).invoice?.state ?? '')
      if (c.ok && !['new', 'draft'].includes(estado)) return responder({ ok: false, error: `Ya no es un borrador en B2Brouter (${estado}): no se quita.` })
      if (c.status !== 404) {
        const r = await fetch(`${API}/invoices/${g.b2b_id}`, { method: 'DELETE', headers: cab() })
        if (!r.ok && r.status !== 404) {
          const t = await r.text()
          let d: unknown = {}
          try {
            d = JSON.parse(t)
          } catch {
            /* sin JSON */
          }
          return responder({ ok: false, error: `B2Brouter (${r.status}): ${textoError(d, t).slice(0, 300)}` })
        }
      }
      await sb.from('factura_electronica_generada').delete().eq('oficina', oficina).eq('id_factura', idFactura)
      return responder({ ok: true })
    }

    if (p.accion === 'consultar') {
      const { data: g } = await sb.from('factura_electronica_generada').select('b2b_id').eq('oficina', oficina).eq('id_factura', idFactura).maybeSingle()
      if (!g?.b2b_id) return responder({ ok: false, error: 'Esa factura no se ha subido a B2Brouter.' })
      const r = await fetch(`${API}/invoices/${g.b2b_id}`, { headers: cab() })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) return responder({ ok: false, error: `B2Brouter (${r.status})` })
      const inv = (d.invoice ?? {}) as Record<string, unknown>
      const error = errores(inv)
      await sb.from('factura_electronica_generada').update({ b2b_estado: String(inv.state ?? ''), b2b_error: error }).eq('oficina', oficina).eq('id_factura', idFactura)
      return responder({ ok: true, estado: inv.state, errores: error })
    }
    return responder({ ok: false, error: 'Acción desconocida.' }, 400)
  } catch (e) {
    console.error('b2brouter:', (e as Error).message)
    return responder({ ok: false, error: (e as Error).message }, 200)
  }
})
