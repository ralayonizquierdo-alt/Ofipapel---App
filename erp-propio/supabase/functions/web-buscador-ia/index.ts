// web-buscador-ia — el buscador de la web «con sentido», sin reglas a mano (Rober, 6/12/2026).
//
// Lee con la IA los artículos publicados que aún no ha leído (o que han cambiado de nombre) y apunta de cada uno:
//   · tipo:  qué ES, en genérico («grapas», «destructoras de papel», «papel de fotocopia»).
//   · busca: cómo lo buscaría un cliente (sinónimos, nombre coloquial, para qué sirve).
// Lo guarda con fn_web_ia_guardar y el buscador (web_publica_catalogo) lo usa al puntuar.
// Va por tandas de 40; si al acabar el tiempo queda trabajo, se vuelve a despertar (fn_web_ia_lanzar). Cada noche
// fn_web_vocabulario_rehacer la despierta para los artículos nuevos.
// Solo trabaja con la clave de servicio y solo con datos ya públicos (nombre, familia y marca de la web).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import Anthropic from 'npm:@anthropic-ai/sdk@1.3.0'
import { zodOutputFormat } from 'npm:@anthropic-ai/sdk@1.3.0/helpers/zod'
import { z } from 'npm:zod@4'

const LOTE = 40
const TIEMPO = 100_000 // ms por llamada; el resto, en la siguiente

const Salida = z.object({
  articulos: z.array(z.object({
    c: z.string().describe('El código del artículo, tal cual'),
    tipo: z.string().describe('Qué es el artículo, en genérico y en plural: 1 a 4 palabras'),
    busca: z.array(z.string()).describe('Hasta 10 palabras o expresiones cortas con las que un cliente lo buscaría'),
  })),
})

const SISTEMA = `Ayudas al buscador de la tienda online de una papelería de Canarias (material de oficina, escolar, informática, consumibles, mobiliario).
De cada artículo recibes código, nombre, familia y marca. Devuelve para CADA uno:
- tipo: qué ES el artículo, en genérico, en minúsculas y en plural, de 1 a 4 palabras. Lo que el artículo es, no lo que acepta, contiene o con lo que es compatible.
  Ejemplos: «GRAPAS Q-Office 22/6» → «grapas»; «DESTRUCTORA PAPEL Fellowes LX45 +Grapas/Clips» → «destructoras de papel»; «SACAGRAPAS OFICINA» → «quitagrapas»;
  «GRAPADORA Rapid S27» → «grapadoras»; «PAPEL Fotocopia A-4 80gr» → «papel de fotocopia»; «TONER LASER HP (05-A)» → «tóner»; «DOSSIER CUBIERTA 2-Grapas» → «dossieres».
- busca: hasta 10 palabras o expresiones cortas (minúsculas) con las que un cliente de España lo buscaría y que NO estén ya en el nombre:
  sinónimos y nombres coloquiales («folios», «papel a4», «trituradora»), el verbo de para qué sirve («grapar», «plastificar»), y la categoría amplia («material de oficina» no: demasiado genérico).
Reglas: no inventes características (medidas, colores, compatibilidades) que no salgan en el nombre; no pongas otras marcas; si no sabes qué es, pon el tipo más prudente y busca vacío.
Devuelve todos los artículos recibidos, con su código exacto.`

function responder(estado: number, cuerpo: unknown) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return responder(405, { ok: false, error: 'Solo POST.' })
  const sb = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } })
  const clave = (Deno.env.get('ANTHROPIC_API_KEY') ?? '').trim().replace(/^["']+|["']+$/g, '')
  if (!clave) return responder(500, { ok: false, error: 'Falta la clave de la IA.' })
  const ia = new Anthropic({ apiKey: clave })
  const modelo = Deno.env.get('WEB_BUSCADOR_MODEL') || 'claude-haiku-5-5'

  const inicio = Date.now()
  let leidos = 0, quedan = true, error: string | null = null
  while (Date.now() - inicio < TIEMPO) {
    const { data: filas, error: e } = await sb.rpc('fn_web_ia_pendientes', { p_limite: LOTE })
    if (e) { error = e.message; break }
    if (!filas?.length) { quedan = false; break }
    const lista = (filas as { codigo: string; nombre: string; familia: string | null; marca: string | null }[])
    try {
      const r = await ia.messages.parse({
        model: modelo, max_tokens: 8000, system: SISTEMA,
        messages: [{ role: 'user', content: 'Artículos (código | nombre | familia | marca):\n'
          + lista.map((f) => `${f.codigo} | ${f.nombre} | ${f.familia ?? ''} | ${f.marca ?? ''}`).join('\n') }],
        output_config: { format: zodOutputFormat(Salida) },
      })
      const porCodigo = new Map((r.parsed_output?.articulos ?? []).map((a) => [a.c.trim(), a]))
      // Los que la IA se salte se guardan vacíos: así no se repiten en bucle (se rehacen si cambian de nombre).
      const guardar = lista.map((f) => {
        const a = porCodigo.get(f.codigo)
        return { c: f.codigo, nombre: f.nombre, tipo: a?.tipo ?? '', busca: (a?.busca ?? []).slice(0, 10).join(', ') }
      })
      const { error: e2 } = await sb.rpc('fn_web_ia_guardar', { p_filas: guardar })
      if (e2) { error = e2.message; break }
      leidos += lista.length
    } catch (err) {
      error = err instanceof Error ? err.message.slice(0, 200) : 'error de la IA'
      break // sin bucle: lo reintenta la siguiente noche (o una llamada a mano)
    }
  }
  if (quedan && !error) await sb.rpc('fn_web_ia_lanzar')
  return responder(error ? 500 : 200, { ok: !error, leidos, quedan, error })
})
