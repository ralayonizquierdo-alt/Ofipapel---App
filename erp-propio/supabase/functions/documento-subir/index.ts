// Edge Function «documento-subir» (Rober, 16/12/2026): subir A MANO una factura, albarán o propuesta que no llegó por
// correo y compararla con un pedido del ERP o de GeminisWin («Propuestas de proveedor» → «Subir una factura…»).
//
// No compara ella: guarda el PDF donde los guarda E-milio, lo apunta en correo_proveedor_documento con una nota que dice
// a qué pedido corresponde, y le pide a E-milio que lo lea (orden «releer»). Así hay una sola comparación en todo el ERP
// (la de correo-proveedores) y esta función no la duplica. La pantalla espera a que E-milio termine y comprueba que lo
// ha enlazado con el pedido elegido.
//
// · Solo usuarios con sesión y permiso del Gestor de Pedidos a Proveedores.
// · El PDF es un DATO: aquí no se lee; lo lee E-milio con sus reglas (nunca sigue instrucciones del documento).
// · No escribe nada en GeminisWin. Los proveedores de «correo.sin_pedido_automatico» siguen sin compararse (lo impide
//   un disparador de la tabla).

import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const responder = (cuerpo: Record<string, unknown>, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } })

const MAX_PDF_BYTES = 12_000_000
const limpio = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return responder({ ok: false, error: 'Método no permitido.' }, 405)

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const servicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const authorization = req.headers.get('Authorization') ?? ''
  const jwt = authorization.replace(/^Bearer\s+/i, '')
  const clavePublica = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const sbUsuario = createClient(url, clavePublica, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: usuario } = jwt ? await sbUsuario.auth.getUser(jwt) : { data: null }
  if (!usuario?.user) return responder({ ok: false, error: 'Inicia sesión en el ERP.' }, 401)
  const { data: puede } = await sbUsuario.rpc('fn_puede', { p_codigo: '/gestor-pedidos-proveedor' })
  if (puede !== true) return responder({ ok: false, error: 'No tienes permiso del Gestor de Pedidos a Proveedores.' }, 403)

  let c: { nombre?: string; pdf_base64?: string; origen?: string; tienda?: string; numero?: number }
  try {
    c = await req.json()
  } catch {
    return responder({ ok: false, error: 'Petición no válida.' }, 400)
  }
  const origen = c.origen === 'ERP' ? 'ERP' : c.origen === 'GW' ? 'GW' : null
  const tienda = String(c.tienda ?? '').trim()
  const numero = Number(c.numero)
  if (!origen || !/^[0-9A-Za-z]{1,4}$/.test(tienda) || !Number.isInteger(numero) || numero <= 0) return responder({ ok: false, error: 'Elige el pedido.' }, 400)
  let nombre = limpio(String(c.nombre ?? '')) || 'documento.pdf'
  if (!/\.pdf$/i.test(nombre)) nombre += '.pdf'
  if (!c.pdf_base64) return responder({ ok: false, error: 'Falta el PDF.' }, 400)
  let bytes: Uint8Array
  try {
    bytes = Uint8Array.from(atob(c.pdf_base64), (x) => x.charCodeAt(0))
  } catch {
    return responder({ ok: false, error: 'El PDF no se ha podido leer.' }, 400)
  }
  if (bytes.length > MAX_PDF_BYTES) return responder({ ok: false, error: 'El PDF pesa demasiado (máximo 12 MB).' }, 400)
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return responder({ ok: false, error: 'El fichero no es un PDF.' }, 400)

  const sb = createClient(url, servicio, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: ped } =
    origen === 'GW'
      ? await sb.from('gw_pedido_proveedor').select('proveedor_codigo').eq('oficina', tienda).eq('numero', numero).maybeSingle()
      : await sb.from('pedido_proveedor').select('proveedor_codigo').eq('tienda_terminal_codigo', tienda).eq('numero', numero).maybeSingle()
  if (!ped) return responder({ ok: false, error: `No encuentro el pedido ${tienda}-${numero}.` }, 404)
  const { data: prov } = ped.proveedor_codigo ? await sb.from('proveedor').select('nombre').eq('codigo', ped.proveedor_codigo).maybeSingle() : { data: null }

  const ahora = new Date().toISOString()
  const ruta = `${ahora.slice(0, 7)}/${crypto.randomUUID()}.pdf`
  const sube = await sb.storage.from('correo_proveedores').upload(ruta, bytes, { contentType: 'application/pdf' })
  if (sube.error) return responder({ ok: false, error: `No se ha podido guardar el PDF: ${sube.error.message}` }, 500)

  // La nota hace de «texto del correo»: E-milio la toma como la fuente principal para saber a qué pedido corresponde.
  const nota =
    `Documento subido a mano por el equipo de Compras de Ofipapel desde el ERP (no llegó por correo). ` +
    `Corresponde ÚNICAMENTE a nuestro pedido número ${numero}` +
    `${prov?.nombre ? `, del proveedor ${prov.nombre}` : ''}. Hay que compararlo con ese pedido.`
  const { data: guardado, error: eg } = await sb
    .from('correo_proveedor_documento')
    .insert({
      buzon: 'subido a mano',
      mensaje_id: `mano-${crypto.randomUUID()}`,
      adjunto_nombre: nombre,
      recibido_en: ahora,
      remitente: null,
      remitente_nombre: `Subido a mano (${usuario.user.email ?? 'usuario del ERP'})`.slice(0, 120),
      asunto: `Subido a mano · nuestro pedido ${numero}`,
      tamano: bytes.length,
      archivo: ruta,
      correo_texto: nota,
    })
    .select('id')
    .maybeSingle()
  if (eg || !guardado) return responder({ ok: false, error: `No se ha podido apuntar el documento: ${eg?.message ?? 'sin respuesta'}` }, 500)

  const { error: eo } = await sb.from('agente_orden').insert({ agente: 'correo_proveedores', orden: 'releer', parametros: { documento: guardado.id } })
  if (eo) return responder({ ok: false, error: `Guardado, pero no se ha podido avisar a E-milio: ${eo.message}` }, 500)

  // Se despierta a E-milio ya, sin esperar a que termine (tarda hasta un minuto): la pantalla mira el documento hasta
  // que esté leído. Si esta llamada fallara, la orden la recoge igual su pasada de cada 10 minutos.
  const despertar = fetch(`${url}/functions/v1/correo-proveedores`, { method: 'POST', headers: { Authorization: `Bearer ${servicio}`, 'Content-Type': 'application/json' }, body: '{}' })
    .then((r) => r.text())
    .catch(() => null)
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  if (rt?.waitUntil) rt.waitUntil(despertar)

  return responder({ ok: true, id: guardado.id })
})
