import { Fragment, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { Download, Plus, RefreshCw, Save, Trash2, Upload, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { formatGw } from '../../../components/gw'
import { descargarHojaExcel, descargarLibroExcel, leerExcelConLibreria } from '../../../lib/excelGeminiswin'

/**
 * Ventas → Acuerdos de precios (Rober, 26-27/12/2026). Los acuerdos se hacen y se aplican en GeminisWin (Almacén →
 * Modificación de precios) y llegan aquí con el espejo; GeminisWin sigue mandando. Esta pantalla avisa de lo que GeminisWin
 * no avisa: cuándo vence cada acuerdo y qué artículos han subido de coste o dejan poco margen. Además guarda lo que
 * GeminisWin no guarda: a qué clientes o tipos de cliente se aplica, qué acuerdo lo sustituye y notas.
 */

interface ClienteAc {
  cliente: string | null
  tipo: string | null
  nombre: string | null
  origen?: string
}
interface Acuerdo {
  codigo: string
  /** Hecho en el ERP (subiendo un Excel), no copiado de GeminisWin. */
  propio?: boolean
  concepto: string | null
  fecha: string | null
  fecha_desde: string | null
  fecha_hasta: string | null
  dias: number | null
  tarifa: string | null
  observaciones: string | null
  articulos: number
  margen_acuerdo: number | null
  margen_hoy: number | null
  subidas: number
  perdidas: number
  margen_bajo: number
  bajas: number
  sustituido_por: string | null
  sustituto: string | null
  notas: string | null
  clientes: ClienteAc[]
}
interface Parametros {
  dias_aviso: number
  subida_coste_pct: number
  margen_minimo_pct: number
}
interface Linea {
  articulo: string
  descripcion: string | null
  precio: number | null
  coste_acuerdo: number | null
  coste_hoy: number | null
  de_baja: boolean
  cantidad: number | null
  /** Añadido desde el ERP: todavía no está en el acuerdo de GeminisWin (entra al importar el «Excel para GeminisWin»). */
  anadido?: boolean
  /** Está en GeminisWin, pero con el precio corregido desde el ERP (entra al importar el «Excel para GeminisWin»). */
  corregido?: boolean
  /** false: el código de la línea de GeminisWin no es un artículo (p. ej. «,77224A»). No va en los Excel. */
  existe?: boolean
  /** Acuerdo del que sale la línea (al juntar dos acuerdos). */
  acuerdo?: string
  /** Unidades de la unidad de venta (paquete de 50 hojas = 50). Coste y tarifas ya vienen multiplicados por ellas. */
  unidades?: number | null
  /** Precio de hoy del artículo en las tarifas 1, 2, 3 y 6. */
  tarifas: Record<string, number> | null
}
const TARIFAS = ['1', '2', '3', '6']

const eur = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(Number(n)) ? '' : formatGw(Number(n), d))
const pct = (n: number | null | undefined) => (n == null || !Number.isFinite(Number(n)) ? '' : `${formatGw(Number(n) * 100, 1)} %`)
const fecha = (f: string | null) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '')
const ROJO = '#c42b1c'
const NARANJA = '#b35c00'
const VERDE = '#127a12'

function estado(a: Acuerdo, p: Parametros): { t: string; c: string; orden: number } {
  if (a.sustituido_por) return { t: `Renovado: ${a.sustituto ?? a.sustituido_por}`, c: '#555', orden: 3 }
  if (a.dias == null) return { t: 'Sin fecha de fin', c: '#555', orden: 2 }
  if (a.dias < 0) return { t: `Vencido hace ${-a.dias} días`, c: ROJO, orden: 0 }
  if (a.dias <= p.dias_aviso) return { t: a.dias === 0 ? 'Vence hoy' : `Vence en ${a.dias} días`, c: NARANJA, orden: 1 }
  return { t: `Vigente (${a.dias} días)`, c: VERDE, orden: 2 }
}

export function AcuerdosPreciosPage() {
  const [datos, setDatos] = useState<{ parametros: Parametros; acuerdos: Acuerdo[] } | null>(null)
  const [todos, setTodos] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [verPar, setVerPar] = useState(false)
  const [subir, setSubir] = useState(false)

  const cargar = useCallback(() => {
    setError(null)
    void supabase.rpc('fn_acuerdos_precios_lista', { p_todos: todos }).then(({ data, error: e }) => {
      if (e) return setError(e.message)
      setDatos(data as { parametros: Parametros; acuerdos: Acuerdo[] })
    })
  }, [todos])
  useEffect(() => cargar(), [cargar])

  const par = datos?.parametros ?? { dias_aviso: 30, subida_coste_pct: 5, margen_minimo_pct: 10 }
  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return (datos?.acuerdos ?? [])
      .filter((a) => todos || (a.dias ?? 0) >= 0 || !a.sustituido_por)
      .filter(
        (a) =>
          !q ||
          [a.codigo, a.concepto, a.observaciones, a.notas, ...a.clientes.map((c) => `${c.cliente ?? c.tipo} ${c.nombre ?? ''}`)]
            .join(' ')
            .toLowerCase()
            .includes(q),
      )
      .sort((x, y) => estado(x, par).orden - estado(y, par).orden || (x.dias ?? 99999) - (y.dias ?? 99999))
  }, [datos, buscar, todos, par])

  const avisos = useMemo(() => {
    const vig = (datos?.acuerdos ?? []).filter((a) => !a.sustituido_por && (a.dias ?? 0) >= 0)
    return {
      vencen: vig.filter((a) => (a.dias ?? 99999) <= par.dias_aviso).length,
      vencidos: (datos?.acuerdos ?? []).filter((a) => !a.sustituido_por && (a.dias ?? 0) < 0).length,
      perdidas: vig.reduce((s, a) => s + a.perdidas, 0),
      sinClientes: vig.filter((a) => a.clientes.length === 0).length,
    }
  }, [datos, par])

  return (
    <div className="flex h-full flex-col gap-2 overflow-auto p-2 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[15px]">Acuerdos de precios</b>
        <span className="text-[#555]">Los acuerdos se hacen en GeminisWin (Almacén → Modificación de precios); aquí se vigilan.</span>
        <span className="flex-1" />
        <input className="gw-input w-56!" placeholder="Buscar acuerdo, cliente, código…" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar" />
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Ver también los antiguos
        </label>
        <button type="button" className="gw-btn" onClick={() => setSubir((v) => !v)} title="Crear un acuerdo nuevo desde un Excel con código y precio (p. ej. la tarifa revisada con el cliente)">
          <Upload size={13} /> Subir Excel como acuerdo nuevo
        </button>
        <button type="button" className="gw-btn" onClick={() => setVerPar((v) => !v)}>
          Avisos…
        </button>
        <button type="button" className="gw-btn" onClick={cargar} title="Volver a cargar">
          <RefreshCw size={13} />
        </button>
      </div>
      {abierto && (
        <div>
          <button type="button" className="gw-btn font-bold" onClick={() => setAbierto(null)} title="Cerrar este acuerdo y volver a la lista de todos">
            ← Volver a todos los acuerdos
          </button>
        </div>
      )}

      {subir && datos && (
        <SubirAcuerdo
          acuerdos={datos.acuerdos}
          onCreado={(cod) => {
            setSubir(false)
            setAbierto(cod)
            cargar()
          }}
        />
      )}
      {verPar && <EditarParametros par={par} onGuardado={() => (setVerPar(false), cargar())} />}

      {datos && (
        <div className="flex flex-wrap gap-3 text-[12.5px]">
          <span style={{ color: avisos.vencidos ? ROJO : '#555' }}>● {avisos.vencidos} vencido(s) sin renovar</span>
          <span style={{ color: avisos.vencen ? NARANJA : '#555' }}>
            ● {avisos.vencen} vence(n) en {par.dias_aviso} días o menos
          </span>
          <span style={{ color: avisos.perdidas ? ROJO : '#555' }}>● {avisos.perdidas} artículo(s) por debajo del coste de hoy</span>
          <span style={{ color: avisos.sinClientes ? NARANJA : '#555' }}>● {avisos.sinClientes} acuerdo(s) sin clientes apuntados</span>
        </div>
      )}
      {error && <div className="border border-[#e0a0a0] bg-[#fdecea] px-2 py-1 text-[#c42b1c]">{error}</div>}
      {!datos && !error && <div className="text-[#555]">Cargando…</div>}

      {datos && (
        <div className="overflow-auto border border-[var(--gw-border)]">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>Estado</th>
                <th>Acuerdo</th>
                <th>Clientes</th>
                <th title="Tarifa en la que se copian los precios al cliente">Tarifa</th>
                <th>Hasta</th>
                <th className="text-right!">Art.</th>
                <th className="text-right!" title="Margen sobre el coste (como en GeminisWin) con el coste líquido del día del acuerdo">Margen acuerdo</th>
                <th className="text-right!" title="Margen sobre el coste (como en GeminisWin) con el coste líquido de hoy">Margen hoy</th>
                <th className="text-right!" title={`Artículos cuyo coste ha subido más de un ${par.subida_coste_pct} % desde el acuerdo`}>
                  Suben
                </th>
                <th className="text-right!" title={`Margen por debajo del ${par.margen_minimo_pct} %`}>
                  M. bajo
                </th>
                <th className="text-right!" title="Precio por debajo del coste de hoy">
                  Pérdida
                </th>
              </tr>
            </thead>
            <tbody>
              {(abierto ? lista.filter((x) => x.codigo === abierto) : lista).map((a) => {
                const e = estado(a, par)
                const caida = a.margen_acuerdo != null && a.margen_hoy != null ? a.margen_hoy - a.margen_acuerdo : null
                return (
                  <Fragment key={a.codigo}>
                    <tr className={`cursor-pointer ${abierto === a.codigo ? 'bg-[#dce8f8]' : ''}`} onClick={() => setAbierto(abierto === a.codigo ? null : a.codigo)}>
                      <td style={{ color: e.c }} className="whitespace-nowrap font-bold">
                        {e.t}
                      </td>
                      <td title={[a.codigo, a.observaciones, a.notas].filter(Boolean).join('\n')}>
                        {a.concepto} <span className="text-[11px] text-[#777]">{a.codigo.replace(/^0+/, '')}</span>
                        {a.propio && <span className="ml-1 text-[11px] text-[#1f5fa8]">(hecho en el ERP, falta crearlo en GeminisWin)</span>}
                      </td>
                      <td className="max-w-[260px] truncate" title={a.clientes.map((c) => `${c.cliente ?? c.tipo} ${c.nombre ?? ''}`).join('\n')}>
                        {a.clientes.length === 0 ? (
                          <span className="text-[#b35c00]">sin apuntar</span>
                        ) : (
                          a.clientes.map((c) => (c.tipo ? `▸${c.nombre ?? c.tipo}` : (c.nombre ?? c.cliente))).join(', ')
                        )}
                      </td>
                      <td>{a.tarifa != null ? `T-${a.tarifa}` : 'General'}</td>
                      <td className="whitespace-nowrap">{fecha(a.fecha_hasta)}</td>
                      <td className="text-right">{a.articulos}</td>
                      <td className="text-right">{pct(a.margen_acuerdo)}</td>
                      <td className="text-right" style={{ color: caida != null && caida < -0.02 ? ROJO : undefined }} title={caida != null ? `${caida >= 0 ? '+' : ''}${formatGw(caida * 100, 1)} puntos` : ''}>
                        {pct(a.margen_hoy)}
                      </td>
                      <td className="text-right" style={{ color: a.subidas ? NARANJA : '#999' }}>
                        {a.subidas || ''}
                      </td>
                      <td className="text-right" style={{ color: a.margen_bajo ? NARANJA : '#999' }}>
                        {a.margen_bajo || ''}
                      </td>
                      <td className="text-right font-bold" style={{ color: a.perdidas ? ROJO : '#999' }}>
                        {a.perdidas || ''}
                      </td>
                    </tr>
                    {abierto === a.codigo && (
                      <tr>
                        <td colSpan={11} className="bg-[#f6f8fb] p-2">
                          <Detalle a={a} par={par} acuerdos={datos.acuerdos} onGuardado={cargar} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {lista.length === 0 && (
                <tr>
                  <td colSpan={11} className="text-center text-[#555]">
                    No hay acuerdos.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function EditarParametros({ par, onGuardado }: { par: Parametros; onGuardado: () => void }) {
  const [d, setD] = useState(String(par.dias_aviso))
  const [s, setS] = useState(String(par.subida_coste_pct))
  const [m, setM] = useState(String(par.margen_minimo_pct))
  const guardar = async () => {
    const { error } = await supabase.rpc('fn_acuerdo_precio_parametros', { p_dias: Number(d), p_subida: Number(s.replace(',', '.')), p_margen: Number(m.replace(',', '.')) })
    if (error) return alert(error.message)
    onGuardado()
  }
  return (
    <div className="flex flex-wrap items-center gap-3 border border-[var(--gw-border)] bg-[#f6f8fb] px-2 py-1">
      <label>
        Avisar cuando falten <input className="gw-input w-12! text-right" value={d} onChange={(e) => setD(e.target.value)} /> días
      </label>
      <label>
        · Subida de coste a partir del <input className="gw-input w-12! text-right" value={s} onChange={(e) => setS(e.target.value)} /> %
      </label>
      <label>
        · Margen mínimo <input className="gw-input w-12! text-right" value={m} onChange={(e) => setM(e.target.value)} /> %
      </label>
      <button type="button" className="gw-btn" onClick={() => void guardar()}>
        <Save size={13} /> Guardar
      </button>
    </div>
  )
}

type Filtro = 'todos' | 'avisos' | 'perdidas' | 'top'
interface Peso {
  top: number
  clientes: number
  total: number | null
  articulos: Record<string, { importe: number; unidades: number; puesto: number }>
}

function Detalle({ a, par, acuerdos, onGuardado }: { a: Acuerdo; par: Parametros; acuerdos: Acuerdo[]; onGuardado: () => void }) {
  const [lineas, setLineas] = useState<Linea[] | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('avisos')
  const [clientes, setClientes] = useState<ClienteAc[]>(a.clientes)
  const [sust, setSust] = useState(a.sustituido_por ?? '')
  const [notas, setNotas] = useState(a.notas ?? '')
  const [nuevo, setNuevo] = useState('')
  const [sugerencias, setSugerencias] = useState<{ codigo: string; nombre: string; tipo: boolean }[]>([])
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  // Margen deseado (Rober, 27/12/2026): uno para todo el acuerdo y, si hace falta, otro distinto en un artículo.
  // Lo que se escribe a mano (margen, tarifa o precio nuevo) se guarda en este ordenador por acuerdo: no se pierde al recargar.
  const clave = `acuerdo-precios:${a.codigo}`
  const guardado = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(clave) ?? '{}') as { todos?: string; art?: Record<string, string>; precio?: Record<string, string> }
    } catch {
      return {}
    }
  }, [clave])
  const [margenTodos, setMargenTodos] = useState(guardado.todos ?? '')
  const [margenArt, setMargenArt] = useState<Record<string, string>>(guardado.art ?? {})
  const [precioArt, setPrecioArt] = useState<Record<string, string>>(guardado.precio ?? {})
  useEffect(() => {
    localStorage.setItem(clave, JSON.stringify({ todos: margenTodos, art: margenArt, precio: precioArt }))
  }, [clave, margenTodos, margenArt, precioArt])
  const [tituloNuevo, setTituloNuevo] = useState('')

  // Juntar con otro acuerdo para renovarlos como uno solo (Rober, 29/12/2026: QUANTUM 2025 + nuevos 2026 → QUANTUM 2027).
  // Si un artículo está en los dos, manda el del acuerdo más reciente.
  const [junto, setJunto] = useState('')
  // En un acuerdo hecho en el ERP todas las líneas son «añadidas»: no se marcan.
  const propios = useMemo(() => new Set(acuerdos.filter((x) => x.propio).map((x) => x.codigo)), [acuerdos])
  const esAnadido = (l: Linea) => !!l.anadido && !propios.has(l.acuerdo ?? a.codigo)
  const borrarPropio = async () => {
    if (!window.confirm(`¿Borrar el acuerdo «${a.concepto}» del ERP? No toca nada de GeminisWin.`)) return
    const { error } = await supabase.rpc('fn_acuerdo_precio_borrar_propio', { p_codigo: a.codigo })
    if (error) return setMsg(error.message)
    onGuardado()
  }
  const cargar = useCallback(() => {
    const otro = acuerdos.find((x) => x.codigo === junto)
    const codigos = otro ? [a, otro].sort((x, y) => (x.fecha ?? '').localeCompare(y.fecha ?? '')).map((x) => x.codigo) : [a.codigo]
    void Promise.all(codigos.map((c) => supabase.rpc('fn_acuerdo_precio_detalle', { p_codigo: c }))).then((rs) => {
      const err = rs.find((x) => x.error)
      if (err?.error) return setMsg(err.error.message)
      const porArt = new Map<string, Linea>()
      rs.forEach(({ data }, i) =>
        ((data ?? []) as Linea[]).forEach((l) =>
          porArt.set(l.articulo, { ...l, acuerdo: codigos[i], precio: num(l.precio), coste_acuerdo: num(l.coste_acuerdo), coste_hoy: num(l.coste_hoy) }),
        ),
      )
      setLineas([...porArt.values()].sort((x, y) => (x.descripcion ?? '').localeCompare(y.descripcion ?? '')))
    })
  }, [a, acuerdos, junto])

  // Peso de cada artículo: lo que le han comprado en el último año los clientes del acuerdo. Se marcan los N primeros.
  const [peso, setPeso] = useState<Peso | null>(null)
  // Fila en la que se está trabajando (al pulsar o entrar en una de sus casillas): se resalta entera para no perderse.
  const [filaActiva, setFilaActiva] = useState<string | null>(null)
  // Flecha abajo / arriba: a la misma casilla de la fila de abajo / arriba (como en una hoja de cálculo).
  const moverConFlechas = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const t = e.target as HTMLElement
    if (t.tagName !== 'INPUT') return
    const fila = e.currentTarget
    const i = Array.from(fila.querySelectorAll('input')).indexOf(t as HTMLInputElement)
    let otra = (e.key === 'ArrowDown' ? fila.nextElementSibling : fila.previousElementSibling) as HTMLElement | null
    while (otra && !otra.querySelectorAll('input')[i]) otra = (e.key === 'ArrowDown' ? otra.nextElementSibling : otra.previousElementSibling) as HTMLElement | null
    const destino = otra?.querySelectorAll('input')[i]
    if (!destino) return
    e.preventDefault()
    ;(t as HTMLInputElement).blur()
    destino.focus()
    destino.select()
    destino.scrollIntoView({ block: 'nearest' })
  }
  const [topTxt, setTopTxt] = useState('')
  useEffect(() => {
    setPeso(null)
    void supabase.rpc('fn_acuerdo_precio_peso', { p_codigos: [a.codigo, ...(junto ? [junto] : [])] }).then(({ data, error }) => {
      if (error) return setMsg(error.message)
      const p = data as Peso
      setPeso(p)
      setTopTxt(String(p.top))
    })
  }, [a.codigo, junto])
  const topN = peso?.top ?? 20
  const puesto = (l: Linea) => peso?.articulos[l.articulo]?.puesto ?? null
  const esTop = (l: Linea) => {
    const p = puesto(l)
    return p != null && p <= topN
  }
  const guardarTop = async () => {
    const n = Math.max(0, Math.round(Number(topTxt.replace(',', '.'))))
    if (!Number.isFinite(n) || !peso || n === peso.top) return setTopTxt(String(topN))
    const { error } = await supabase.rpc('fn_acuerdo_precio_top', { p_codigo: a.codigo, p_top: n })
    if (error) return setMsg(error.message)
    setPeso({ ...peso, top: n })
  }
  useEffect(cargar, [cargar])

  // Añadir un artículo que el cliente ha cotizado y no está en el acuerdo de GeminisWin (Rober, 29/12/2026).
  const [artNuevo, setArtNuevo] = useState('')
  const [precioArtNuevo, setPrecioArtNuevo] = useState('')
  const anadir = async () => {
    setMsg(null)
    // Sin precio se puede: luego se le pone con T1/T2/T3/T6, un margen o el precio nuevo a mano.
    const pr = precioArtNuevo.trim() === '' ? null : Number(precioArtNuevo.replace(',', '.'))
    if (pr != null && !Number.isFinite(pr)) return setMsg('El precio no es un número.')
    const { data, error } = await supabase.rpc('fn_acuerdo_precio_anadir', { p_codigo: a.codigo, p_articulo: artNuevo.trim(), p_precio: pr })
    if (error) return setMsg(error.message)
    setArtNuevo('')
    setPrecioArtNuevo('')
    if (typeof data === 'string') {
      setFilaActiva(data)
      window.setTimeout(() => document.querySelector(`tr[data-art="${CSS.escape(data)}"]`)?.scrollIntoView({ block: 'center' }), 600)
    }
    cargar()
  }
  // Se compra por unidad y se vende por paquete (GeminisWin, «Unds. de Stock y Venta»): coste y tarifas × unidades.
  const ponerUnidades = async (l: Linea, t: string) => {
    const n = t.trim() === '' ? null : Number(t.replace(',', '.'))
    if ((n ?? 1) === (l.unidades ?? 1)) return
    if (n != null && !(n > 0)) return setMsg('Las unidades tienen que ser un número mayor que 0.')
    const { error } = await supabase.rpc('fn_acuerdo_precio_unidades', { p_articulo: l.articulo, p_unidades: n })
    if (error) return setMsg(error.message)
    cargar()
  }
  const quitar = async (art: string) => {
    const l = lineas?.find((x) => x.articulo === art)
    const que = l?.corregido ? `¿Quitar el precio corregido de ${art} y volver al de GeminisWin?` : `¿Quitar del acuerdo el artículo ${art}${l?.descripcion ? ` (${l.descripcion})` : ''}?`
    if (!window.confirm(que)) return
    const { error } = await supabase.rpc('fn_acuerdo_precio_quitar', { p_codigo: l?.acuerdo ?? a.codigo, p_articulo: art })
    if (error) return setMsg(error.message)
    cargar()
  }

  // Buscar cliente o tipo de cliente por código o nombre.
  useEffect(() => {
    const q = nuevo.trim()
    if (q.length < 2) return setSugerencias([])
    const t = setTimeout(async () => {
      const patron = `%${q.replace(/[%_,()]/g, ' ')}%`
      const [c, tc] = await Promise.all([
        supabase.from('cliente').select('codigo, nombre').or(`codigo.eq.${q.replace(/[^A-Za-z0-9]/g, '')},nombre.ilike.${patron}`).limit(8),
        supabase.from('tipo_cliente').select('codigo, descripcion').or(`codigo.ilike.${patron},descripcion.ilike.${patron}`).limit(5),
      ])
      setSugerencias([
        ...((tc.data ?? []) as { codigo: string; descripcion: string }[]).map((x) => ({ codigo: x.codigo, nombre: x.descripcion, tipo: true })),
        ...((c.data ?? []) as { codigo: string; nombre: string }[]).map((x) => ({ codigo: x.codigo, nombre: x.nombre, tipo: false })),
      ])
    }, 250)
    return () => clearTimeout(t)
  }, [nuevo])

  const margenMin = par.margen_minimo_pct / 100
  const subida = par.subida_coste_pct / 100
  const marca = (l: Linea) => {
    const m = l.precio && l.coste_hoy ? (l.precio - l.coste_hoy) / l.coste_hoy : null
    return {
      m,
      ma: l.precio && l.coste_acuerdo ? (l.precio - l.coste_acuerdo) / l.coste_acuerdo : null,
      sube: !!(l.coste_acuerdo && l.coste_hoy && l.coste_hoy > l.coste_acuerdo * (1 + subida)),
      perdida: m != null && m < 0,
      bajo: m != null && m >= 0 && m < margenMin,
    }
  }
  const vistas = (lineas ?? []).filter((l) => {
    const k = marca(l)
    if (filtro === 'top') return esTop(l)
    return filtro === 'todos' || (filtro === 'perdidas' ? k.perdida : k.sube || k.perdida || k.bajo || l.de_baja || esAnadido(l) || !!l.corregido || l.existe === false || l.precio == null)
  })
  if (filtro === 'top') vistas.sort((x, y) => (puesto(x) ?? 1e9) - (puesto(y) ?? 1e9))
  // Con una fila marcada y sin estar escribiendo en una casilla, las flechas mueven la fila marcada (como en GeminisWin).
  const ordenFilas = vistas.map((l) => l.articulo).join('|')
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (!filaActiva) return
      const filas = ordenFilas.split('|')
      const i = filas.indexOf(filaActiva)
      if (i < 0) return
      const j = Math.max(0, Math.min(filas.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))
      e.preventDefault()
      setFilaActiva(filas[j])
      document.querySelector(`tr[data-art="${CSS.escape(filas[j])}"]`)?.scrollIntoView({ block: 'nearest' })
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [filaActiva, ordenFilas])

  const guardar = async () => {
    setGuardando(true)
    setMsg(null)
    const { error } = await supabase.rpc('fn_acuerdo_precio_guardar', {
      p_codigo: a.codigo,
      p_sustituido_por: sust || null,
      p_notas: notas,
      p_clientes: clientes.map((c) => ({ cliente: c.cliente, tipo: c.tipo })),
    })
    setGuardando(false)
    if (error) return setMsg(error.message)
    setMsg('Guardado.')
    onGuardado()
  }

  // Margen que se pide para un artículo: el suyo, el de todo el acuerdo o, sin ninguno, el que tenía el acuerdo.
  const leerPct = (t: string | undefined) => {
    const n = t == null || t.trim() === '' ? NaN : Number(t.replace(',', '.').replace('%', '').trim())
    return Number.isFinite(n) && n > -100 ? n / 100 : null
  }
  // «T3» (o «t-3») = el precio de hoy del artículo en esa tarifa, en lugar de un margen.
  const leerTarifa = (t: string | undefined) => {
    const m = /^\s*t\s*-?\s*([0-6])\s*$/i.exec(t ?? '')
    return m ? m[1] : null
  }
  const pedidoDe = (l: Linea): { tarifa: string } | { margen: number } | null => {
    for (const t of [margenArt[l.articulo], margenTodos]) {
      const tar = leerTarifa(t)
      if (tar) return { tarifa: tar }
      const m = leerPct(t)
      if (m != null) return { margen: m }
    }
    return null
  }
  const margenPedido = (l: Linea) => pedidoDe(l)
  // Precio nuevo con el coste de hoy (redondeado a céntimos hacia arriba). Con margen puesto a mano, sale ese margen
  // aunque baje el precio; sin él, recupera el margen del acuerdo y nunca baja.
  const precioNuevo = (l: Linea) => {
    // Precio escrito a mano en la columna «Precio nuevo»: manda sobre todo lo demás.
    const pm = precioArt[l.articulo]
    if (pm != null && pm.trim() !== '') {
      const n = Number(pm.replace(',', '.').trim())
      if (Number.isFinite(n) && n > 0) return n
    }
    const pedido = pedidoDe(l)
    if (pedido && 'tarifa' in pedido) return num(l.tarifas?.[pedido.tarifa]) ?? l.precio
    if (!l.coste_hoy) return l.precio
    if (pedido) return Math.ceil(l.coste_hoy * (1 + pedido.margen) * 100 - 1e-6) / 100
    const k = marca(l)
    if (k.ma == null) return l.precio
    const p = Math.ceil(l.coste_hoy * (1 + k.ma) * 100 - 1e-6) / 100
    return Math.max(p, l.precio ?? 0)
  }

  // Fichero para GeminisWin → Almacén → Modificación de precios → Importación: COD_INTERN (sin ceros delante, como lo
  // quiere Rober), DESCRIP (sin acentos) y PVP con el precio nuevo. Sin los artículos de baja.
  const exportarGw = async () => {
    if (!lineas) return
    const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const filas = lineas
      .filter((l) => !l.de_baja && l.existe !== false && precioNuevo(l) != null)
      .map((l) => {
        const cod = l.articulo.replace(/^0+(?=.)/, '')
        return [/^\d+$/.test(cod) ? Number(cod) : cod, sinAcentos(l.descripcion ?? ''), Math.round((precioNuevo(l) ?? 0) * 1000) / 1000]
      })
    await descargarHojaExcel('IMPORTACIONES.XLS', 'Hoja1', [['COD_INTERN', 'DESCRIP', 'PVP'], ...filas], undefined, true)
  }

  const exportar = async (renovar: boolean) => {
    if (!lineas) return
    const titulo = tituloNuevo.trim() || a.concepto || ''
    const cab = renovar ? ['Código', 'Descripción', 'Precio actual', 'Precio nuevo'] : ['Código', 'Descripción', 'Precio']
    const cod = (c: string) => c.replace(/^[\s,]+/, '').replace(/^0+(?=.)/, '')
    const filas = lineas.filter((l) => !l.de_baja && l.existe !== false).map((l) => (renovar ? [cod(l.articulo), l.descripcion ?? '', l.precio ?? '', precioNuevo(l) ?? ''] : [cod(l.articulo), l.descripcion ?? '', l.precio ?? '']))
    // Lo que el cliente tiene que quitar de su lista: artículos de baja y códigos que no son artículos.
    const quitarFilas = lineas
      .filter((l) => l.de_baja || l.existe === false)
      .map((l) => [cod(l.articulo), l.descripcion ?? '', l.de_baja ? 'Descatalogado' : 'Código que no existe'])
    const nombre = `${titulo.replace(/[^A-Za-z0-9 _-]+/g, '').trim() || a.codigo}${renovar ? ' - propuesta' : ''}.xlsx`
    await descargarLibroExcel(nombre, [
      { nombre: titulo || 'Tarifa', aoa: [[titulo], [], cab, ...filas], anchos: [14, 60, 12, 12] },
      ...(quitarFilas.length ? [{ nombre: 'Eliminar', aoa: [['Artículos a eliminar de la lista'], [], ['Código', 'Descripción', 'Motivo'], ...quitarFilas], anchos: [14, 60, 22] }] : []),
    ])
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-[320px] flex-1">
          <div className="mb-1 font-bold">A quién se aplica</div>
          <div className="flex flex-wrap gap-1">
            {clientes.map((c, i) => (
              <span
                key={`${c.cliente}-${c.tipo}`}
                className={`inline-flex items-center gap-1 border px-1 ${c.origen === 'observaciones' ? 'border-dashed border-[#b35c00]' : 'border-[var(--gw-border)]'} bg-white`}
                title={c.origen === 'observaciones' ? 'Sacado de las observaciones de GeminisWin: revísalo y pulsa Guardar' : ''}
              >
                {c.tipo ? `Tipo ${c.tipo}` : c.cliente} · {c.nombre}
                <button type="button" onClick={() => setClientes(clientes.filter((_, j) => j !== i))} aria-label="Quitar">
                  <X size={12} />
                </button>
              </span>
            ))}
            {clientes.length === 0 && <span className="text-[#b35c00]">Sin clientes apuntados.</span>}
          </div>
          <div className="relative mt-1">
            <input className="gw-input w-72!" placeholder="Añadir cliente o tipo de cliente (código o nombre)" value={nuevo} onChange={(e) => setNuevo(e.target.value)} aria-label="Añadir cliente" />
            {sugerencias.length > 0 && (
              <div className="absolute z-10 mt-px max-h-56 w-96 overflow-auto border border-[var(--gw-border)] bg-white shadow">
                {sugerencias.map((s) => (
                  <button
                    key={`${s.tipo}-${s.codigo}`}
                    type="button"
                    className="block w-full px-2 py-0.5 text-left hover:bg-[#dce8f8]"
                    onClick={() => {
                      if (!clientes.some((c) => (s.tipo ? c.tipo === s.codigo : c.cliente === s.codigo)))
                        setClientes([...clientes, { cliente: s.tipo ? null : s.codigo, tipo: s.tipo ? s.codigo : null, nombre: s.nombre, origen: 'manual' }])
                      setNuevo('')
                      setSugerencias([])
                    }}
                  >
                    {s.tipo ? <b>Tipo {s.codigo}</b> : s.codigo} · {s.nombre}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label>
            Sustituido por{' '}
            <select className="gw-input w-72!" value={sust} onChange={(e) => setSust(e.target.value)}>
              <option value="">— (no está renovado)</option>
              {acuerdos
                .filter((x) => x.codigo !== a.codigo)
                .map((x) => (
                  <option key={x.codigo} value={x.codigo}>
                    {x.concepto} (hasta {fecha(x.fecha_hasta)})
                  </option>
                ))}
            </select>
          </label>
          <label>
            Notas <input className="gw-input w-72!" value={notas} onChange={(e) => setNotas(e.target.value)} />
          </label>
          <div className="flex items-center gap-2">
            <button type="button" className="gw-btn" disabled={guardando} onClick={() => void guardar()}>
              <Save size={13} /> Guardar
            </button>
            {msg && <span className={msg === 'Guardado.' ? 'text-[#127a12]' : 'text-[#c42b1c]'}>{msg}</span>}
          </div>
        </div>
        {a.observaciones && (
          <div className="max-w-[300px] whitespace-pre-wrap text-[12px] text-[#555]">
            <b>Observaciones en GeminisWin:</b>
            <br />
            {a.observaciones}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" title="Para renovar dos acuerdos como uno solo. Si un artículo está en los dos, manda el del más reciente. Los Excel salen con todos juntos">
        <label>
          Juntar con{' '}
          <select className="gw-input w-72!" value={junto} onChange={(e) => (setLineas(null), setJunto(e.target.value))}>
            <option value="">— (solo este acuerdo)</option>
            {acuerdos
              .filter((x) => x.codigo !== a.codigo)
              .map((x) => (
                <option key={x.codigo} value={x.codigo}>
                  {x.concepto} ({x.codigo.replace(/^0+/, '')})
                </option>
              ))}
          </select>
        </label>
        <label>
          Título del acuerdo nuevo <input className="gw-input w-48!" placeholder={a.concepto ?? ''} value={tituloNuevo} onChange={(e) => setTituloNuevo(e.target.value)} />
        </label>
        {lineas && <span className="text-[12px] text-[#555]">{lineas.filter((l) => !l.de_baja && l.existe !== false).length} artículos · {lineas.filter((l) => l.de_baja || l.existe === false).length} a eliminar</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <b>Artículos</b>
        {a.propio && (
          <button type="button" className="gw-btn" onClick={() => void borrarPropio()} title="Borrar este acuerdo hecho en el ERP">
            <Trash2 size={13} /> Borrar acuerdo
          </button>
        )}
        {(['avisos', 'perdidas', 'top', 'todos'] as Filtro[]).map((f) => (
          <label key={f} className="flex items-center gap-1">
            <input type="radio" checked={filtro === f} onChange={() => setFiltro(f)} />
            {f === 'avisos' ? 'Con aviso' : f === 'perdidas' ? 'Solo pérdidas' : f === 'top' ? `★ Los ${topN} más vendidos` : 'Todos'}
          </label>
        ))}
        <label
          className="flex items-center gap-1"
          title={
            peso
              ? `Lo que han comprado en el último año los ${peso.clientes} clientes del acuerdo (los suyos y los de sus tipos de cliente): ${eur(peso.total)} € en artículos del acuerdo. Se guarda en el acuerdo`
              : 'Calculando las ventas…'
          }
        >
          ★ Marcar los
          <input className="gw-input w-10! text-right" value={topTxt} onChange={(e) => setTopTxt(e.target.value)} onBlur={() => void guardarTop()} aria-label="Cuántos artículos más vendidos marcar" />
          más vendidos
          {!peso && <span className="text-[11px] text-[#777]">(calculando…)</span>}
        </label>
        <span className="flex-1" />
        <label className="flex items-center gap-1" title="Margen sobre el coste, como en GeminisWin (50 % = coste × 1,5). Calcula el precio nuevo de todos los artículos con el coste de hoy">
          Margen deseado
          <input className="gw-input w-14! text-right" value={margenTodos} placeholder="del acuerdo" onChange={(e) => setMargenTodos(e.target.value)} aria-label="Margen deseado para todos" />%
        </label>
        <span className="flex items-center gap-1" title="Precio nuevo = el precio de hoy del artículo en esa tarifa">
          o tarifa
          {TARIFAS.map((t) => (
            <button key={t} type="button" className={`gw-btn ${leerTarifa(margenTodos) === t ? 'font-bold' : ''}`} onClick={() => setMargenTodos(`T${t}`)}>
              T{t}
            </button>
          ))}
        </span>
        {(margenTodos || Object.values(margenArt).some(Boolean) || Object.values(precioArt).some(Boolean)) && (
          <button type="button" className="gw-btn" onClick={() => window.confirm('¿Quitar todos los márgenes, tarifas y precios escritos a mano en este acuerdo?') && (setMargenTodos(''), setMargenArt({}), setPrecioArt({}))} title="Volver al margen de cada artículo en el acuerdo">
            <X size={13} /> Quitar márgenes
          </button>
        )}
        <button type="button" className="gw-btn" onClick={() => void exportar(false)} title="Tarifa del acuerdo en Excel, para el cliente">
          <Download size={13} /> Excel tarifa
        </button>
        <button type="button" className="gw-btn" onClick={() => void exportar(true)} title="Propuesta de renovación: precio nuevo que mantiene el margen del acuerdo con el coste de hoy. Con una hoja «Eliminar» con los artículos de baja">
          <Download size={13} /> Excel renovación
        </button>
        <button
          type="button"
          className="gw-btn"
          onClick={() => void exportarGw()}
          title="Excel 5.0 con el precio nuevo para importarlo en GeminisWin (Modificación de precios → Importación). Sin los artículos de baja"
        >
          <Download size={13} /> Excel para GeminisWin
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1" title="Artículo que el cliente ha cotizado y no está en el acuerdo de GeminisWin, o uno que ya está para corregirle el precio. Sale aquí y en el «Excel para GeminisWin»: al importarlo, entra en el acuerdo">
        Añadir artículo
        <input
          className="gw-input w-32!"
          placeholder="Código"
          value={artNuevo}
          onChange={(e) => setArtNuevo(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && artNuevo.trim() && (e.preventDefault(), void anadir())}
          aria-label="Código del artículo a añadir"
        />
        Precio
        <input
          className="gw-input w-20! text-right"
          placeholder="(su tarifa)"
          value={precioArtNuevo}
          onChange={(e) => setPrecioArtNuevo(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && artNuevo.trim() && (e.preventDefault(), void anadir())}
          aria-label="Precio del artículo a añadir"
        />
        <button type="button" className="gw-btn" disabled={!artNuevo.trim()} onClick={() => void anadir()}>
          <Plus size={13} /> Añadir
        </button>
        {lineas?.some(esAnadido) && <span className="text-[12px] text-[#1f5fa8]">{lineas.filter(esAnadido).length} añadidos desde el ERP, todavía no están en GeminisWin.</span>}
      </div>
      {!lineas && <div className="text-[#555]">Cargando artículos…</div>}
      {lineas && (
        <div className="max-h-[calc(100vh-260px)] min-h-[300px] overflow-auto border border-[var(--gw-border)]">
          <table className="gw-grid">
            <thead className="sticky top-0">
              <tr>
                <th>Código</th>
                <th>Descripción</th>
                <th className="text-right!" title="Unidades que lleva la unidad de venta, si se compra por unidad y se vende por paquete (ficha de GeminisWin → Unds. de Stock y Venta). El coste y las tarifas se multiplican por ellas">
                  Uds. venta
                </th>
                <th className="text-right!" title="Lo que han comprado de este artículo en el último año los clientes del acuerdo (base, sin IGIC). ★ = de los más vendidos">
                  Ventas 12 m
                </th>
                <th className="text-right!">Precio</th>
                <th className="text-right!">Coste acuerdo</th>
                <th className="text-right!">Coste hoy</th>
                <th className="text-right!">Var. coste</th>
                <th className="text-right!">Margen acuerdo</th>
                <th className="text-right!">Margen hoy</th>
                <th className="text-right!" title="Escribe el margen que quieres para este artículo, o T1, T2, T3 o T6 para el precio de esa tarifa (vacío: el de arriba)">
                  Margen deseado
                </th>
                <th className="text-right!" title="Precio que recupera el margen del acuerdo con el coste de hoy">
                  Precio nuevo
                </th>
              </tr>
            </thead>
            <tbody>
              {vistas.map((l) => {
                const k = marca(l)
                const varc = l.coste_acuerdo && l.coste_hoy ? l.coste_hoy / l.coste_acuerdo - 1 : null
                const pn = precioNuevo(l)
                return (
                  <tr
                    key={l.articulo}
                    data-art={l.articulo}
                    className={`${l.de_baja ? 'opacity-60' : ''} ${filaActiva === l.articulo ? 'gw-activa' : esTop(l) ? 'bg-[#fff8d6]' : ''}`}
                    onFocus={() => setFilaActiva(l.articulo)}
                    onClick={() => setFilaActiva(l.articulo)}
                    onKeyDown={moverConFlechas}
                  >
                    <td className="whitespace-nowrap font-mono">
                      {esTop(l) && <span className="mr-0.5 text-[#c48a00]" title={`Puesto ${puesto(l)} en ventas a estos clientes`}>★</span>}
                      {l.articulo}
                    </td>
                    <td>
                      {l.descripcion}
                      {l.de_baja && <span className="ml-1 text-[11px] text-[#c42b1c]">(de baja)</span>}
                      {l.existe === false && (
                        <span className="ml-1 text-[11px] text-[#c42b1c]" title="Este código no es un artículo: no va en los Excel. Bórralo del acuerdo en GeminisWin">
                          (no es un artículo: bórralo en GeminisWin)
                        </span>
                      )}
                      {l.corregido && (
                        <span className="ml-1 text-[11px] text-[#1f5fa8]" title="Precio corregido desde el ERP: entra en GeminisWin al importar el «Excel para GeminisWin»">
                          (precio corregido){' '}
                          <button type="button" onClick={() => void quitar(l.articulo)} aria-label={`Volver al precio de GeminisWin ${l.articulo}`}>
                            <X size={11} />
                          </button>
                        </span>
                      )}
                      {l.anadido && !esAnadido(l) && (
                        <button type="button" className="ml-1 text-[#777]" onClick={() => void quitar(l.articulo)} aria-label={`Quitar ${l.articulo}`} title="Quitar del acuerdo">
                          <X size={11} />
                        </button>
                      )}
                      {esAnadido(l) && (
                        <span className="ml-1 text-[11px] text-[#1f5fa8]" title="Añadido desde el ERP: entra en GeminisWin al importar el «Excel para GeminisWin»">
                          (añadido){' '}
                          <button type="button" onClick={() => void quitar(l.articulo)} aria-label={`Quitar ${l.articulo}`}>
                            <X size={11} />
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="text-right">
                      <input
                        key={`${l.articulo}-${l.unidades ?? 1}`}
                        className="gw-input w-12! text-right"
                        defaultValue={l.unidades && l.unidades !== 1 ? formatGw(l.unidades, 0) : ''}
                        placeholder="1"
                        onBlur={(e) => void ponerUnidades(l, e.target.value)}
                        aria-label={`Unidades de venta ${l.articulo}`}
                      />
                    </td>
                    <td className="text-right" title={peso?.articulos[l.articulo] ? `${formatGw(peso.articulos[l.articulo].unidades, 0)} uds. · puesto ${puesto(l)}` : ''}>
                      {peso?.articulos[l.articulo] ? eur(peso.articulos[l.articulo].importe) : ''}
                    </td>
                    <td className="text-right">{eur(l.precio, 3)}</td>
                    <td className="text-right">{eur(l.coste_acuerdo, 3)}</td>
                    <td className="text-right">{eur(l.coste_hoy, 3)}</td>
                    <td className="text-right" style={{ color: k.sube ? NARANJA : undefined }}>
                      {varc != null ? `${varc >= 0 ? '+' : ''}${formatGw(varc * 100, 1)} %` : ''}
                    </td>
                    <td className="text-right">{pct(k.ma)}</td>
                    <td className="text-right font-bold" style={{ color: k.perdida ? ROJO : k.bajo ? NARANJA : VERDE }}>
                      {pct(k.m)}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-0.5">
                      {TARIFAS.map((t) => {
                        const v = num(l.tarifas?.[t])
                        const sel = leerTarifa(margenArt[l.articulo]) === t
                        return (
                          <button
                            key={t}
                            type="button"
                            className={`shrink-0 border px-1 text-[11px] leading-[16px] ${sel ? 'border-[#1f5fa8] bg-[#dce8f8] font-bold' : 'border-[#bbb] bg-[#f4f4f4]'} disabled:opacity-40`}
                            disabled={!v}
                            onClick={() => (setMargenArt({ ...margenArt, [l.articulo]: sel ? '' : `T${t}` }), setPrecioArt({ ...precioArt, [l.articulo]: '' }))}
                            title={v ? `Precio nuevo = T${t}: ${eur(v)}${l.coste_hoy ? ` (margen ${pct((v - l.coste_hoy) / l.coste_hoy)})` : ''}` : `Sin precio en T${t}`}
                          >
                            T{t}
                          </button>
                        )
                      })}
                      <input
                        className="gw-input w-14! shrink-0 text-right"
                        value={
                          // Con una tarifa elegida en el artículo se ve el margen exacto que deja, no «T3».
                          (leerTarifa(margenArt[l.articulo]) || precioArt[l.articulo]) && pn && l.coste_hoy
                            ? formatGw(((pn - l.coste_hoy) / l.coste_hoy) * 100, 1)
                            : (margenArt[l.articulo] ?? '')
                        }
                        placeholder={
                          // El margen que deja el precio nuevo con el coste de hoy (también cuando arriba se ha elegido una tarifa).
                          pn && l.coste_hoy && (margenTodos || pn !== l.precio)
                            ? formatGw(((pn - l.coste_hoy) / l.coste_hoy) * 100, 1)
                            : k.ma != null
                              ? formatGw(k.ma * 100, 1)
                              : ''
                        }
                        onChange={(e) => (setMargenArt({ ...margenArt, [l.articulo]: e.target.value }), setPrecioArt({ ...precioArt, [l.articulo]: '' }))}
                        title={TARIFAS.map((t) => `T${t}: ${eur(l.tarifas?.[t]) || '—'}`).join(' · ')}
                        aria-label={`Margen deseado ${l.articulo}`}
                      />
                      </div>
                    </td>
                    <td className="text-right" title={pn != null && l.coste_hoy ? `Margen con este precio: ${pct((pn - l.coste_hoy) / l.coste_hoy)}. Escribe aquí para poner el precio a mano` : 'Escribe aquí para poner el precio a mano'}>
                      <input
                        className="gw-input w-16! text-right font-bold placeholder:text-current placeholder:opacity-100"
                        style={{
                          color: pn != null && l.precio != null ? (pn > l.precio ? ROJO : pn < l.precio ? VERDE : '#999') : undefined,
                          background: precioArt[l.articulo] ? '#fff59d' : undefined,
                        }}
                        value={precioArt[l.articulo] ?? ''}
                        placeholder={pn != null && (margenPedido(l) != null || (l.precio != null && pn > l.precio)) ? eur(pn, 2) : ''}
                        onChange={(e) => setPrecioArt({ ...precioArt, [l.articulo]: e.target.value })}
                        aria-label={`Precio nuevo ${l.articulo}`}
                      />
                    </td>
                  </tr>
                )
              })}
              {vistas.length === 0 && (
                <tr>
                  <td colSpan={12} className="text-center text-[#555]">
                    {filtro === 'todos' ? 'Sin artículos.' : 'Ningún artículo con aviso.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Crea un acuerdo en el ERP desde un Excel (columnas Código y Precio). Las filas marcadas «eliminar» o «descatalogado» no entran. */
function SubirAcuerdo({ acuerdos, onCreado }: { acuerdos: Acuerdo[]; onCreado: (codigo: string) => void }) {
  const [nombre, setNombre] = useState('')
  const [hasta, setHasta] = useState(`${new Date().getFullYear() + 1}-12-31`)
  const [sust1, setSust1] = useState('')
  const [sust2, setSust2] = useState('')
  const [filas, setFilas] = useState<{ codigo: string; precio: number }[] | null>(null)
  const [saltadas, setSaltadas] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)
  const gw = acuerdos.filter((x) => !x.propio)

  const [fichero, setFichero] = useState('')
  const leer = async (f: File) => {
    setMsg(null)
    setFilas(null)
    setFichero(f.name)
    let aoa: string[][]
    try {
      aoa = await leerExcelConLibreria(f)
    } catch (e) {
      return setMsg(`No puedo leer «${f.name}»: ${e instanceof Error ? e.message : String(e)}. Si lo tienes abierto en Excel, ciérralo y vuelve a elegirlo; si no, guárdalo como «Libro de Excel (.xlsx)».`)
    }
    const ic = aoa.findIndex((r) => r.some((c) => /c[oó]d/i.test(c)) && r.some((c) => /precio|pvp/i.test(c)))
    if (ic < 0) return setMsg('No encuentro las columnas «Código» y «Precio» en la primera hoja.')
    const cab = aoa[ic]
    const cCod = cab.findIndex((c) => /c[oó]d/i.test(c))
    const cPre = cab.findIndex((c) => /precio|pvp/i.test(c))
    let salta = 0
    const out: { codigo: string; precio: number }[] = []
    for (const r of aoa.slice(ic + 1)) {
      const cod = (r[cCod] ?? '').trim().replace(/\.0+$/, '')
      if (!cod) continue
      if (r.some((c) => /eliminar|descatalogad/i.test(c))) {
        salta++
        continue
      }
      const precio = Number(String(r[cPre] ?? '').replace(/[^\d,.-]/g, '').replace(/\.(?=.*[.,])/g, '').replace(',', '.'))
      if (!Number.isFinite(precio) || precio <= 0) {
        salta++
        continue
      }
      out.push({ codigo: cod, precio: Math.round(precio * 10000) / 10000 })
    }
    setSaltadas(salta)
    setFilas(out)
    if (!nombre) setNombre(f.name.replace(/\.[^.]+$/, ''))
  }

  const crear = async () => {
    if (!filas?.length || !nombre.trim()) return
    setCreando(true)
    const base = gw.find((x) => x.codigo === sust1)
    const { data, error } = await supabase.rpc('fn_acuerdo_precio_crear', {
      p_concepto: nombre.trim(),
      p_fecha_hasta: hasta || null,
      p_tarifa: base?.tarifa ?? null,
      p_lineas: filas,
      p_costes_de: [sust1, sust2].filter(Boolean),
      p_clientes_de: sust1 || null,
    })
    setCreando(false)
    if (error) return setMsg(error.message)
    const r = data as { codigo: string; articulos: number; no_encontrados: string[] }
    if (r.no_encontrados.length) window.alert(`Creado con ${r.articulos} artículos. No encontrados en el ERP (${r.no_encontrados.length}): ${r.no_encontrados.join(', ')}`)
    onCreado(r.codigo)
  }

  const opciones = gw.map((x) => (
    <option key={x.codigo} value={x.codigo}>
      {x.concepto} ({x.codigo.replace(/^0+/, '')})
    </option>
  ))
  return (
    <div className="flex flex-col gap-2 border border-[var(--gw-border)] bg-[#f7f9fc] p-2">
      <b>Subir Excel como acuerdo nuevo</b>
      <div className="text-[12px] text-[#555]">
        Primera hoja, con columnas «Código» y «Precio». Las filas marcadas «eliminar» o «descatalogado» no entran. El acuerdo queda en el ERP; para que valga en GeminisWin, sácale el «Excel para GeminisWin» e impórtalo allí.
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="gw-btn cursor-pointer">
          <Upload size={13} /> Elegir Excel…
          <input
            type="file"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void leer(f)
            }}
            aria-label="Excel del acuerdo"
          />
        </label>
        {fichero && <span className="text-[12px]">{fichero}</span>}
        <label>
          Nombre <input className="gw-input w-56!" placeholder="QUANTUM 2027" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label>
          Hasta <input type="date" className="gw-input" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2" title="De los acuerdos que sustituye se toman el coste de entonces (para ver cuánto ha subido), los clientes y la tarifa">
        <label>
          Sustituye a{' '}
          <select className="gw-input w-72!" value={sust1} onChange={(e) => setSust1(e.target.value)}>
            <option value="">— ninguno</option>
            {opciones}
          </select>
        </label>
        <label>
          y a{' '}
          <select className="gw-input w-72!" value={sust2} onChange={(e) => setSust2(e.target.value)}>
            <option value="">— ninguno</option>
            {opciones}
          </select>
        </label>
      </div>
      {filas && (
        <div className="text-[12.5px]">
          {filas.length} artículos con precio{saltadas ? ` · ${saltadas} filas no entran (eliminar, descatalogado o sin precio)` : ''}
        </div>
      )}
      {msg && <div className="text-[#c42b1c]">{msg}</div>}
      <div>
        <button type="button" className="gw-btn" disabled={!filas?.length || !nombre.trim() || creando} onClick={() => void crear()}>
          <Save size={13} /> {creando ? 'Creando…' : 'Crear acuerdo'}
        </button>
      </div>
    </div>
  )
}
