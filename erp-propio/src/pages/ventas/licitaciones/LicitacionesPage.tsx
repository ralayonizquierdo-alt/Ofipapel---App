import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, FileSpreadsheet, FileUp, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { formatGw } from '../../../components/gw'
import { leerFicheroLicitaciones, leerListaPrecios, rellenarListaPrecios, type LicitacionLeida, type LineaPedida, type Seccion } from '../../../lib/licitacionVortal'

/**
 * Ventas → Licitaciones (Rober, 11/12/2026). Histórico de las licitaciones de Titsa (Vortal): se sube el Excel de
 * resultado tal cual (o un ZIP con varios, o la comparativa antigua) y queda qué ofertó cada licitador por artículo y
 * quién ganó. «Buscar artículo» da el histórico de precios de la competencia y un precio recomendado para ofertar.
 */

const SECCIONES: { v: Seccion; t: string }[] = [
  { v: 'oficina', t: 'Material de oficina' },
  { v: 'consumibles', t: 'Consumibles informáticos' },
  { v: 'mobiliario', t: 'Mobiliario' },
]
const nombreSeccion = (s: string | null) => SECCIONES.find((x) => x.v === s)?.t ?? s ?? ''
const esOfipapel = (l: string) => /OFIPAPEL/i.test(l)
const mes = (f: string | null) => (f ? new Date(`${f}T00:00:00`).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }) : '')
const eur = (n: number | null | undefined, d = 2) => (n == null ? '' : formatGw(Number(n), d))
const corto = (l: string) => l.replace(/SUMINISTROS DE OFICINA /i, '').replace(/,?\s*S\.?L\.?U?\.?$/i, '').trim()
const pct = (n: number | null) => (n == null || !Number.isFinite(n) ? '' : `${n >= 0 ? '+' : ''}${formatGw(n * 100, 1)} %`)

/** Periodo del histórico: por defecto solo este año, porque la competencia cambia de precios (Rober, 11/12/2026). */
type Periodo = 'anio' | '12m' | 'todo'
const PERIODOS: { v: Periodo; t: string }[] = [
  { v: 'anio', t: 'Este año' },
  { v: '12m', t: 'Últimos 12 meses' },
  { v: 'todo', t: 'Todo el histórico' },
]
function desdePeriodo(p: Periodo): string {
  const d = new Date()
  if (p === 'todo') return ''
  if (p === 'anio') return `${d.getFullYear()}-01-01`
  d.setFullYear(d.getFullYear() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Margen sobre el coste líquido con el que se suele ganar (Rober, 11/12/2026): material de oficina 18–20 %, el papel
 * algo menos (12–15 %: el A4 de 08/1126 se ganó a +13 %); consumibles 17 %. Es el suelo: si el rival estaba más caro se
 * sube hasta un céntimo por debajo de él, que es donde se dejaba dinero. Mobiliario no tiene regla: solo se enseña el margen.
 */
function margenObjetivo(seccion: string | null, texto: string): [number, number] | null {
  if (seccion === 'consumibles') return [0.17, 0.17]
  if (seccion !== 'oficina') return null
  return /\bPAPEL\b|\bFOLIOS?\b/i.test(texto) ? [0.12, 0.15] : [0.18, 0.2]
}
const redondea = (n: number) => Math.round(n * 100) / 100

interface Resumen {
  id: number
  expediente: string
  fecha: string | null
  seccion: Seccion
  departamento: string | null
  fichero: string | null
  origen: string
  lineas: number
  presupuesto_oficina: string | null
  presupuesto_id: number | null
  con_codigo: number
  licitadores: { licitador: string; total: number | null; ganadas: number; ofertadas: number }[]
}
interface Oferta {
  licitador: string
  precio: number | null
  total: number | null
  adjudicada: boolean
}
interface Linea {
  id: number
  orden: number
  descripcion: string
  unidad: string | null
  cantidad: number | null
  precio_minimo: number | null
  articulo_codigo: string | null
  articulo_casado: string | null
  licitacion_oferta: Oferta[]
}
interface Hallada {
  linea_id: number
  licitacion_id: number
  expediente: string
  fecha: string | null
  seccion: Seccion
  descripcion: string
  unidad: string | null
  cantidad: number | null
  articulo_codigo: string | null
  articulo_descripcion: string | null
  articulo_coste: number | null
  articulo_casado: string | null
  ofertas: Oferta[]
}

export function LicitacionesPage() {
  const [modo, setModo] = useState<'lista' | 'articulo' | 'preparar'>('preparar')
  const [seccion, setSeccion] = useState<Seccion | ''>('')
  const [periodo, setPeriodo] = useState<Periodo>('anio')
  const [lista, setLista] = useState<Resumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [filtro, setFiltro] = useState('')
  const [subida, setSubida] = useState<LicitacionLeida[] | null>(null)
  // Cada subida abre una revisión nueva: si no, la segunda heredaba las secciones de la primera y se guardaban sin sección.
  const [nSubida, setNSubida] = useState(0)

  const cargar = useCallback(async () => {
    setError(null)
    const todas: Resumen[] = []
    for (let desde = 0; ; desde += 1000) {
      const { data, error: e } = await supabase
        .from('v_licitacion_resumen')
        .select('id, expediente, fecha, seccion, departamento, fichero, origen, lineas, licitadores, presupuesto_oficina, presupuesto_id, con_codigo')
        .order('fecha', { ascending: false, nullsFirst: false })
        .order('expediente', { ascending: false })
        .range(desde, desde + 999)
      if (e) {
        setError(e.message)
        break
      }
      todas.push(...((data ?? []) as Resumen[]))
      if (!data || data.length < 1000) break
    }
    setLista(todas)
  }, [])
  useEffect(() => {
    cargar()
  }, [cargar])

  const filas = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    const desde = desdePeriodo(periodo)
    return (lista ?? []).filter(
      (l) =>
        (!seccion || l.seccion === seccion) &&
        (!desde || (l.fecha ?? '') >= desde) &&
        (!q || `${l.expediente} ${l.departamento ?? ''}`.toLowerCase().includes(q)),
    )
  }, [lista, seccion, filtro, periodo])

  const ganadas = useMemo(() => {
    let g = 0
    let t = 0
    for (const l of filas) {
      const o = l.licitadores.find((x) => esOfipapel(x.licitador))
      if (!o) continue
      t += o.ofertadas
      g += o.ganadas
    }
    return { g, t }
  }, [filas])

  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex border border-[var(--gw-border)]">
          {(
            [
              ['preparar', 'Preparar oferta'],
              ['lista', 'Histórico'],
              ['articulo', 'Buscar artículo'],
            ] as const
          ).map(([v, t]) => (
            <button key={v} type="button" className={`px-3 py-0.5 ${modo === v ? 'bg-[#cfe3f7] font-bold' : 'bg-white'}`} onClick={() => setModo(v)}>
              {t}
            </button>
          ))}
        </div>
        <select className="gw-input w-auto" value={seccion} onChange={(e) => setSeccion(e.target.value as Seccion | '')} aria-label="Sección">
          <option value="">Todas las secciones</option>
          {SECCIONES.map((s) => (
            <option key={s.v} value={s.v}>
              {s.t}
            </option>
          ))}
        </select>
        <select className="gw-input w-auto" value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)} aria-label="Periodo">
          {PERIODOS.map((p) => (
            <option key={p.v} value={p.v}>
              {p.t}
            </option>
          ))}
        </select>
        <SubirExcel
          onLeido={(l) => {
            setNSubida((n) => n + 1)
            setSubida(l)
          }}
          onError={setError}
        />
        <button type="button" className="gw-btn" onClick={cargar}>
          <RefreshCw size={14} /> Actualizar
        </button>
        {modo === 'lista' && lista && (
          <span className="ml-auto text-[12px] text-[#555]">
            {filas.length} licitaciones · Ofipapel ganó <b>{ganadas.g}</b> de {ganadas.t} artículos ofertados
            {ganadas.t ? ` (${Math.round((ganadas.g * 100) / ganadas.t)} %)` : ''}
          </span>
        )}
      </div>
      {error && (
        <p className="text-[#c42b1c]" role="alert">
          {error}
        </p>
      )}
      {subida && (
        <Importar
          key={nSubida}
          leidas={subida}
          existentes={new Set((lista ?? []).map((l) => l.expediente))}
          onCerrar={() => setSubida(null)}
          onHecho={() => {
            setSubida(null)
            cargar()
          }}
        />
      )}
      {modo === 'lista' ? (
        <>
          <input className="gw-input w-72" placeholder="Filtrar por expediente o departamento" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          <div className="max-h-[calc(100vh-420px)] min-h-[160px] overflow-auto border border-[var(--gw-border)]">
            <table className="gw-grid">
              <thead className="sticky top-0">
                <tr>
                  <th>Mes</th>
                  <th>Expediente</th>
                  <th>Sección</th>
                  <th>Departamento</th>
                  <th className="text-right!">Art.</th>
                  <th className="text-right!">Ofipapel</th>
                  <th className="text-right!">Mejor rival</th>
                  <th>Ganadas</th>
                  <th title="Artículos enlazados con un código de Ofipapel (del presupuesto de GeminisWin)">Códigos</th>
                </tr>
              </thead>
              <tbody>
                {lista && filas.length === 0 && (
                  <tr>
                    <td colSpan={9} className="text-[#555]">
                      {lista.length
                        ? 'No hay licitaciones en este periodo o sección: prueba con «Todo el histórico».'
                        : 'Todavía no hay licitaciones. Sube los Excel de Vortal (o la comparativa antigua) con «Subir Excel».'}
                    </td>
                  </tr>
                )}
                {filas.map((l) => {
                  const ofi = l.licitadores.find((x) => esOfipapel(x.licitador))
                  const rival = l.licitadores.filter((x) => !esOfipapel(x.licitador) && x.total != null).sort((a, b) => Number(a.total) - Number(b.total))[0]
                  const todas = ofi && ofi.ganadas === l.lineas
                  return (
                    <tr key={l.id} className={sel === l.id ? 'gw-selected' : ''} onClick={() => setSel(l.id)}>
                      <td>{mes(l.fecha)}</td>
                      <td className="font-mono">{l.expediente}</td>
                      <td>{nombreSeccion(l.seccion)}</td>
                      <td>{l.departamento ?? ''}</td>
                      <td className="text-right">{l.lineas}</td>
                      <td className="text-right">{eur(ofi?.total)}</td>
                      <td className="text-right" title={rival?.licitador}>
                        {rival ? `${eur(rival.total)} ${corto(rival.licitador)}` : ''}
                      </td>
                      <td className={todas ? 'font-bold text-[#127a12]' : ofi && ofi.ganadas === 0 ? 'text-[#c42b1c]' : ''}>
                        {ofi ? `${ofi.ganadas} / ${l.lineas}` : 'no ofertamos'}
                      </td>
                      <td className={l.con_codigo === 0 ? 'text-[#9a5b00]' : ''} title={l.presupuesto_id ? `Presupuesto ${l.presupuesto_oficina}/${l.presupuesto_id}` : 'Sin presupuesto en GeminisWin'}>
                        {l.con_codigo} / {l.lineas}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {sel != null && <Detalle id={sel} resumen={lista?.find((l) => l.id === sel) ?? null} onBorrada={() => (setSel(null), cargar())} />}
        </>
      ) : modo === 'articulo' ? (
        <BuscarArticulo seccion={seccion} periodo={periodo} />
      ) : (
        <PrepararOferta />
      )}
    </div>
  )
}

/** Botón «Subir Excel»: Excel de Vortal, ZIP con varios o la comparativa antigua. */
function SubirExcel({ onLeido, onError }: { onLeido: (l: LicitacionLeida[]) => void; onError: (e: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [leyendo, setLeyendo] = useState(false)
  async function leer(ficheros: FileList | null) {
    if (!ficheros?.length) return
    setLeyendo(true)
    onError(null)
    const todas: LicitacionLeida[] = []
    const fallos: string[] = []
    for (const f of Array.from(ficheros)) {
      try {
        todas.push(...(await leerFicheroLicitaciones(f.name, await f.arrayBuffer())))
      } catch (e) {
        fallos.push(e instanceof Error ? e.message : String(e))
      }
    }
    setLeyendo(false)
    if (ref.current) ref.current.value = ''
    if (fallos.length) onError(fallos.join(' · '))
    if (todas.length) onLeido(todas)
  }
  return (
    <>
      <input ref={ref} type="file" accept=".xlsx,.zip" multiple hidden onChange={(e) => leer(e.target.files)} />
      <button type="button" className="gw-btn" onClick={() => ref.current?.click()} disabled={leyendo} title="Excel de resultado de Vortal, un ZIP con varios, o la comparativa antigua">
        <FileUp size={14} /> {leyendo ? 'Leyendo…' : 'Subir Excel'}
      </button>
    </>
  )
}

/** Revisión antes de guardar: sección de cada una (se puede cambiar) y aviso de las que se sustituyen. */
function Importar({ leidas, existentes, onCerrar, onHecho }: { leidas: LicitacionLeida[]; existentes: Set<string>; onCerrar: () => void; onHecho: () => void }) {
  // Si el mismo expediente viene dos veces, manda la corrección («__mod») o, si no, la última.
  const unicas = useMemo(() => {
    const m = new Map<string, LicitacionLeida>()
    for (const l of leidas) {
      const k = l.expediente ?? l.fichero
      const previa = m.get(k)
      if (!previa || l.corregida || !previa.corregida) m.set(k, l)
    }
    return [...m.values()].sort((a, b) => (a.fecha ?? '').localeCompare(b.fecha ?? '') || (a.expediente ?? '').localeCompare(b.expediente ?? ''))
  }, [leidas])
  const [secciones, setSecciones] = useState<Record<string, Seccion>>(() =>
    Object.fromEntries(unicas.map((l) => [l.expediente ?? l.fichero, l.seccion ?? 'oficina'])),
  )
  const [hechas, setHechas] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const [fallos, setFallos] = useState<string[]>([])
  const validas = unicas.filter((l) => l.expediente)

  async function guardar() {
    setGuardando(true)
    setFallos([])
    const errores: string[] = []
    let n = 0
    const cola = [...validas]
    // De 4 en 4: la comparativa antigua son cientos.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let l = cola.shift(); l; l = cola.shift()) {
          const { error } = await supabase.rpc('fn_licitacion_importar', {
            p: {
              expediente: l.expediente,
              fecha: l.fecha,
              seccion: secciones[l.expediente!] ?? l.seccion ?? (l.expediente!.startsWith('MOB') ? 'mobiliario' : 'oficina'),
              departamento: l.departamento,
              fichero: l.fichero,
              origen: l.origen,
              lineas: l.lineas,
            },
          })
          if (error) errores.push(`${l.expediente}: ${error.message}`)
          setHechas(++n)
        }
      }),
    )
    setGuardando(false)
    setFallos(errores)
    if (!errores.length) onHecho()
  }

  return (
    <div className="flex flex-col gap-1 border border-[var(--gw-border)] bg-[#fffdf3] p-2">
      <div className="flex items-center gap-2">
        <b>
          {validas.length} licitación{validas.length === 1 ? '' : 'es'} leída{validas.length === 1 ? '' : 's'}
        </b>
        <span className="text-[12px] text-[#555]">
          {validas.filter((l) => existentes.has(l.expediente!)).length} ya estaban y se sustituyen · revisa la sección antes de guardar
        </span>
        <button type="button" className="gw-btn ml-auto" onClick={guardar} disabled={guardando || !validas.length}>
          {guardando ? `Guardando ${hechas} de ${validas.length}…` : 'Guardar'}
        </button>
        <button type="button" className="gw-btn" onClick={onCerrar} disabled={guardando}>
          <X size={14} /> Cancelar
        </button>
      </div>
      {fallos.length > 0 && (
        <p className="text-[#c42b1c]" role="alert">
          No se guardaron {fallos.length}: {fallos.slice(0, 5).join(' · ')}
        </p>
      )}
      <div className="max-h-[260px] overflow-auto border border-[var(--gw-border-light)] bg-white">
        <table className="gw-grid">
          <thead className="sticky top-0">
            <tr>
              <th>Expediente</th>
              <th>Mes</th>
              <th>Sección</th>
              <th>Departamento</th>
              <th className="text-right!">Art.</th>
              <th>Licitadores</th>
              <th>Ganador</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {unicas.map((l) => {
              const k = l.expediente ?? l.fichero
              const gan = [...new Set(l.lineas.flatMap((x) => x.ofertas.filter((o) => o.adjudicada).map((o) => corto(o.licitador))))]
              return (
                <tr key={k}>
                  <td className="font-mono">{l.expediente ?? <span className="text-[#c42b1c]">sin expediente ({l.fichero}): no se guarda</span>}</td>
                  <td>{mes(l.fecha)}</td>
                  <td>
                    <select
                      className="gw-input w-auto py-0"
                      value={secciones[k]}
                      onChange={(e) => setSecciones((s) => ({ ...s, [k]: e.target.value as Seccion }))}
                      aria-label={`Sección de ${k}`}
                    >
                      {SECCIONES.map((s) => (
                        <option key={s.v} value={s.v}>
                          {s.t}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{l.departamento ?? ''}</td>
                  <td className="text-right">{l.lineas.length}</td>
                  <td>{l.licitadores.map(corto).join(', ')}</td>
                  <td>{gan.join(', ')}</td>
                  <td className="text-[12px]">
                    {l.corregida ? 'corrección · ' : ''}
                    {l.expediente && existentes.has(l.expediente) ? <span className="text-[#9a5b00]">se sustituye</span> : 'nueva'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

interface ArticuloErp {
  codigo_interno: string
  descripcion: string | null
  coste_neto: number | null
  precio_liquidado: number | null
}

/** «Coste Líquido» de la ficha (precio_liquidado: líquido de la última compra); si no lo hay, el neto. */
const costeLiquido = (a: { precio_liquidado?: number | null; coste_neto?: number | null } | null | undefined) => {
  const v = a?.precio_liquidado != null && Number(a.precio_liquidado) !== 0 ? a.precio_liquidado : a?.coste_neto
  return v != null ? Number(v) : null
}

/** Artículos de una licitación con el precio de cada licitador; en amarillo el adjudicado. El código de Ofipapel se corrige a mano. */
function Detalle({ id, resumen, onBorrada }: { id: number; resumen: Resumen | null; onBorrada: () => void }) {
  const [lineas, setLineas] = useState<Linea[] | null>(null)
  const [articulos, setArticulos] = useState<Record<string, ArticuloErp>>({})
  const [error, setError] = useState<string | null>(null)

  const cargarArticulos = useCallback(async (codigos: string[]) => {
    const unicos = [...new Set(codigos.filter(Boolean))]
    if (!unicos.length) return
    const { data } = await supabase.from('articulo').select('codigo_interno, descripcion, coste_neto, precio_liquidado').in('codigo_interno', unicos)
    setArticulos((a) => ({ ...a, ...Object.fromEntries(((data ?? []) as ArticuloErp[]).map((x) => [x.codigo_interno, x])) }))
  }, [])

  useEffect(() => {
    setLineas(null)
    supabase
      .from('licitacion_linea')
      .select('id, orden, descripcion, unidad, cantidad, precio_minimo, articulo_codigo, articulo_casado, licitacion_oferta(licitador, precio, total, adjudicada)')
      .eq('licitacion_id', id)
      .order('orden')
      .then(({ data, error: e }) => {
        if (e) return setError(e.message)
        const ls = (data ?? []) as Linea[]
        setLineas(ls)
        cargarArticulos(ls.map((l) => l.articulo_codigo ?? ''))
      })
  }, [id, cargarArticulos])
  const licitadores = useMemo(() => {
    const s = new Set<string>()
    for (const l of lineas ?? []) for (const o of l.licitacion_oferta) s.add(o.licitador)
    return [...s].sort((a, b) => Number(esOfipapel(b)) - Number(esOfipapel(a)) || a.localeCompare(b))
  }, [lineas])

  async function borrar() {
    if (!resumen || !confirm(`¿Borrar la licitación ${resumen.expediente} del histórico?`)) return
    const { error: e } = await supabase.from('licitacion').delete().eq('id', id)
    if (e) setError(e.message)
    else onBorrada()
  }

  async function cambiarCodigo(l: Linea, valor: string) {
    const codigo = valor.trim() || null
    if (codigo === l.articulo_codigo) return
    const casado = codigo ? 'manual' : null
    const { error: e } = await supabase.from('licitacion_linea').update({ articulo_codigo: codigo, articulo_casado: casado }).eq('id', l.id)
    if (e) return setError(e.message)
    setLineas((ls) => (ls ?? []).map((x) => (x.id === l.id ? { ...x, articulo_codigo: codigo, articulo_casado: casado } : x)))
    if (codigo) cargarArticulos([codigo])
  }

  return (
    <div className="flex flex-col gap-1 border border-[var(--gw-border-light)] bg-white p-2">
      <div className="flex items-center gap-2">
        <b className="font-mono">{resumen?.expediente}</b>
        <span className="text-[12px] text-[#555]">
          {nombreSeccion(resumen?.seccion ?? null)} · {resumen?.departamento ?? ''} · {resumen?.fichero ?? ''} ·{' '}
          {resumen?.presupuesto_id ? (
            <>
              presupuesto GeminisWin <b>{resumen.presupuesto_oficina}/{resumen.presupuesto_id}</b>
            </>
          ) : (
            <span className="text-[#9a5b00]">sin presupuesto en GeminisWin (pon los códigos a mano)</span>
          )}
        </span>
        <button type="button" className="gw-btn ml-auto" onClick={borrar} title="Quitar esta licitación del histórico">
          <Trash2 size={14} /> Borrar
        </button>
      </div>
      {error && <p className="text-[#c42b1c]">{error}</p>}
      {lineas && (
        <div className="max-h-[300px] overflow-auto">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>Artículo</th>
                <th className="text-right!">Cant.</th>
                <th title="Código de Ofipapel. Se saca del presupuesto de GeminisWin; si está mal, escríbelo y pulsa Tab">Código</th>
                <th className="text-right!" title="Coste líquido del artículo en el ERP">Coste</th>
                {licitadores.map((l) => (
                  <th key={l} className="text-right!" title={l}>
                    {corto(l)}
                  </th>
                ))}
                <th className="text-right!" title="Lo que perdimos (o ganamos) por unidad frente al más barato de los demás">
                  Ofipapel vs. mejor rival
                </th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => {
                const ofi = l.licitacion_oferta.find((o) => esOfipapel(o.licitador))
                const rival = l.licitacion_oferta.filter((o) => !esOfipapel(o.licitador) && o.precio != null).sort((a, b) => Number(a.precio) - Number(b.precio))[0]
                const dif = ofi?.precio != null && rival?.precio != null ? Number(ofi.precio) - Number(rival.precio) : null
                const art = l.articulo_codigo ? articulos[l.articulo_codigo] : undefined
                const coste = costeLiquido(art)
                return (
                  <tr key={l.id}>
                    <td>{l.descripcion}</td>
                    <td className="text-right">{eur(l.cantidad, 0)}</td>
                    <td title={art?.descripcion ? `${art.descripcion}${l.articulo_casado ? ` · enlazado por ${l.articulo_casado}` : ''}` : (l.articulo_casado ?? '')}>
                      <input
                        key={`${l.id}-${l.articulo_codigo ?? ''}`}
                        className={`gw-input w-20 py-0 font-mono ${l.articulo_casado === 'texto' ? 'bg-[#fff7e0]' : ''}`}
                        defaultValue={l.articulo_codigo ?? ''}
                        onBlur={(e) => cambiarCodigo(l, e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        aria-label={`Código de ${l.descripcion}`}
                      />
                    </td>
                    <td className="text-right" title={coste && ofi?.precio != null ? `Ofipapel ${pct(Number(ofi.precio) / coste - 1)} sobre coste` : ''}>
                      {eur(coste)}
                    </td>
                    {licitadores.map((lic) => {
                      const o = l.licitacion_oferta.find((x) => x.licitador === lic)
                      return (
                        <td key={lic} className={`text-right ${o?.adjudicada ? 'bg-[#eedc82] font-bold' : ''}`}>
                          {eur(o?.precio)}
                        </td>
                      )
                    })}
                    <td className={`text-right ${dif == null ? '' : dif > 0 ? 'text-[#c42b1c]' : 'text-[#127a12]'}`}>
                      {dif == null ? '' : `${dif > 0 ? '+' : ''}${eur(dif)}`}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-1 text-[11px] text-[#555]">En naranja, códigos enlazados por parecido de texto (revísalos: puede ser el pack de 4 colores).</p>
        </div>
      )}
    </div>
  )
}

/**
 * Histórico de un artículo y precio recomendado. Cuenta el último precio de cada competidor dentro del periodo (el más
 * real, Rober 11/12/2026), no el mínimo histórico, y lo cruza con el margen sobre coste con el que se suele ganar.
 */
function BuscarArticulo({ seccion, periodo }: { seccion: Seccion | ''; periodo: Periodo }) {
  const [texto, setTexto] = useState('')
  const [halladas, setHalladas] = useState<Hallada[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)

  async function buscar() {
    const q = texto.trim()
    if (q.length < 2) return
    setBuscando(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_licitacion_buscar', { p_texto: q, p_seccion: seccion || null })
    setBuscando(false)
    if (e) return setError(e.message)
    setHalladas((data ?? []) as Hallada[])
  }

  const lineas = useMemo(() => {
    const desde = desdePeriodo(periodo)
    return (halladas ?? []).filter((l) => !desde || (l.fecha ?? '') >= desde)
  }, [halladas, periodo])

  const analisis = useMemo(() => {
    if (!lineas.length) return null
    // Ya vienen de la más reciente a la más antigua: la primera de cada licitador es su último precio.
    const comp = new Map<string, { licitador: string; ultimo: number; fecha: string | null; minimo: number; veces: number; ganadas: number }>()
    for (const l of lineas)
      for (const o of l.ofertas) {
        if (o.precio == null) continue
        const p = Number(o.precio)
        const c = comp.get(o.licitador)
        if (!c) comp.set(o.licitador, { licitador: o.licitador, ultimo: p, fecha: l.fecha, minimo: p, veces: 1, ganadas: o.adjudicada ? 1 : 0 })
        else {
          c.minimo = Math.min(c.minimo, p)
          c.veces++
          if (o.adjudicada) c.ganadas++
        }
      }
    const competidores = [...comp.values()].sort((a, b) => Number(esOfipapel(b.licitador)) - Number(esOfipapel(a.licitador)) || a.ultimo - b.ultimo)
    const rival = competidores.filter((c) => !esOfipapel(c.licitador)).sort((a, b) => a.ultimo - b.ultimo)[0] ?? null
    const conCoste = lineas.find((l) => l.articulo_coste != null)
    const coste = conCoste ? Number(conCoste.articulo_coste) : null
    const objetivo = margenObjetivo(lineas[0].seccion, `${lineas[0].descripcion} ${conCoste?.articulo_descripcion ?? ''}`)
    const porRival = rival ? redondea(rival.ultimo - 0.01) : null
    const rango = coste && objetivo ? ([redondea(coste * (1 + objetivo[0])), redondea(coste * (1 + objetivo[1]))] as const) : null
    let sugerido: number | null = porRival
    let motivo = 'un céntimo por debajo del último precio del rival más barato'
    let aviso: string | null = null
    if (rango) {
      if (porRival == null) {
        sugerido = rango[1]
        motivo = `coste + ${Math.round(objetivo![1] * 100)} % (no hay precios de la competencia en el periodo)`
      } else if (porRival < rango[0]) {
        sugerido = rango[0]
        motivo = `coste + ${Math.round(objetivo![0] * 100)} %, tu margen mínimo`
        aviso = `El rival bajó a ${eur(rival!.ultimo)} (${pct(rival!.ultimo / coste! - 1)} sobre tu coste): por debajo de tu margen mínimo, probablemente se pierde.`
      }
    }
    const ofi = comp.get([...comp.keys()].find(esOfipapel) ?? '')
    return { competidores, rival, coste, objetivo, rango, sugerido, motivo, aviso, conCoste, ganadas: ofi?.ganadas ?? 0 }
  }, [lineas])

  const fuera = (halladas?.length ?? 0) - lineas.length

  return (
    <div className="flex flex-col gap-1.5">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          buscar()
        }}
      >
        <input className="gw-input w-96" placeholder="Artículo o código (p. ej. «LC-422 negro», «papel A4 80», «129470»)" value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus />
        <button type="submit" className="gw-btn" disabled={buscando}>
          <Search size={14} /> {buscando ? 'Buscando…' : 'Buscar'}
        </button>
        {halladas && (
          <span className="text-[12px] text-[#555]">
            {lineas.length} veces en el periodo{fuera > 0 ? ` · ${fuera} más antiguas fuera (cambia el periodo para verlas)` : ''}
          </span>
        )}
      </form>
      {error && <p className="text-[#c42b1c]">{error}</p>}
      {analisis && (
        <div className="flex flex-col gap-1 border border-[var(--gw-border-light)] bg-[#f3f9f1] p-2">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            {analisis.sugerido != null && (
              <span>
                Precio recomendado: <b className="text-[15px]">{eur(analisis.sugerido)} €</b>
                <span className="text-[12px] text-[#555]">
                  {' '}
                  ({analisis.motivo}
                  {analisis.coste ? ` · ${pct(analisis.sugerido / analisis.coste - 1)} sobre coste` : ''})
                </span>
              </span>
            )}
            {analisis.conCoste && (
              <span>
                <span className="font-mono">{analisis.conCoste.articulo_codigo}</span> {analisis.conCoste.articulo_descripcion} · coste líquido <b>{eur(analisis.coste)}</b>
              </span>
            )}
            {analisis.rango && (
              <span>
                Con tu margen habitual ({Math.round(analisis.objetivo![0] * 100)}
                {analisis.objetivo![1] !== analisis.objetivo![0] ? `–${Math.round(analisis.objetivo![1] * 100)}` : ''} %): <b>{eur(analisis.rango[0])}</b>
                {analisis.rango[1] !== analisis.rango[0] && (
                  <>
                    {' '}
                    – <b>{eur(analisis.rango[1])}</b>
                  </>
                )}
                {analisis.sugerido != null && analisis.sugerido > analisis.rango[1] && (
                  <span className="text-[#127a12]"> · el rival da margen para {eur(analisis.sugerido - analisis.rango[1])} € más por unidad</span>
                )}
              </span>
            )}
            <span>
              Ofipapel lo ganó {analisis.ganadas} de {lineas.length} veces
            </span>
          </div>
          {analisis.aviso && <p className="font-bold text-[#c42b1c]">{analisis.aviso}</p>}
          {!analisis.conCoste && <p className="text-[11px] text-[#9a5b00]">Sin código de Ofipapel enlazado: no se puede calcular el margen. Ponlo en el detalle de la licitación.</p>}
          <table className="gw-grid w-auto bg-white">
            <thead>
              <tr>
                <th>Licitador</th>
                <th className="text-right!">Último precio</th>
                <th>Cuándo</th>
                <th className="text-right!">Mínimo del periodo</th>
                <th className="text-right!">Veces</th>
                <th className="text-right!">Ganadas</th>
                {analisis.coste && <th className="text-right!">Último s/ coste</th>}
              </tr>
            </thead>
            <tbody>
              {analisis.competidores.map((c) => (
                <tr key={c.licitador} className={esOfipapel(c.licitador) ? 'font-bold' : c === analisis.rival ? 'bg-[#fff7e0]' : ''}>
                  <td title={c.licitador}>{corto(c.licitador)}</td>
                  <td className="text-right">{eur(c.ultimo)}</td>
                  <td>{mes(c.fecha)}</td>
                  <td className="text-right">{c.minimo !== c.ultimo ? eur(c.minimo) : ''}</td>
                  <td className="text-right">{c.veces}</td>
                  <td className="text-right">{c.ganadas || ''}</td>
                  {analisis.coste && <td className="text-right">{pct(c.ultimo / analisis.coste - 1)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <span className="text-[11px] text-[#555]">Comprueba que es la misma unidad: Titsa no siempre lo escribe igual y a veces se ofertó el pack de colores.</span>
        </div>
      )}
      {halladas && (
        <div className="max-h-[calc(100vh-520px)] min-h-[160px] overflow-auto border border-[var(--gw-border)]">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>Mes</th>
                <th>Expediente</th>
                <th>Artículo</th>
                <th>Código</th>
                <th className="text-right!">Cant.</th>
                <th className="text-right!">Ofipapel</th>
                <th className="text-right!">Mejor rival</th>
                <th>Ganó</th>
              </tr>
            </thead>
            <tbody>
              {lineas.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-[#555]">
                    {halladas.length ? 'No aparece en este periodo: prueba con «Todo el histórico».' : 'No aparece en ninguna licitación. Prueba con menos palabras o solo la referencia.'}
                  </td>
                </tr>
              )}
              {lineas.map((l) => {
                const ofi = l.ofertas.find((o) => esOfipapel(o.licitador))
                const rival = l.ofertas.filter((o) => !esOfipapel(o.licitador) && o.precio != null).sort((a, b) => Number(a.precio) - Number(b.precio))[0]
                const gan = l.ofertas.filter((o) => o.adjudicada)
                return (
                  <tr key={l.linea_id}>
                    <td>{mes(l.fecha)}</td>
                    <td className="font-mono">{l.expediente}</td>
                    <td>{l.descripcion}</td>
                    <td className="font-mono" title={l.articulo_descripcion ?? ''}>
                      {l.articulo_codigo ?? ''}
                    </td>
                    <td className="text-right">{eur(l.cantidad, 0)}</td>
                    <td className={`text-right ${ofi?.adjudicada ? 'bg-[#eedc82] font-bold' : ''}`}>{eur(ofi?.precio)}</td>
                    <td className={`text-right ${rival?.adjudicada ? 'bg-[#eedc82] font-bold' : ''}`} title={rival?.licitador}>
                      {rival ? `${eur(rival.precio)} ${corto(rival.licitador)}` : ''}
                    </td>
                    <td className={gan.some((o) => esOfipapel(o.licitador)) ? 'font-bold text-[#127a12]' : ''}>{gan.map((o) => corto(o.licitador)).join(', ')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── Preparar oferta ──────────────────────────────────────────────────────────────────────────────────────────────
interface Previo {
  orden: number
  parecido: 'igual' | 'parecido' | null
  descripcion_historico: string | null
  veces: number
  ultima_fecha: string | null
  articulo_codigo: string | null
  articulo_descripcion: string | null
  coste: number | null
  ofertas: { licitador: string; precio: number; fecha: string | null; expediente: string; adjudicada: boolean }[] | null
}
interface FilaOferta extends LineaPedida {
  previo: Previo | null
  codigo: string
  artDesc: string | null
  /** Coste de NUESTRA unidad (la de la ficha). */
  coste: number | null
  /** Cuántas unidades nuestras lleva la unidad de Titsa («caja 100» → 100). Admite «1/8». */
  uds: string
  precio: string
  /** Precio que Rober supone a un competidor donde no hay histórico suyo (licitador → precio). */
  estimados?: Record<string, string>
}

/** Unidades que trae un envase según su texto: «(caja 100)», «Caja 250», «Blister 4», «(Torre 8.uds)», «B/4u.», «c/250u.». Las hojas no cuentan. */
function envaseDelTexto(t: string | null | undefined): number {
  if (!t) return 1
  const m =
    /\b(?:caja|cajas|paquete|paq|pack|bolsa|estuche|blister|envase|torre)\s*(?:de\s*)?(\d+)(?!\s*(?:hojas|h\b|-h))/i.exec(t) ??
    /(\d+)\s*\.?\s*(?:u|uds?|unid(?:ades)?)\b/i.exec(t)
  const n = m ? Number(m[1]) : 1
  return n > 1 ? n : 1
}
/** Unidades nuestras por unidad de Titsa: Titsa «caja 100» y nosotros por unidad → 100; Titsa por unidad y nosotros torre de 8 → 1/8. */
function udsDelTexto(titsa: string, nuestro: string | null | undefined): string {
  const t = envaseDelTexto(titsa)
  const o = envaseDelTexto(nuestro)
  if (t === o) return '1'
  return t % o === 0 ? String(t / o) : `${t}/${o}`
}
/** «100» → 100, «1/8» → 0,125. */
function factorUds(s: string): number {
  const [a, b] = s.replace(',', '.').split('/').map((x) => Number(x.trim()))
  const v = b ? a / b : a
  return Number.isFinite(v) && v > 0 ? v : 1
}
/** Coste de la unidad de Titsa. */
const costeTitsa = (f: FilaOferta) => (f.coste != null ? f.coste * factorUds(f.uds) : null)

/** Precio de partida: un céntimo por debajo del rival más barato la última vez, sin bajar de coste + 5 %; sin rivales, coste + 15 %. */
/** En Preparar oferta solo cuentan los dos rivales de siempre (Rober, 13/12/2026); el resto se queda en el histórico. */
const esRivalPreparar = (l: string) => /FICHEROS|FUNGIBLES/i.test(l)

/** Precio de partida: el último de Ofipapel (Rober, 13/12/2026); si nunca se ofertó, lo de abajo. */
function precioInicial(p: Previo | null, coste: number | null): string {
  const ultimoOfi = p?.ofertas?.find((o) => esOfipapel(o.licitador))
  if (ultimoOfi?.precio != null) return Number(ultimoOfi.precio).toFixed(2)
  const rivales = (p?.ofertas ?? []).filter((o) => esRivalPreparar(o.licitador)).map((o) => Number(o.precio))
  const ofi = p?.ofertas?.find((o) => esOfipapel(o.licitador))
  let v: number | null = null
  if (rivales.length) v = Math.min(...rivales) - 0.01
  if (coste != null) v = v == null ? coste * 1.15 : Math.max(v, coste * 1.05)
  if (v == null && ofi) v = Number(ofi.precio)
  return v == null ? '' : (Math.ceil(v * 100 - 1e-6) / 100).toFixed(2)
}
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
const mesCorto = (f: string | null) => (f ? new Date(`${f}T00:00:00`).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }) : '')

/** Margen sobre coste editable: al escribirlo recalcula el precio; mientras se escribe se respeta lo tecleado. */
function MargenInput({ margen, disabled, etiqueta, onMargen }: { margen: number | null; disabled: boolean; etiqueta: string; onMargen: (m: number) => void }) {
  const [texto, setTexto] = useState<string | null>(null)
  const mostrado = texto ?? (margen != null && Number.isFinite(margen) ? formatGw(margen * 100, 1) : '')
  return (
    <span className="inline-flex items-center gap-0.5">
      <input
        className={`gw-input w-14 py-0 text-right ${margen != null && margen < 0 ? 'font-bold text-[#c42b1c]' : ''}`}
        value={mostrado}
        disabled={disabled}
        inputMode="decimal"
        aria-label={etiqueta}
        title={disabled ? 'Sin coste: pon el código' : 'Escribe el margen y se recalcula el precio'}
        onFocus={() => setTexto(mostrado)}
        onBlur={() => setTexto(null)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onChange={(e) => {
          setTexto(e.target.value)
          const m = Number(e.target.value.replace(',', '.'))
          if (e.target.value.trim() !== '' && Number.isFinite(m)) onMargen(m)
        }}
      />
      %
    </span>
  )
}

/**
 * Sube la lista de precios de Vortal de una licitación nueva y saca, por artículo, lo de otras veces: código de Ofipapel,
 * coste actual, último precio de Ofipapel y de cada competidor (Rober, 13/12/2026). Titsa adjudica el lote entero al
 * total más barato, así que abajo se compara el total con el que tendría cada competidor a sus últimos precios.
 */
// La oferta en preparación se guarda en este navegador para no perderla al recargar o actualizar el ERP (Rober, 13/12/2026).
const CLAVE_BORRADOR = 'erp.licitacion.preparar.v1'
interface Borrador {
  fichero: string
  nombre: string
  excel: string
  filas: FilaOferta[]
}
const aBase64 = (buf: ArrayBuffer) => {
  const b = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer
function leerBorrador(): Borrador | null {
  try {
    const b = JSON.parse(localStorage.getItem(CLAVE_BORRADOR) ?? 'null') as Borrador | null
    return b?.filas?.length ? b : null
  } catch {
    return null
  }
}

function PrepararOferta() {
  const ref = useRef<HTMLInputElement>(null)
  const [borrador] = useState(leerBorrador)
  const [fichero, setFichero] = useState<string | null>(borrador?.fichero ?? null)
  const original = useRef<{ nombre: string; buf: ArrayBuffer } | null>(borrador ? { nombre: borrador.nombre, buf: deBase64(borrador.excel) } : null)
  const [filas, setFilas] = useState<FilaOferta[] | null>(borrador?.filas ?? null)

  // Cada cambio queda guardado al momento.
  useEffect(() => {
    if (!filas || !fichero || !original.current) return
    try {
      const b: Borrador = { fichero, nombre: original.current.nombre, excel: aBase64(original.current.buf), filas }
      localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(b))
    } catch {
      // Sin espacio en el navegador: se sigue trabajando, solo que no se guarda.
    }
  }, [filas, fichero])

  function descartar() {
    if (!window.confirm('¿Descartar esta oferta? Se borran los precios que has puesto.')) return
    localStorage.removeItem(CLAVE_BORRADOR)
    original.current = null
    setFilas(null)
    setFichero(null)
  }
  const [error, setError] = useState<string | null>(null)
  const [leyendo, setLeyendo] = useState(false)

  async function leer(f: File | undefined) {
    if (!f) return
    setLeyendo(true)
    setError(null)
    try {
      const buf = await f.arrayBuffer()
      const lineas = await leerListaPrecios(f.name, buf.slice(0))
      original.current = { nombre: f.name, buf }
      const { data, error: e } = await supabase.rpc('fn_licitacion_preparar', { p: lineas.map((l) => ({ orden: l.orden, descripcion: l.descripcion })) })
      if (e) throw new Error(e.message)
      const previos = new Map(((data ?? []) as Previo[]).map((x) => [x.orden, x]))
      setFichero(f.name.replace(/^[0-9a-f]{8}-/i, ''))
      setFilas(
        lineas.map((l) => {
          const p = previos.get(l.orden) ?? null
          const coste = p?.coste != null ? Number(p.coste) : null
          const uds = udsDelTexto(l.descripcion, p?.articulo_descripcion)
          return {
            ...l,
            previo: p,
            codigo: p?.articulo_codigo ?? '',
            artDesc: p?.articulo_descripcion ?? null,
            coste,
            uds,
            precio: precioInicial(p, coste != null ? coste * factorUds(uds) : null),
          }
        }),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLeyendo(false)
      if (ref.current) ref.current.value = ''
    }
  }

  async function exportar() {
    if (!filas || !original.current) return
    const sinPrecio = filas.filter((f) => num(f.precio) == null)
    if (sinPrecio.some((f) => !f.hueco)) return setError('Este Excel no tiene la columna «Price per Unit»: no lo puedo rellenar.')
    if (
      sinPrecio.length &&
      !window.confirm(`${sinPrecio.length} artículo(s) sin precio (${sinPrecio.map((f) => f.orden).join(', ')}). Se quedarán en blanco. ¿Descargar igual?`)
    )
      return
    try {
      const blob = await rellenarListaPrecios(
        original.current.buf,
        filas.flatMap((f) => (num(f.precio) != null && f.hueco ? [{ hueco: f.hueco, precio: num(f.precio)! }] : [])),
      )
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = original.current.nombre.replace(/^[0-9a-f]{8}-/i, '')
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const cambiar = (orden: number, cambio: Partial<FilaOferta>) => setFilas((fs) => (fs ?? []).map((x) => (x.orden === orden ? { ...x, ...cambio } : x)))

  // Margen de nuestra última oferta (Rober, 26/12/2026): la licitación no guardaba el coste; se toma el coste líquido de la
  // venta de ese artículo más cercana a esa fecha.
  const [costeHist, setCosteHist] = useState<Map<string, { coste: number; fecha: string | null }>>(new Map())
  const clavesHist = useMemo(() => {
    const s = new Set<string>()
    for (const f of filas ?? []) {
      const o = f.previo?.ofertas?.find((x) => esOfipapel(x.licitador))
      if (o?.fecha && f.previo?.articulo_codigo) s.add(`${f.previo.articulo_codigo}|${o.fecha.slice(0, 10)}`)
    }
    return [...s].sort().join(';')
  }, [filas])
  useEffect(() => {
    if (!clavesHist) return
    const p = clavesHist.split(';').map((k) => ({ a: k.split('|')[0], f: k.split('|')[1] }))
    void supabase.rpc('fn_licitacion_coste_en_fecha', { p }).then(({ data }) => {
      const m = new Map<string, { coste: number; fecha: string | null }>()
      for (const r of (data ?? []) as { articulo: string; fecha: string; coste: number | null; coste_fecha: string | null }[])
        if (r.coste != null) m.set(`${r.articulo}|${r.fecha}`, { coste: Number(r.coste), fecha: r.coste_fecha })
      setCosteHist(m)
    })
  }, [clavesHist])

  async function cambiarCodigo(f: FilaOferta, valor: string) {
    const codigo = valor.trim()
    if (codigo === (f.codigo ?? '')) return
    if (!codigo) return cambiar(f.orden, { codigo: '', artDesc: null, coste: null })
    const { data } = await supabase.from('articulo').select('descripcion, coste_neto, precio_liquidado').eq('codigo_interno', codigo).maybeSingle()
    const coste = costeLiquido(data)
    const uds = udsDelTexto(f.descripcion, data?.descripcion)
    cambiar(f.orden, {
      codigo,
      artDesc: data?.descripcion ?? 'No existe ese código',
      coste,
      uds,
      precio: f.precio || precioInicial(f.previo, coste != null ? coste * factorUds(uds) : null),
    })
  }

  /** Al cambiar las unidades por caja se mantiene el margen: el precio escala en la misma proporción. */
  function cambiarUds(f: FilaOferta, uds: string) {
    const antes = factorUds(f.uds)
    const despues = factorUds(uds)
    const p = num(f.precio)
    cambiar(f.orden, { uds, precio: p != null && antes !== despues ? (Math.round(((p * despues) / antes) * 100) / 100).toFixed(2) : f.precio })
  }

  // Competidores que salen en alguna línea, del que más aparece al que menos.
  const competidores = useMemo(() => {
    const n = new Map<string, number>()
    // Los dos de siempre salen aunque no tengan precio en ningún artículo, para poder poner uno a mano.
    for (const l of ['FICHEROS S.L.U', 'Fungibles 7 Islas, S.L.']) n.set(l, 0)
    for (const f of filas ?? []) for (const o of f.previo?.ofertas ?? []) if (esRivalPreparar(o.licitador)) n.set(o.licitador, (n.get(o.licitador) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).map(([l]) => l)
  }, [filas])

  const totales = useMemo(() => {
    let tuyo = 0
    let coste = 0
    let sinPrecio = 0
    let sinCoste = 0
    for (const f of filas ?? []) {
      const q = Number(f.cantidad ?? 0)
      const p = num(f.precio)
      if (p == null) sinPrecio++
      else tuyo += p * q
      const c = costeTitsa(f)
      if (c == null) sinCoste++
      else coste += c * q
    }
    // Cada competidor a su último precio; donde no hay dato, se supone tu precio (no se sabe).
    // Cada competidor solo se compara en los artículos de los que hay precio suyo: del resto no se sabe nada.
    const rivales = competidores.map((c) => {
      let suyo = 0
      let mio = 0
      let conDato = 0
      let estimados = 0
      for (const f of filas ?? []) {
        const q = Number(f.cantidad ?? 0)
        const o = f.previo?.ofertas?.find((x) => x.licitador === c)
        const est = o ? null : num(f.estimados?.[c] ?? '')
        if (!o && est == null) continue
        suyo += (o ? Number(o.precio) : est!) * q
        mio += (num(f.precio) ?? 0) * q
        conDato++
        if (!o) estimados++
      }
      return { c, suyo, mio, conDato, estimados }
    })
    return { tuyo, coste, sinPrecio, sinCoste, rivales }
  }, [filas, competidores])

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input ref={ref} type="file" accept=".xlsx" hidden onChange={(e) => leer(e.target.files?.[0])} />
        <button type="button" className="gw-btn" onClick={() => ref.current?.click()} disabled={leyendo}>
          <FileSpreadsheet size={14} /> {leyendo ? 'Leyendo…' : 'Subir Excel de la licitación nueva'}
        </button>
        {filas && (
          <button type="button" className="gw-btn" onClick={exportar} title="El mismo Excel que bajaste de Vortal, con «Price per Unit» relleno, listo para subirlo">
            <Download size={14} /> Descargar Excel para Vortal
          </button>
        )}
        {fichero && (
          <span className="text-[12px] text-[#555]">
            {fichero} · {filas?.length} artículos · {filas?.filter((f) => f.previo?.parecido).length} con histórico
            <span className="text-[#127a12]"> · se guarda solo</span>
          </span>
        )}
        {filas && (
          <button type="button" className="gw-btn" onClick={descartar} title="Borra esta oferta para empezar otra">
            <Trash2 size={14} /> Descartar
          </button>
        )}
      </div>
      {error && (
        <p className="text-[#c42b1c]" role="alert">
          {error}
        </p>
      )}
      {!filas && !error && (
        <p className="text-[#555]">
          Sube la lista de precios que descargas de Vortal para ofertar («…_PriceList.xlsx»). Saldrá cada artículo con su código, el coste actual y los
          últimos precios de Ofipapel y de la competencia.
        </p>
      )}
      {filas && (
        <div className="max-h-[calc(100vh-330px)] min-h-[160px] overflow-auto border border-[var(--gw-border)]">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>#</th>
                <th>Artículo (Titsa)</th>
                <th className="text-right!">Cant.</th>
                <th title="Código de Ofipapel la última vez. Si está mal o falta, escríbelo y pulsa Tab">Código</th>
                <th>Artículo Ofipapel</th>
                <th className="text-right!" title="Cuántas unidades nuestras lleva la unidad que pide Titsa: «caja 100» → 100. Admite 1/8 si nuestra unidad es un pack de 8">
                  Uds/ud
                </th>
                <th className="text-right!" title="Coste líquido de la unidad de Titsa (coste de nuestra unidad × Uds/ud)">Coste</th>
                <th className="text-right!">Último Ofipapel</th>
                {competidores.map((c) => (
                  <th key={c} className="text-right!" title={c}>
                    {corto(c)}
                  </th>
                ))}
                <th className="text-right!">Tu precio</th>
                <th className="text-right!" title="Margen sobre el coste">Margen</th>
                <th className="text-right!">Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const p = f.previo
                const ofi = p?.ofertas?.find((o) => esOfipapel(o.licitador))
                const precio = num(f.precio)
                const ct = costeTitsa(f)
                const margen = precio != null && ct ? precio / ct - 1 : null
                const minRival = Math.min(...(p?.ofertas ?? []).filter((o) => esRivalPreparar(o.licitador)).map((o) => Number(o.precio)))
                return (
                  <tr key={f.orden}>
                    <td className="text-[#555]">{f.orden}</td>
                    <td title={[f.notas, p?.descripcion_historico && p.parecido === 'parecido' ? `Parecido a: ${p.descripcion_historico}` : null].filter(Boolean).join('\n')}>
                      {f.descripcion}
                      {p?.parecido === 'parecido' && <span className="ml-1 text-[11px] text-[#9a5b00]">(parecido)</span>}
                      {!p?.parecido && <span className="ml-1 text-[11px] text-[#555]">(nuevo)</span>}
                    </td>
                    <td className="text-right">{eur(f.cantidad, 0)}</td>
                    <td>
                      <input
                        key={`${f.orden}-${f.codigo}`}
                        className="gw-input w-24 py-0 font-mono"
                        defaultValue={f.codigo}
                        onBlur={(e) => cambiarCodigo(f, e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        aria-label={`Código de ${f.descripcion}`}
                      />
                    </td>
                    <td className="max-w-[220px] truncate text-[12px]" title={f.artDesc ?? ''}>
                      {f.artDesc ?? ''}
                    </td>
                    <td className="text-right">
                      <input
                        className={`gw-input w-12 py-0 text-right ${factorUds(f.uds) !== 1 ? 'font-bold' : ''}`}
                        value={f.uds}
                        onChange={(e) => cambiarUds(f, e.target.value)}
                        inputMode="decimal"
                        aria-label={`Unidades por unidad de Titsa de ${f.descripcion}`}
                      />
                    </td>
                    <td className="text-right" title={ct != null && factorUds(f.uds) !== 1 ? `${eur(f.coste, 3)} × ${f.uds}` : ''}>
                      {eur(ct, 3)}
                    </td>
                    <td className={`text-right ${ofi?.adjudicada ? 'bg-[#eedc82]' : ''}`} title={ofi ? `${ofi.expediente}${ofi.adjudicada ? ' · ganada' : ''}` : ''}>
                      {ofi ? (
                        <>
                          {eur(ofi.precio)} <span className="text-[11px] text-[#555]">{mesCorto(ofi.fecha)}</span>
                          {(() => {
                            const h = ofi.fecha && p?.articulo_codigo ? costeHist.get(`${p.articulo_codigo}|${ofi.fecha.slice(0, 10)}`) : undefined
                            if (!h || !h.coste) return null
                            const m = Number(ofi.precio) / (h.coste * factorUds(f.uds)) - 1
                            return (
                              <span
                                className={`block text-[11px] ${m < 0 ? 'font-bold text-[#c42b1c]' : 'text-[#127a12]'}`}
                                title={`Margen de entonces: coste líquido ${eur(h.coste, 3)}${factorUds(f.uds) !== 1 ? ` × ${f.uds}` : ''} (venta del ${h.fecha ?? '?'})`}
                              >
                                {pct(m)}
                              </span>
                            )
                          })()}
                        </>
                      ) : (
                        ''
                      )}
                    </td>
                    {competidores.map((c) => {
                      const o = p?.ofertas?.find((x) => x.licitador === c)
                      return (
                        <td
                          key={c}
                          className={`text-right ${o?.adjudicada ? 'bg-[#eedc82]' : ''} ${o && Number(o.precio) === minRival ? 'font-bold' : ''}`}
                          title={o ? `${o.expediente}${o.adjudicada ? ' · ganada' : ''}` : ''}
                        >
                          {o ? (
                            <>
                              {eur(o.precio)} <span className="text-[11px] font-normal text-[#555]">{mesCorto(o.fecha)}</span>
                            </>
                          ) : (
                            <input
                              className="gw-input w-16 bg-[#fffbe6] py-0 text-right italic"
                              value={f.estimados?.[c] ?? ''}
                              placeholder="—"
                              inputMode="decimal"
                              title={`Sin histórico de ${c}: pon el precio que crees que pondrá`}
                              aria-label={`Precio estimado de ${c} para ${f.descripcion}`}
                              onChange={(e) => cambiar(f.orden, { estimados: { ...f.estimados, [c]: e.target.value } })}
                            />
                          )}
                        </td>
                      )
                    })}
                    <td className="text-right">
                      <input
                        className="gw-input w-20 py-0 text-right"
                        value={f.precio}
                        onChange={(e) => cambiar(f.orden, { precio: e.target.value })}
                        inputMode="decimal"
                        aria-label={`Precio de ${f.descripcion}`}
                      />
                    </td>
                    <td className="text-right">
                      <MargenInput
                        margen={margen}
                        disabled={!ct}
                        etiqueta={`Margen de ${f.descripcion}`}
                        onMargen={(m) => ct && cambiar(f.orden, { precio: (Math.round(ct * (1 + m / 100) * 100) / 100).toFixed(2) })}
                      />
                    </td>
                    <td className="text-right">{precio != null ? eur(precio * Number(f.cantidad ?? 0)) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {filas && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border border-[var(--gw-border-light)] bg-[#f3f9f1] p-2">
          <span>
            Tu total: <b className="text-[15px]">{eur(totales.tuyo)} €</b>
            {totales.coste > 0 && (
              <span className="text-[12px] text-[#555]">
                {' '}
                · coste {eur(totales.coste)} € · margen {eur(totales.tuyo - totales.coste)} € ({pct(totales.tuyo / totales.coste - 1)})
              </span>
            )}
          </span>
          {totales.rivales.map((r) => {
            const dif = r.suyo - r.mio
            return (
              <span key={r.c} title={`Solo los ${r.conDato} artículos con precio de ${r.c}: ellos ${eur(r.suyo)} €, tú ${eur(r.mio)} €`}>
                {corto(r.c)}{' '}
                <span className="text-[12px] text-[#555]">
                  (en {r.conDato} de {filas.length} artículos{r.estimados ? `, ${r.estimados} puestos por ti` : ''})
                </span>: ellos <b>{eur(r.suyo)}</b> · tú{' '}
                <b>{eur(r.mio)}</b>{' '}
                <span className={dif > 0 ? 'text-[#127a12]' : 'font-bold text-[#c42b1c]'}>
                  ({dif > 0 ? `ganas por ${eur(dif)}` : `pierdes por ${eur(-dif)}`})
                </span>
              </span>
            )
          })}
          {(totales.sinPrecio > 0 || totales.sinCoste > 0) && (
            <span className="w-full text-[12px] text-[#9a5b00]">
              {totales.sinPrecio > 0 && `${totales.sinPrecio} artículo(s) sin precio. `}
              {totales.sinCoste > 0 && `${totales.sinCoste} sin coste (pon el código).`}
            </span>
          )}
          <span className="w-full text-[11px] text-[#555]">
            Titsa adjudica el lote entero al total más barato. Cada competidor se compara solo en los artículos de los que hay precio suyo (su último);
            en los demás no se sabe qué pondrá, así que la ventaja real depende también de esos. En amarillo, lo que se ganó aquella vez.
          </span>
        </div>
      )}
    </div>
  )
}
