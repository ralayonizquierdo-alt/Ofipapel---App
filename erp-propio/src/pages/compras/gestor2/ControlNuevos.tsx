// Gestor de Pedidos 2.0 → «Control de artículos nuevos» (Rober, 10/12/2026; migración 20261210i_control_nuevos_desde_altas.sql).
//
// Rober: «idear un método de control… que cada artículo nuevo tenga su alta, su foto, que esté en la carpeta y en la web».
// Una fila por artículo nuevo con cinco comprobaciones. Sin botones de validar: cuando todo está en verde, la fila
// desaparece sola. La web antigua (ofipapel.net) solo se LEE, por SKU (= código del ERP), nunca se escribe.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleHelp, Minus, RefreshCw, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { wc } from '../../../lib/woocommerce'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'

interface Fila {
  id: string
  origen: 'alta' | 'compra' | 'expositor' | 'manual' | string
  creado_en: string
  proveedor_codigo: string | null
  proveedor_nombre: string | null
  referencia: string | null
  descripcion: string | null
  articulo_codigo: string | null
  alta: boolean
  foto_estado: string | null
  foto_encontrada: boolean
  foto_carpeta: boolean
  web_marcado: boolean
  web_nueva: boolean
  aviso: string | null
}
type Antigua = 'si' | 'no' | 'error' | undefined
interface Duplicado { articulo_codigo: string; referencia: string | null; descripcion: string | null; pvp: number | null; familia: string | null; proveedor_nombre: string | null; ultima_compra: string | null }

/** Artículos de un proveedor cuyo catálogo ya sale en ofipapel.net por su propio módulo (Mándatelo) y que nosotros
 *  también tenemos marcados para la web: salen dos veces y con dos precios (Rober, 20/12/2026). Solo avisa. */
function AvisoDuplicadosWeb() {
  const [d, setD] = useState<Duplicado[]>([])
  const [abierto, setAbierto] = useState(false)
  useEffect(() => {
    void supabase.rpc('fn_compras_web_duplicados').then(({ data }) => setD((data ?? []) as Duplicado[]))
  }, [])
  if (!d.length) return null
  return (
    <div className="rounded-2xl border border-[#f0c36d] bg-[#fff8e6] p-4 text-[14px] text-[#5c3d00]">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto"><b>{d.length} {d.length === 1 ? 'artículo de Mándatelo sube' : 'artículos de Mándatelo suben'} a la web y {d.length === 1 ? 'puede' : 'pueden'} salir duplicados.</b> Sus productos ya salen en ofipapel.net por el módulo de Mándatelo.</p>
        <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} className="inline-flex min-h-[44px] items-center rounded-full border border-[#e0b84a] bg-white px-4 font-semibold hover:bg-[#fff3d1]">{abierto ? 'Ocultar la lista' : 'Ver la lista'}</button>
      </div>
      {abierto && (
        <>
          <p className="mt-2">Qué hacer: busca la referencia en ofipapel.net; si sale dos veces, quita el nuestro de la web en GeminisWin (pásalo a la familia «A-Z Multiproducto (SOLO Mándatelo)» o ponle fecha de baja web). Cuando esté quitado, desaparece de esta lista.</p>
          <ul className="mt-2 divide-y divide-[#f0dca8]">
            {d.map((x) => (
              <li key={x.articulo_codigo} className="flex flex-wrap gap-x-4 gap-y-1 py-2">
                <span className="w-[90px] tabular-nums">{x.articulo_codigo}</span>
                <span className="w-[140px] font-semibold">{x.referencia || '—'}</span>
                <span className="min-w-[200px] flex-1">{x.descripcion}</span>
                <span className="text-[#7a5200]">{x.familia}</span>
                <span className="tabular-nums">{x.pvp == null ? '' : `${Number(x.pvp).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`}</span>
                <span className="tabular-nums text-[#7a5200]">{x.ultima_compra ? `comprado el ${fecha(x.ultima_compra)}` : 'sin compra apuntada'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Para qué sirve',
    notas: [
      'Ver de un vistazo qué le falta a cada artículo nuevo de los últimos 60 días: alta en GeminisWin, foto, foto en la carpeta, web nueva y web antigua.',
      'No hay que validar nada: cuando un artículo tiene todo en verde, desaparece de la lista solo.',
      '«Buscar» encuentra un artículo por su código, la referencia del proveedor, la descripción o el proveedor. Busca también entre los completos.',
    ],
  },
  {
    titulo: 'Aviso amarillo: artículos de Mándatelo que suben a la web',
    notas: [
      'Los productos de Integral Informática (Mándatelo) ya salen en ofipapel.net por su módulo. Si además subimos el nuestro, sale dos veces y con dos precios.',
      'El aviso lista los artículos que tienen a Integral como proveedor habitual y están marcados para la web. No cuenta los regalos promocionales, que sí deben estar.',
      'Se arregla en GeminisWin: pasar el artículo a la familia «A-Z Multiproducto (SOLO Mándatelo)» o ponerle fecha de baja web. El ERP solo avisa, no cambia nada.',
    ],
  },
  {
    titulo: 'De dónde salen los artículos',
    notas: [
      'Las altas de GeminisWin de los últimos 60 días marcadas para la web.',
      'Los artículos nuevos de un pedido o de un expositor que aún no tienen alta en GeminisWin.',
      'Un artículo nuevo NO marcado para la web no sale aquí: no necesita foto ni web.',
    ],
  },
  {
    titulo: 'Qué significa cada columna',
    notas: [
      'Alta Géminis: el artículo ya existe en GeminisWin con su código.',
      'Foto encontrada: el Fotógrafo tiene una foto (buscada o subida a mano). Si falta, la está buscando él solo cada 10 minutos.',
      'Foto en carpeta: la foto ya está en la carpeta de GeminisWin (el artículo tiene imagen).',
      'Web nueva: sale publicado en la web nueva.',
      'Web antigua: está publicado en ofipapel.net (se consulta, no se toca nada). Un guion significa que ofipapel.net todavía no ha contestado, no que falte.',
      '«Solo falta la web» deja los que ya tienen alta y foto en la carpeta pero no salen en alguna de las dos webs. «Copiar lista» los copia para pegarlos donde haga falta.',
    ],
  },
]

const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

function Marca({ ok, titulo, nulo }: { ok: boolean | undefined; titulo: string; nulo?: boolean }) {
  if (nulo || ok === undefined)
    return (
      <span title={`${titulo}: sin datos`} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#eef1f6] text-[#7a849c]">
        <Minus size={14} aria-label={`${titulo}: sin datos`} />
      </span>
    )
  return ok ? (
    <span title={`${titulo}: hecho`} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#e3f4e8] text-[#1e6b35]">
      <Check size={16} aria-label={`${titulo}: hecho`} />
    </span>
  ) : (
    <span title={`${titulo}: falta`} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#fbe4e1] text-[#b42318]">
      <X size={16} aria-label={`${titulo}: falta`} />
    </span>
  )
}

/** Pregunta a ofipapel.net (solo lectura) qué códigos están publicados, por grupos. Devuelve los que se quedaron sin respuesta.
 *  Si fallan dos grupos seguidos se deja de insistir: la web no está contestando. */
async function consultarWebAntigua(codigos: string[], tamano: number, alSaber: (r: Record<string, Antigua>) => void): Promise<string[]> {
  const fallidos: string[] = []
  let seguidos = 0
  for (let i = 0; i < codigos.length; i += tamano) {
    const lote = codigos.slice(i, i + tamano)
    if (seguidos >= 2) {
      fallidos.push(...lote)
      continue
    }
    try {
      const r = await wc.get<{ sku: string; status: string }[]>('products', { sku: lote.join(','), per_page: 100, status: 'any', _fields: 'sku,status' })
      const pub = new Set((r.data ?? []).filter((p) => p.status === 'publish').map((p) => p.sku))
      alSaber(Object.fromEntries(lote.map((c) => [c, pub.has(c) ? 'si' : 'no'])))
      seguidos = 0
    } catch {
      fallidos.push(...lote)
      seguidos++
    }
  }
  return fallidos
}

export function ControlNuevos() {
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [antigua, setAntigua] = useState<Record<string, Antigua>>({})
  const [error, setError] = useState<string | null>(null)
  const [todos, setTodos] = useState(false)
  const [ayuda, setAyuda] = useState(false)
  const [q, setQ] = useState('')
  const [soloWeb, setSoloWeb] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [consultando, setConsultando] = useState(false)
  const turnoRef = useRef(0)

  const cargar = useCallback(async () => {
    setCargando(true)
    setError(null)
    const { data, error } = await supabase.rpc('fn_compras_control_nuevos', { p_dias: 60 })
    if (error) {
      setError(`No se pudo cargar el control: ${error.message}`)
      setCargando(false)
      return
    }
    const fs = (data ?? []) as Fila[]
    setFilas(fs)
    setCargando(false)
    // Web antigua: solo lectura, por SKU (= código del ERP). ofipapel.net a ratos tarda más de 25 s: con 38 códigos de una
    // vez no contestaba y todos salían con un guion aunque estuvieran publicados (31/12/2026). Por eso se pregunta en
    // grupos pequeños, pidiendo solo código y estado, y lo que no conteste se repite de 4 en 4 al final.
    const turno = ++turnoRef.current
    const codigos = [...new Set(fs.map((f) => f.articulo_codigo).filter((c): c is string => !!c))]
    setAntigua({})
    setConsultando(true)
    const fallidos = await consultarWebAntigua(codigos, 12, (r) => turno === turnoRef.current && setAntigua((a) => ({ ...a, ...r })))
    if (turno !== turnoRef.current) return
    if (fallidos.length) {
      const sinRespuesta = await consultarWebAntigua(fallidos, 4, (r) => turno === turnoRef.current && setAntigua((a) => ({ ...a, ...r })))
      if (turno !== turnoRef.current) return
      setAntigua((a) => ({ ...a, ...Object.fromEntries(sinRespuesta.map((c) => [c, 'error' as const])) }))
    }
    setConsultando(false)
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const completa = useCallback(
    (f: Fila) => f.alta && f.foto_encontrada && f.foto_carpeta && f.web_nueva && antigua[f.articulo_codigo ?? ''] === 'si',
    [antigua],
  )
  const faltaWeb = useCallback(
    (f: Fila) => f.alta && f.foto_carpeta && (!f.web_nueva || antigua[f.articulo_codigo ?? ''] === 'no'),
    [antigua],
  )
  // Con algo escrito en «Buscar» se busca en todos (también en los completos): código, referencia, descripción o proveedor.
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    // «Solo falta la web»: ya tienen alta y foto en la carpeta, y no salen en la web nueva o en la antigua (Rober, 20/12/2026).
    if (soloWeb) return (filas ?? []).filter((f) => faltaWeb(f))
    if (!t) return (filas ?? []).filter((f) => todos || !completa(f))
    return (filas ?? []).filter((f) => [f.articulo_codigo, f.referencia, f.descripcion, f.proveedor_nombre].some((v) => (v ?? '').toLowerCase().includes(t)))
  }, [filas, todos, completa, q, soloWeb, faltaWeb])
  const copiarLista = async () => {
    const texto = lista
      .map((f) => {
        const a = antigua[f.articulo_codigo ?? '']
        const falta = [!f.web_nueva ? 'web nueva' : '', a === 'no' ? 'web antigua' : ''].filter(Boolean).join(' y ')
        return `${f.articulo_codigo ?? ''}\t${f.descripcion ?? ''}\tfalta en ${falta}`
      })
      .join('\n')
    await navigator.clipboard.writeText(texto)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2500)
  }
  const sinRespuesta = Object.values(antigua).filter((a) => a === 'error').length
  const pendientes = useMemo(() => (filas ?? []).filter((f) => !completa(f)).length, [filas, completa])

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <div className="mr-auto">
          <h2 className="text-[17px] font-bold">Control de artículos nuevos</h2>
          <p className="text-[14px] text-[#5b6680]">
            {filas === null ? 'Cargando…' : `${pendientes} con algo pendiente de ${filas.length} en los últimos 60 días. Los completos desaparecen solos.`}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[14px]">
          <span className="font-semibold">Buscar</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código, referencia o descripción"
            className="h-10 w-[260px] max-w-full rounded-full border border-[#d6deec] px-4 text-[14px] outline-none focus:border-[#1d3a8a]" />
        </label>
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[14px]">
          <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} className="h-4 w-4" />
          Ver también los completos
        </label>
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[14px]">
          <input type="checkbox" checked={soloWeb} onChange={(e) => setSoloWeb(e.target.checked)} className="h-4 w-4" />
          Solo falta la web
        </label>
        {soloWeb && lista.length > 0 && (
          <button
            type="button"
            onClick={() => void copiarLista()}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-[#d6deec] px-4 text-[14px] font-semibold hover:bg-[#f3f6fc]"
          >
            {copiado ? 'Copiada' : `Copiar lista (${lista.length})`}
          </button>
        )}
        <button
          type="button"
          onClick={() => void cargar()}
          disabled={cargando || consultando}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#d6deec] px-4 text-[14px] font-semibold hover:bg-[#f3f6fc] disabled:opacity-50"
        >
          <RefreshCw size={15} className={cargando ? 'animate-spin' : ''} aria-hidden /> Actualizar
        </button>
        <button
          type="button"
          onClick={() => setAyuda((v) => !v)}
          aria-expanded={ayuda}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-[#d6deec] px-4 text-[14px] font-semibold hover:bg-[#f3f6fc]"
        >
          <CircleHelp size={15} aria-hidden /> Operativa
        </button>
      </div>
      {ayuda && <GwOperativa bloques={OPERATIVA} />}
      <AvisoDuplicadosWeb />
      {consultando && <p role="status" className="text-[14px] text-[#5b6680]">Consultando ofipapel.net… Los artículos completos irán desapareciendo de la lista.</p>}
      {!consultando && sinRespuesta > 0 && (
        <p role="status" className="rounded-2xl border border-[#f0c36d] bg-[#fff8e6] p-4 text-[14px] text-[#5c3d00]">
          ofipapel.net no ha contestado por {sinRespuesta} {sinRespuesta === 1 ? 'artículo' : 'artículos'}. El guion en «Web antigua» no significa que falten. Pulsa «Actualizar» para volver a preguntar.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[14px] font-bold text-[#c42b1c]">
          {error}
        </p>
      )}
      {filas !== null && !lista.length && (
        <p className="rounded-2xl border border-dashed border-[#c9d3e8] bg-white p-8 text-center text-[15px] text-[#5b6680]">
          {q.trim() ? `No hay ningún artículo nuevo de los últimos 60 días con «${q.trim()}».` : 'Todo al día: ningún artículo nuevo tiene nada pendiente.'}
        </p>
      )}
      {/* Móvil: una ficha por artículo, con el nombre y cada comprobación con su etiqueta (Rober, 16/12/2026). */}
      {lista.length > 0 && (
        <ul className="flex flex-col gap-3 md:hidden">
          {lista.map((f) => {
            const a = f.articulo_codigo ? antigua[f.articulo_codigo] : undefined
            const marcas: { t: string; ok: boolean | undefined; nulo?: boolean }[] = [
              { t: 'Alta Géminis', ok: f.alta },
              { t: 'Foto encontrada', ok: f.foto_encontrada },
              { t: 'Foto en carpeta', ok: f.foto_carpeta },
              { t: 'Web nueva', ok: f.web_nueva },
              { t: 'Web antigua', ok: a === 'si' ? true : a === 'no' ? false : undefined, nulo: !f.articulo_codigo || a === 'error' },
            ]
            return (
              <li key={f.id} className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
                <div className="text-[16px] font-semibold leading-snug">
                  {f.articulo_codigo ? <span className="tabular-nums">{f.articulo_codigo} · </span> : null}
                  {f.descripcion ?? f.referencia ?? '(sin descripción)'}
                </div>
                <div className="mt-1 text-[13px] text-[#5b6680]">
                  {fecha(f.creado_en)} · {f.origen === 'alta' ? 'alta en GeminisWin' : f.origen === 'expositor' ? 'de un expositor' : 'de un pedido'}
                  {f.proveedor_nombre ? ` · ${f.proveedor_nombre}` : ''}
                  {f.referencia ? ` · ref. ${f.referencia}` : ''}
                </div>
                {f.aviso && <div className="mt-1 text-[13px] text-[#7a5200]">{f.aviso}</div>}
                <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                  {marcas.map((m) => (
                    <li key={m.t} className="flex items-center gap-2 text-[14px]">
                      <Marca ok={m.ok} nulo={m.nulo} titulo={m.t} />
                      <span>{m.t}</span>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      )}
      {lista.length > 0 && (
        <div className="hidden overflow-x-auto rounded-2xl md:block border border-[#e1e7f3] bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <table className="w-full min-w-[760px] text-[14px]">
            <thead>
              <tr className="border-b border-[#e1e7f3] text-left text-[12px] font-semibold text-[#5b6680]">
                <th className="px-3 py-2">Artículo</th>
                <th className="px-2 py-2 text-center">Alta Géminis</th>
                <th className="px-2 py-2 text-center">Foto encontrada</th>
                <th className="px-2 py-2 text-center">Foto en carpeta</th>
                <th className="px-2 py-2 text-center">Web nueva</th>
                <th className="px-2 py-2 text-center">Web antigua</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((f) => {
                const a = f.articulo_codigo ? antigua[f.articulo_codigo] : undefined
                return (
                  <tr key={f.id} className="border-b border-[#eef1f6] last:border-0">
                    <td className="px-3 py-2">
                      <div className="font-semibold">
                        {f.articulo_codigo ? <span className="tabular-nums">{f.articulo_codigo} · </span> : null}
                        {f.descripcion ?? f.referencia ?? '(sin descripción)'}
                      </div>
                      <div className="text-[12px] text-[#7a849c]">
                        {fecha(f.creado_en)} · {f.origen === 'alta' ? 'alta en GeminisWin' : f.origen === 'expositor' ? 'de un expositor' : 'de un pedido'}
                        {f.proveedor_nombre ? ` · ${f.proveedor_nombre}` : ''}
                        {f.referencia ? ` · ref. ${f.referencia}` : ''}
                        {f.aviso ? ` · ${f.aviso}` : ''}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-center"><Marca ok={f.alta} titulo="Alta en GeminisWin" /></td>
                    <td className="px-2 py-2 text-center"><Marca ok={f.foto_encontrada} titulo="Foto encontrada" /></td>
                    <td className="px-2 py-2 text-center"><Marca ok={f.foto_carpeta} titulo="Foto en la carpeta" /></td>
                    <td className="px-2 py-2 text-center"><Marca ok={f.web_nueva} titulo="Web nueva" /></td>
                    <td className="px-2 py-2 text-center">
                      <Marca ok={a === 'si' ? true : a === 'no' ? false : undefined} nulo={!f.articulo_codigo || a === 'error'} titulo="Web antigua" />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
