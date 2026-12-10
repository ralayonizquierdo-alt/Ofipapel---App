// web-textos-ia — textos web de cada artículo escritos por la IA (Rober, 10/12/2026).
//
// De cada artículo publicado propone: nombre limpio para la web, título SEO, descripción SEO, descripción corta y
// palabras clave. Lo guarda como PROPUESTA en web_articulo_ia (fn_web_textos_guardar): no sale en la web hasta que se
// aplica, y NUNCA toca GeminisWin (la descripción de GeminisWin se queda como está; la IA solo la lee).
// La despierta fn_web_textos_lanzar con la clave interna del Vault (cabecera x-buscador-clave), como el buscador:
// sin ella, 401 y no gasta IA. Solo usa datos ya públicos en la web (nombre, familia, marca, descripción web).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0'
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk@1.3.0/helpers/zod'
import { z } from 'npm:zod@4'

const LOTE = 10
const TIEMPO = 110_000

const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false, autoRefreshToken: false } })
async function apuntarUso(r: { model?: string; usage?: unknown }) {
  try { await sb.rpc('fn_ia_uso_apuntar', { p_agente: 'textos_web', p_modelo: r.model ?? '?', p_uso: r.usage ?? {} }) } catch { /* sin medición */ }
}

const Salida = z.object({
  articulos: z.array(z.object({
    c: z.string().describe('Código del artículo, tal cual'),
    nombre: z.string().describe('Nombre limpio para la web'),
    seo_titulo: z.string().describe('Título SEO, máximo 60 caracteres'),
    seo_descripcion: z.string().describe('Descripción SEO, entre 120 y 155 caracteres'),
    descripcion_corta: z.string().describe('1 o 2 frases para la ficha'),
    palabras_clave: z.array(z.string()).describe('Hasta 8 búsquedas cortas'),
  })),
})

const SISTEMA = `Escribes los textos de la tienda online de Ofipapel, papelería y material de oficina con 3 tiendas en el sur de Tenerife (Canarias) y envío a todas las islas.
De cada artículo recibes: código, nombre (viene del programa de gestión, en mayúsculas y con abreviaturas), familia, marca y, si la hay, su descripción.
Devuelve para CADA artículo, en español de España:
- nombre: el mismo nombre, legible para un cliente. Mayúscula solo al principio y en marcas/siglas (A4, HP, DIN). Desarrolla abreviaturas obvias (Fº → folio, Polip. → polipropileno, gr → g, u. → unidades). Conserva TODOS los datos: medidas, gramaje, colores, cantidades, modelo, referencia. Quita códigos internos de precio como «(Pvp.100u.)» o «Pv-500-H» pero conserva lo que significan («caja de 100 unidades», «paquete de 500 hojas»). Máximo 90 caracteres.
- seo_titulo: lo que un cliente buscaría + lo esencial (marca, medida). Máximo 60 caracteres. Sin «Ofipapel» ni signos raros.
- seo_descripcion: entre 120 y 155 caracteres. Qué es, para qué sirve y un motivo para comprarlo aquí (envío a Canarias, recogida en tienda en Tenerife). Natural, sin mayúsculas gritadas ni emojis.
- descripcion_corta: 1 o 2 frases útiles para la ficha. Si hay descripción, resúmela; si no, describe solo lo que se deduce del nombre.
- palabras_clave: hasta 8 búsquedas cortas en minúsculas (sinónimos, nombre coloquial, uso). Sin otras marcas.
Reglas: NO inventes características que no salgan en el nombre o la descripción (medidas, compatibilidades, materiales, garantías). Si no sabes algo, no lo pongas. Devuelve todos los artículos, con su código exacto.`

type Fila = { codigo: string; nombre: string; familia: string | null; marca: string | null; fabricante: string | null; descripcion: string | null; ref_proveedor: string | null }
type Texto = z.infer<typeof Salida>['articulos'][number]

async function escribir(ia: Anthropic, modelo: string, lista: Fila[]): Promise<Map<string, Texto>> {
  try {
    const r = await ia.messages.parse({
      model: modelo, max_tokens: 8000, system: SISTEMA,
      messages: [{ role: 'user', content: lista.map((f) =>
        `### ${f.codigo}\nnombre: ${f.nombre}\nfamilia: ${f.familia ?? ''}\nmarca: ${[f.marca, f.fabricante].filter(Boolean).join(' / ')}\n`
        + (f.descripcion ? `descripción: ${f.descripcion.replace(/\s+/g, ' ')}\n` : '')).join('\n') }],
      output_config: { format: zodOutputFormat(Salida) },
    })
    await apuntarUso(r)
    return new Map((r.parsed_output?.articulos ?? []).map((a) => [a.c.trim(), a]))
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    if (!/parse|JSON|max_tokens/i.test(msg) || lista.length <= 1) throw err
    const m = Math.ceil(lista.length / 2)
    const [a, b] = await Promise.all([escribir(ia, modelo, lista.slice(0, m)), escribir(ia, modelo, lista.slice(m))])
    return new Map([...a, ...b])
  }
}

const responder = (estado: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Solo POST.' })
  const { data: claveOk } = await sb.rpc('fn_web_ia_clave_ok', { p_clave: req.headers.get('x-buscador-clave') ?? '' })
  if (claveOk !== true) return responder(401, { ok: false, error: 'No autorizado.' })
  const clave = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').trim().replace(/^["']+|["']+$/g, '')
  if (!clave) return responder(500, { ok: false, error: 'Falta la clave de la IA.' })
  const cuerpo = await req.json().catch(() => ({})) as { limite?: number; encadenar?: boolean }
  const limite = Math.min(Math.max(Number(cuerpo.limite) || 50, 1), 500)
  const ia = new Anthropic({ apiKey: clave })
  const modelo = Deno.env.get('WEB_TEXTOS_MODEL') || 'claude-sonnet-5-5'

  const inicio = Date.now()
  let hechos = 0, quedan = true, error: string | null = null
  while (hechos < limite && Date.now() - inicio < TIEMPO) {
    const { data: filas, error: e } = await sb.rpc('fn_web_textos_pendientes', { p_limite: Math.min(LOTE, limite - hechos) })
    if (e) { error = e.message; break }
    if (!filas?.length) { quedan = false; break }
    const lista = filas as Fila[]
    try {
      const textos = await escribir(ia, modelo, lista)
      const guardar = lista.filter((f) => textos.has(f.codigo)).map((f) => {
        const t = textos.get(f.codigo)!
        return { c: f.codigo, nombre: t.nombre, seo_titulo: t.seo_titulo, seo_descripcion: t.seo_descripcion,
          descripcion_corta: t.descripcion_corta, palabras_clave: t.palabras_clave.slice(0, 8).join(', '), nombre_origen: f.nombre }
      })
      if (!guardar.length) { error = 'La IA no devolvió textos'; break }
      const { error: e2 } = await sb.rpc('fn_web_textos_guardar', { p_filas: guardar, p_modelo: modelo })
      if (e2) { error = e2.message; break }
      hechos += lista.length
    } catch (err) {
      error = err instanceof Error ? err.message.slice(0, 200) : 'error de la IA'
      break
    }
  }
  if (cuerpo.encadenar && quedan && !error) await sb.rpc('fn_web_textos_lanzar', { p_limite: 500, p_encadenar: true })
  return responder(error ? 500 : 200, { ok: !error, hechos, quedan, error })
})
