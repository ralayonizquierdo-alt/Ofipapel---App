import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileUp, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { formatGw } from '../../../components/gw'
import { leerFicheroLicitaciones, type LicitacionLeida, type Seccion } from '../../../lib/licitacionVortal'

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

interface Resumen {
  id: number
  expediente: string
  fecha: string | null
  seccion: Seccion
  departamento: string | null
  fichero: string | null
  origen: string
  lineas: number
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
  licitacion_oferta: Oferta[]
  licitacion?: { expediente: string; fecha: string | null; seccion: Seccion }
}

export function LicitacionesPage() {
  const [modo, setModo] = useState<'lista' | 'articulo'>('lista')
  const [seccion, setSeccion] = useState<Seccion | ''>('')
  const [lista, setLista] = useState<Resumen[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [filtro, setFiltro] = useState('')
  const [subida, setSubida] = useState<LicitacionLeida[] | null>(null)

  const cargar = useCallback(async () => {
    setError(null)
    const todas: Resumen[] = []
    for (let desde = 0; ; desde += 1000) {
      const { data, error: e } = await supabase
        .from('v_licitacion_resumen')
        .select('id, expediente, fecha, seccion, departamento, fichero, origen, lineas, licitadores')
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
    return (lista ?? []).filter(
      (l) => (!seccion || l.seccion === seccion) && (!q || `${l.expediente} ${l.departamento ?? ''}`.toLowerCase().includes(q)),
    )
  }, [lista, seccion, filtro])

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
              ['lista', 'Licitaciones'],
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
        <SubirExcel onLeido={setSubida} onError={setError} />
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
                </tr>
              </thead>
              <tbody>
                {lista && filas.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-[#555]">
                      Todavía no hay licitaciones. Sube los Excel de Vortal (o la comparativa antigua) con «Subir Excel».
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
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {sel != null && <Detalle id={sel} resumen={lista?.find((l) => l.id === sel) ?? null} onBorrada={() => (setSel(null), cargar())} />}
        </>
      ) : (
        <BuscarArticulo seccion={seccion} />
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
              seccion: secciones[l.expediente!],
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

/** Artículos de una licitación con el precio de cada licitador; en amarillo el adjudicado. */
function Detalle({ id, resumen, onBorrada }: { id: number; resumen: Resumen | null; onBorrada: () => void }) {
  const [lineas, setLineas] = useState<Linea[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setLineas(null)
    supabase
      .from('licitacion_linea')
      .select('id, orden, descripcion, unidad, cantidad, precio_minimo, licitacion_oferta(licitador, precio, total, adjudicada)')
      .eq('licitacion_id', id)
      .order('orden')
      .then(({ data, error: e }) => (e ? setError(e.message) : setLineas((data ?? []) as Linea[])))
  }, [id])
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

  return (
    <div className="flex flex-col gap-1 border border-[var(--gw-border-light)] bg-white p-2">
      <div className="flex items-center gap-2">
        <b className="font-mono">{resumen?.expediente}</b>
        <span className="text-[12px] text-[#555]">
          {nombreSeccion(resumen?.seccion ?? null)} · {resumen?.departamento ?? ''} · {resumen?.fichero ?? ''}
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
                return (
                  <tr key={l.id}>
                    <td>{l.descripcion}</td>
                    <td className="text-right">{eur(l.cantidad, 0)}</td>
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
        </div>
      )}
    </div>
  )
}

/** Histórico de un artículo y precio recomendado para la próxima oferta. */
function BuscarArticulo({ seccion }: { seccion: Seccion | '' }) {
  const [texto, setTexto] = useState('')
  const [lineas, setLineas] = useState<Linea[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)

  async function buscar() {
    const palabras = texto
      .trim()
      .split(/\s+/)
      .filter((p) => p.length >= 2)
      .map((p) => p.replace(/[%_,()]/g, ''))
    if (!palabras.length) return
    setBuscando(true)
    setError(null)
    let q = supabase
      .from('licitacion_linea')
      .select(
        'id, orden, descripcion, unidad, cantidad, precio_minimo, licitacion_oferta(licitador, precio, total, adjudicada), licitacion!inner(expediente, fecha, seccion)',
      )
    for (const p of palabras) q = q.ilike('descripcion', `%${p}%`)
    if (seccion) q = q.eq('licitacion.seccion', seccion)
    const { data, error: e } = await q.order('id', { ascending: false }).limit(300)
    setBuscando(false)
    if (e) return setError(e.message)
    const filas = ((data ?? []) as unknown as Linea[]).sort(
      (a, b) => (b.licitacion?.fecha ?? '').localeCompare(a.licitacion?.fecha ?? '') || b.id - a.id,
    )
    setLineas(filas)
  }

  // Precio recomendado: un céntimo por debajo del mejor precio de la competencia en la licitación más reciente.
  const recomendacion = useMemo(() => {
    if (!lineas?.length) return null
    const rivales = lineas
      .map((l) => ({ l, o: l.licitacion_oferta.filter((o) => !esOfipapel(o.licitador) && o.precio != null).sort((a, b) => Number(a.precio) - Number(b.precio))[0] }))
      .filter((x) => x.o)
    if (!rivales.length) return null
    const ultimo = rivales[0]
    const haceUnAno = new Date()
    haceUnAno.setFullYear(haceUnAno.getFullYear() - 1)
    const recientes = rivales.filter((x) => x.l.licitacion?.fecha && new Date(x.l.licitacion.fecha) >= haceUnAno)
    const minimo = (recientes.length ? recientes : rivales).reduce((m, x) => (Number(x.o.precio) < Number(m.o.precio) ? x : m))
    const ganadas = lineas.filter((l) => l.licitacion_oferta.some((o) => esOfipapel(o.licitador) && o.adjudicada)).length
    return { ultimo, minimo, ganadas, deAnio: recientes.length > 0, sugerido: Math.max(0, Math.round((Number(ultimo.o.precio) - 0.01) * 100) / 100) }
  }, [lineas])

  return (
    <div className="flex flex-col gap-1.5">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          buscar()
        }}
      >
        <input className="gw-input w-96" placeholder="Artículo (p. ej. «LC-3213 negro», «papel A4 80»)" value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus />
        <button type="submit" className="gw-btn" disabled={buscando}>
          <Search size={14} /> {buscando ? 'Buscando…' : 'Buscar'}
        </button>
        {lineas && <span className="text-[12px] text-[#555]">{lineas.length} veces en licitaciones{lineas.length === 300 ? ' (las 300 últimas)' : ''}</span>}
      </form>
      {error && <p className="text-[#c42b1c]">{error}</p>}
      {recomendacion && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 border border-[var(--gw-border-light)] bg-[#f3f9f1] p-2">
          <span>
            Precio recomendado: <b className="text-[15px]">{eur(recomendacion.sugerido)} €</b>
            <span className="text-[12px] text-[#555]"> (un céntimo por debajo del mejor rival de la última vez)</span>
          </span>
          <span>
            Última vez ({mes(recomendacion.ultimo.l.licitacion?.fecha ?? null)}): mejor rival <b>{eur(recomendacion.ultimo.o.precio)}</b> {corto(recomendacion.ultimo.o.licitador)}
          </span>
          <span>
            Más barato de la competencia {recomendacion.deAnio ? 'en el último año' : 'de siempre'}: <b>{eur(recomendacion.minimo.o.precio)}</b>{' '}
            {corto(recomendacion.minimo.o.licitador)} ({mes(recomendacion.minimo.l.licitacion?.fecha ?? null)})
          </span>
          <span>
            Ofipapel lo ganó {recomendacion.ganadas} de {lineas?.length} veces
          </span>
          <span className="w-full text-[11px] text-[#555]">
            Comprueba que es el mismo artículo y la misma unidad: la búsqueda es por texto y Titsa no siempre lo escribe igual.
          </span>
        </div>
      )}
      {lineas && (
        <div className="max-h-[calc(100vh-420px)] min-h-[160px] overflow-auto border border-[var(--gw-border)]">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>Mes</th>
                <th>Expediente</th>
                <th>Artículo</th>
                <th className="text-right!">Cant.</th>
                <th className="text-right!">Ofipapel</th>
                <th className="text-right!">Mejor rival</th>
                <th>Ganó</th>
              </tr>
            </thead>
            <tbody>
              {lineas.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-[#555]">
                    No aparece en ninguna licitación. Prueba con menos palabras o solo la referencia.
                  </td>
                </tr>
              )}
              {lineas.map((l) => {
                const ofi = l.licitacion_oferta.find((o) => esOfipapel(o.licitador))
                const rival = l.licitacion_oferta.filter((o) => !esOfipapel(o.licitador) && o.precio != null).sort((a, b) => Number(a.precio) - Number(b.precio))[0]
                const gan = l.licitacion_oferta.filter((o) => o.adjudicada)
                return (
                  <tr key={l.id}>
                    <td>{mes(l.licitacion?.fecha ?? null)}</td>
                    <td className="font-mono">{l.licitacion?.expediente}</td>
                    <td>{l.descripcion}</td>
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
