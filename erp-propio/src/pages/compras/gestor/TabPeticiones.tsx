import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Ban, CheckCheck, Link2, Package, Printer, RotateCcw, Search, ShoppingCart, Trash2, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { avisoTope, todasLasFilas } from '../../../lib/todasLasFilas'
import { formatGw } from '../../../components/gw'
import { chunks, fechaEs } from '../../ventas/gestores/comun'
import { ordenar, type Col, type Orden } from '../../ventas/gestores/rejilla'
import { ESTADOS_PETICION, fechaHoraEs } from './opciones'
import { Globo, ImprimirResueltasDialog } from '../peticiones/ImprimirResueltasDialog'
import { useResueltasNuevas } from '../peticiones/resueltas'
import { VentaGeminisDialog } from '../../ventas/repartos/VentaGeminisDialog'

interface PeticionRow {
  key: string
  /** De GeminisWin (espejo, solo consulta) o del ERP. */
  gw: boolean
  tienda: string
  numero: number
  articulo: string
  descripcion: string
  estado: string
  proveedor: string | null
  ultCompra: string | null
  fecha: string | null
  cantidad: number
  tramitada: number
  stock: number
  udsPed: number
  tipo: number | null
  prevista: string | null
  origenTipo: string | null
  concepto: string | null
  almacen: string | null
  cliente: string | null
  empleado: string | null
  vendedor: string | null
  origenTienda: string | null
  origenNumero: number | null
}

interface TramRow {
  key: string
  gw: boolean
  of: string
  numPed: number
  linea: number
  estado: number | null
  fecha: string | null
  cantidad: number
  prevista: string | null
  recepcion: string | null
  entrega: string | null
  proveedor: string | null
  almacen: string | null
  empleado: string | null
  observ: string | null
}

// Peticiones de GeminisWin (espejo gw_peticion, Rober 22/11/2026): salen junto a las del ERP, marcadas «GeminisWin», solo
// para consultar (no se tramitan ni se cambian desde aquí: siguen llevándose en GeminisWin). PETICION.ESTADO va en el
// mismo orden que los botones: 1 Pendiente, 2 Atendida, 3 Parcial Tr., 4 Parc. Res., 5 Tramitada, 6 Resuelta,
// 7 Entregada, 8 Anulada (deducido de los datos: las 1-2 sin seguimiento, las 4 y 6 con recepción, la 7 la mayoría).
const ESTADO_GW = ['pendiente', 'atendida', 'parcial_tramitada', 'parcial_resuelta', 'tramitada', 'resuelta', 'entregada', 'anulada']
const estadoGw = (n: number | null) => (n != null && n >= 1 && n <= 8 ? ESTADO_GW[n - 1] : String(n ?? ''))

const etiquetaEstado = (v: string) => ESTADOS_PETICION.find((e) => e.value === v)?.label ?? v

/**
 * Acciones en bloque (Atendidas, Volver a pendiente, Anular, Eliminar) APAGADAS por ahora (Rober, 6/12/2026): las peticiones
 * se siguen trabajando en GeminisWin y lo que se ve aquí es su copia diaria (gw_peticion), que no se cambia desde el ERP.
 * Cuando las peticiones se lleven en el ERP, poner a true.
 */
const ACCIONES_EN_BLOQUE = false

/** Máximo de peticiones de la pestaña; si hay más, avisa de que se afine el filtro. */
const TOPE_PETICIONES = 5000

/** Filtro de tipo de petición: Ped. = tipo 1 (o sin tipo, las del ERP); Dev. = tipo 2 y 3 (devoluciones/abonos, cantidades negativas). */
function conTipos<T extends { or: (f: string) => T; gte: (c: string, v: number) => T }>(b: T, tp: Set<'ped' | 'dev'>): T {
  if (tp.size !== 1) return b
  return tp.has('ped') ? b.or('tipo.is.null,tipo.eq.1') : b.gte('tipo', 2)
}

// Peticiones de clientes del Gestor 2.0 (Rober, 6/12/2026): los estados son pastillas que filtran al pulsarlas (sin «Aplicar
// Filtros»), solo peticiones de pedido (sin devoluciones), con el estilo de «Pedidos a proveedor» y acciones en bloque: se
// marcan varias y se dan por atendidas, se vuelven a pendiente, se anulan o se eliminan de una vez. El Gestor antiguo
// (imitación de GeminisWin) se eliminó el mismo día.
export function TabPeticiones({ onError }: { onError: (m: string | null) => void }) {
  const navegar = useNavigate()
  const loc = useLocation()
  // Las fichas que se abren desde aquí vuelven a esta pestaña al pulsar «Salir» (GwRecordBar, state.volver).
  const navigate = useCallback(
    (ruta: string) => navegar(ruta, { state: { volver: `${loc.pathname}?vista=peticiones` } }),
    [navegar, loc.pathname],
  )
  // Pedido de cliente o venta de GeminisWin (origen de una petición de GeminisWin): en una ventana encima, sin salir.
  const [docGw, setDocGw] = useState<{ tipo: 'venta' | 'pedido'; oficina: string; numero: number } | null>(null)
  const [estados, setEstados] = useState<Set<string>>(() => new Set(['pendiente']))
  // Solo peticiones normales (de pedido): las de devolución/abono no se trabajan aquí.
  const tiposRef = useRef<Set<'ped' | 'dev'>>(new Set(['ped']))
  const [rows, setRows] = useState<PeticionRow[]>([])
  const [tram, setTram] = useState<TramRow[]>([])
  // Origen «probable» de las peticiones de GeminisWin que no traen el pedido/venta de origen (Rober, 2/12/2026): el último pedido o presupuesto
  // de ese cliente con ese artículo hasta la fecha de la petición.
  const [probable, setProbable] = useState<{ tienda: string; numero: number } | null>(null)
  const [sel, setSel] = useState(0)
  const [ord, setOrd] = useState<Orden | null>(null)
  const [cargando, setCargando] = useState(false)
  const [imprimirResueltas, setImprimirResueltas] = useState(false)
  const [busca, setBusca] = useState('')
  const resueltasNuevas = useResueltasNuevas()

  const cargar = useCallback(
    async (est: Set<string>) => {
      setCargando(true)
      onError(null)
      const q = () => {
        const b = supabase
          .from('peticion')
          .select(
            'tienda_terminal_codigo, numero, tipo, estado, fecha_hora, articulo_codigo, descripcion, cantidad, cantidad_tramitada, empleado_peticion_codigo, vendedor_codigo, concepto, origen_tipo, origen_tienda_terminal_codigo, origen_movimiento_numero, origen_almacen_codigo, origen_cliente_codigo, proveedor_codigo, fecha_prevista_entrega',
          )
          .order('fecha_hora', { ascending: false })
          .order('tienda_terminal_codigo')
          .order('numero')
        const c = conTipos(b, tiposRef.current)
        return est.size ? c.in('estado', [...est]) : c
      }
      // Supabase corta cada respuesta en 1000 filas: por bloques, con tope y aviso.
      const { data: lista, error, cortado } = await todasLasFilas(q, { tope: TOPE_PETICIONES })
      if (error) {
        onError(error)
        setCargando(false)
        return
      }
      const qGw = () => {
        const b = supabase
          .from('gw_peticion')
          .select('oficina, numero, tipo, estado, fecha_hora, articulo_codigo, descripcion, cantidad, cantidad_tramitada, cliente_codigo, nombre_origen, proveedor_codigo, fecha_prevista, concepto, origen_tipo, origen_oficina, origen_numero')
          .order('fecha_hora', { ascending: false })
          .order('oficina')
          .order('numero')
        const c = conTipos(b, tiposRef.current)
        return est.size ? c.in('estado', [...est].map((e) => ESTADO_GW.indexOf(e) + 1).filter((n) => n > 0)) : c
      }
      const gw = await todasLasFilas(qGw, { tope: TOPE_PETICIONES })
      if (gw.error) {
        onError(gw.error)
        setCargando(false)
        return
      }
      if (cortado || gw.cortado) onError(avisoTope(TOPE_PETICIONES))
      // Lo pedido y sin recibir, contando también los pedidos de GeminisWin (el mayor de los dos, como el Gestor 2.0).
      const enCamino = new Map<string, number>()
      const { data: ec } = await supabase.rpc('fn_compras_en_camino')
      for (const r of (ec ?? []) as { articulo_codigo: string; uds: number }[]) enCamino.set(r.articulo_codigo, Number(r.uds ?? 0))
      const arts = [...new Set([...lista.map((r) => r.articulo_codigo as string), ...gw.data.map((r) => r.articulo_codigo as string)].filter(Boolean))]
      const stock = new Map<string, number>()
      const pedido = new Map<string, number>()
      const ultCompra = new Map<string, string | null>()
      for (const trozo of chunks(arts)) {
        const [s, l, a] = await Promise.all([
          todasLasFilas(() => supabase.from('articulo_almacen_stock').select('articulo_codigo, cantidad_actual').in('articulo_codigo', trozo).order('articulo_codigo').order('almacen_codigo')),
          todasLasFilas(() =>
            supabase
              .from('pedido_proveedor_linea')
              .select('articulo_codigo, cantidad, unidades_recibidas, recibido')
              .in('articulo_codigo', trozo)
              .eq('recibido', false)
              .order('tienda_terminal_codigo')
              .order('numero')
              .order('linea'),
          ),
          supabase.from('articulo').select('codigo_interno, ultima_compra_fecha').in('codigo_interno', trozo),
        ])
        for (const r of s.data) stock.set(r.articulo_codigo, (stock.get(r.articulo_codigo) ?? 0) + Number(r.cantidad_actual ?? 0))
        for (const r of l.data)
          pedido.set(r.articulo_codigo, (pedido.get(r.articulo_codigo) ?? 0) + Math.max(0, Number(r.cantidad ?? 0) - Number(r.unidades_recibidas ?? 0)))
        for (const r of a.data ?? []) ultCompra.set(r.codigo_interno, r.ultima_compra_fecha as string | null)
      }
      const udsPed = (a: string) => Math.max(pedido.get(a) ?? 0, enCamino.get(a) ?? 0)
      const filasErp: PeticionRow[] = lista.map((r) => ({
          gw: false,
          key: `${r.tienda_terminal_codigo}/${r.numero}`,
          tienda: r.tienda_terminal_codigo,
          numero: Number(r.numero),
          articulo: r.articulo_codigo,
          descripcion: r.descripcion ?? '',
          estado: r.estado ?? '',
          proveedor: r.proveedor_codigo,
          ultCompra: ultCompra.get(r.articulo_codigo) ?? null,
          fecha: r.fecha_hora,
          cantidad: Number(r.cantidad ?? 0),
          tramitada: Number(r.cantidad_tramitada ?? 0),
          stock: stock.get(r.articulo_codigo) ?? 0,
          udsPed: udsPed(r.articulo_codigo),
          tipo: r.tipo,
          prevista: r.fecha_prevista_entrega,
          origenTipo: r.origen_tipo,
          concepto: r.concepto,
          almacen: r.origen_almacen_codigo,
          cliente: r.origen_cliente_codigo,
          empleado: r.empleado_peticion_codigo,
          vendedor: r.vendedor_codigo,
          origenTienda: r.origen_tienda_terminal_codigo,
          origenNumero: r.origen_movimiento_numero == null ? null : Number(r.origen_movimiento_numero),
        }))
      const filasGw: PeticionRow[] = gw.data.map((r) => ({
        gw: true,
        key: `GW/${r.oficina}/${r.numero}`,
        tienda: r.oficina,
        numero: Number(r.numero),
        articulo: r.articulo_codigo ?? '',
        descripcion: r.descripcion ?? '',
        estado: estadoGw(r.estado),
        proveedor: r.proveedor_codigo,
        ultCompra: ultCompra.get(r.articulo_codigo) ?? null,
        fecha: r.fecha_hora,
        cantidad: Number(r.cantidad ?? 0),
        tramitada: Number(r.cantidad_tramitada ?? 0),
        stock: stock.get(r.articulo_codigo) ?? 0,
        udsPed: udsPed(r.articulo_codigo),
        tipo: r.tipo,
        prevista: r.fecha_prevista,
        origenTipo: r.origen_tipo ?? null,
        concepto: r.concepto,
        almacen: null,
        cliente: [r.cliente_codigo, r.nombre_origen].filter(Boolean).join(' · ') || null,
        empleado: null,
        vendedor: null,
        origenTienda: r.origen_oficina ?? null,
        origenNumero: r.origen_numero == null ? null : Number(r.origen_numero),
      }))
      setRows([...filasErp, ...filasGw].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? ''))))
      setSel(0)
      setCargando(false)
    },
    [onError],
  )

  // Cada cambio de estado vuelve a buscar al momento (sin «Aplicar Filtros»).
  useEffect(() => {
    cargar(estados)
  }, [cargar, estados])

  const cols: Col<PeticionRow>[] = useMemo(
    () => [
      { key: 'articulo', label: 'Código', width: 140, value: (r) => r.articulo },
      { key: 'descripcion', label: 'Descripción', width: 360, value: (r) => r.descripcion },
      { key: 'estado', label: 'Estado', width: 120, value: (r) => etiquetaEstado(r.estado) },
      { key: 'proveedor', label: 'Prov. Pet.', width: 95, value: (r) => r.proveedor },
      { key: 'ultCompra', label: 'Ult. Compra', width: 120, value: (r) => r.ultCompra, render: (r) => fechaEs(r.ultCompra) || '  /  /' },
      { key: 'fecha', label: 'Fecha Petic.', width: 160, value: (r) => r.fecha, render: (r) => fechaHoraEs(r.fecha) },
      { key: 'cantidad', label: 'Cant. Petic.', width: 120, align: 'right', value: (r) => r.cantidad, render: (r) => formatGw(r.cantidad, 3) },
      { key: 'tramitada', label: 'Cant. Tram.', width: 120, align: 'right', value: (r) => r.tramitada, render: (r) => formatGw(r.tramitada, 3) },
      { key: 'stock', label: 'Stock', width: 110, align: 'right', value: (r) => r.stock, render: (r) => formatGw(r.stock, 3) },
      { key: 'udsPed', label: 'Uds. Ped.', width: 110, align: 'right', value: (r) => r.udsPed, render: (r) => formatGw(r.udsPed, 3) },
      { key: 'origen', label: 'Origen', width: 110, value: (r) => (r.gw ? 'GeminisWin' : 'ERP'), title: 'Dónde se hizo la petición. Las de GeminisWin solo se consultan aquí.' },
    ],
    [],
  )

  const filas = useMemo(() => {
    const t = busca.trim().toLowerCase()
    const r = t ? rows.filter((x) => `${x.articulo} ${x.descripcion} ${x.proveedor ?? ''} ${x.cliente ?? ''}`.toLowerCase().includes(t)) : rows
    return ordenar(r, cols, ord)
  }, [rows, cols, ord, busca])
  const filasT = tram
  const actual = filas[sel]

  useEffect(() => {
    if (!actual) {
      setTram([])
      return
    }
    let cancel = false
    if (actual.gw) {
      supabase
        .from('gw_peticion_seguimiento')
        .select('clave, oficina_pedido, numero_pedido, linea_pedido, estado, fecha_hora, cantidad, proveedor_codigo, almacen_codigo, fecha_prevista, fecha_recepcion, fecha_entrega')
        .eq('oficina', actual.tienda)
        .eq('numero', actual.numero)
        .then(({ data }) => {
          if (cancel) return
          setTram(
            (data ?? []).map((t) => ({
              gw: true,
              key: String(t.clave),
              of: t.oficina_pedido ?? '',
              numPed: Number(t.numero_pedido ?? 0),
              linea: Number(t.linea_pedido ?? 0),
              estado: t.estado,
              fecha: t.fecha_hora,
              cantidad: Number(t.cantidad ?? 0),
              prevista: t.fecha_prevista,
              recepcion: t.fecha_recepcion,
              entrega: t.fecha_entrega,
              proveedor: t.proveedor_codigo,
              almacen: t.almacen_codigo,
              empleado: null,
              observ: null,
            })),
          )
          })
      return () => {
        cancel = true
      }
    }
    supabase
      .from('peticion_tramitacion')
      .select(
        'pedido_proveedor_tienda_codigo, pedido_proveedor_numero, pedido_proveedor_linea, estado, fecha_hora, cantidad, proveedor_codigo, almacen_codigo, fecha_prevista_entrega, fecha_recepcion, fecha_entrega_cliente, empleado_entrega_codigo, observaciones_entrega',
      )
      .eq('tienda_terminal_codigo', actual.tienda)
      .eq('numero', actual.numero)
      .then(({ data }) => {
        if (cancel) return
        setTram(
          (data ?? []).map((t) => ({
            gw: false,
            key: `${t.pedido_proveedor_tienda_codigo}/${t.pedido_proveedor_numero}/${t.pedido_proveedor_linea}`,
            of: t.pedido_proveedor_tienda_codigo,
            numPed: Number(t.pedido_proveedor_numero),
            linea: Number(t.pedido_proveedor_linea),
            estado: t.estado,
            fecha: t.fecha_hora,
            cantidad: Number(t.cantidad ?? 0),
            prevista: t.fecha_prevista_entrega,
            recepcion: t.fecha_recepcion,
            entrega: t.fecha_entrega_cliente,
            proveedor: t.proveedor_codigo,
            almacen: t.almacen_codigo,
            empleado: t.empleado_entrega_codigo,
            observ: t.observaciones_entrega,
          })),
        )
      })
    return () => {
      cancel = true
    }
  }, [actual])

  // Acciones en bloque sobre las peticiones marcadas (solo las del ERP: las de GeminisWin se llevan en GeminisWin).
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const [enBloque, setEnBloque] = useState(false)
  const [hecho, setHecho] = useState<string | null>(null)
  const filasMarcadas = rows.filter((r) => !r.gw && marcadas.has(r.key))

  async function enGrupos(lista: PeticionRow[], hacer: (tienda: string, numeros: number[]) => Promise<{ n: number; error: string | null }>) {
    let n = 0
    const porTienda = new Map<string, number[]>()
    for (const r of lista) porTienda.set(r.tienda, [...(porTienda.get(r.tienda) ?? []), r.numero])
    for (const [t, nums] of porTienda)
      for (const trozo of chunks(nums)) {
        const r = await hacer(t, trozo)
        if (r.error) return { n, error: r.error }
        n += r.n
      }
    return { n, error: null as string | null }
  }

  async function cambiarEstado(nuevo: 'atendida' | 'pendiente' | 'anulada') {
    const desde: Record<typeof nuevo, string[]> = {
      atendida: ['pendiente'],
      pendiente: ['atendida'],
      anulada: ['pendiente', 'atendida', 'parcial_tramitada', 'parcial_resuelta', 'tramitada', 'resuelta'],
    }
    const validas = filasMarcadas.filter((r) => desde[nuevo].includes(r.estado))
    const otras = filasMarcadas.length - validas.length
    if (!validas.length) return onError(`Ninguna de las marcadas puede pasar a «${etiquetaEstado(nuevo)}» (solo desde ${desde[nuevo].map(etiquetaEstado).join(', ')}).`)
    if (nuevo === 'anulada' && !confirm(`¿Anular ${validas.length} petición(es)?`)) return
    setEnBloque(true)
    setHecho(null)
    onError(null)
    const r = await enGrupos(validas, async (t, nums) => {
      const { data, error } = await supabase
        .from('peticion')
        .update({ estado: nuevo, actualizado_en: new Date().toISOString() })
        .eq('tienda_terminal_codigo', t)
        .in('numero', nums)
        .in('estado', desde[nuevo])
        .select('numero')
      return { n: data?.length ?? 0, error: error?.message ?? null }
    })
    setEnBloque(false)
    if (r.error) onError(r.error)
    setHecho(`${r.n} petición(es) pasadas a «${etiquetaEstado(nuevo)}»${otras ? `; ${otras} no se tocan (su estado no lo permite)` : ''}.`)
    setMarcadas(new Set())
    cargar(estados)
  }

  async function eliminarMarcadas() {
    if (!filasMarcadas.length) return
    setEnBloque(true)
    setHecho(null)
    onError(null)
    // Las que ya van en un pedido a proveedor no se eliminan: se anulan (como en la ficha de la petición).
    const conPedido = new Set<string>()
    await enGrupos(filasMarcadas, async (t, nums) => {
      const { data, error } = await supabase.from('peticion_tramitacion').select('numero').eq('tienda_terminal_codigo', t).in('numero', nums)
      for (const x of data ?? []) conPedido.add(`${t}/${x.numero}`)
      return { n: 0, error: error?.message ?? null }
    })
    const borrables = filasMarcadas.filter((r) => !conPedido.has(r.key))
    setEnBloque(false)
    if (!borrables.length) return onError('Todas las marcadas van ya en un pedido a proveedor: no se pueden eliminar, anúlalas.')
    if (!confirm(`¿Eliminar ${borrables.length} petición(es)? No se puede deshacer.${conPedido.size ? ` Otras ${conPedido.size} van ya en un pedido y no se eliminan (anúlalas).` : ''}`)) return
    setEnBloque(true)
    const r = await enGrupos(borrables, async (t, nums) => {
      const { data, error } = await supabase.from('peticion').delete().eq('tienda_terminal_codigo', t).in('numero', nums).select('numero')
      return { n: data?.length ?? 0, error: error?.message ?? null }
    })
    setEnBloque(false)
    if (r.error) onError(r.error)
    setHecho(`${r.n} petición(es) eliminadas${conPedido.size ? `; ${conPedido.size} no, porque van en un pedido (anúlalas)` : ''}.`)
    setMarcadas(new Set())
    cargar(estados)
  }

  const toggle = (v: string) =>
    setEstados((s) => {
      const n = new Set(s)
      if (n.has(v)) n.delete(v)
      else n.add(v)
      return n
    })

  useEffect(() => {
    setProbable(null)
    if (!actual || !actual.gw || actual.origenNumero != null || !actual.cliente || !actual.articulo) return
    const cliente = actual.cliente.split(' · ')[0].trim()
    if (!cliente) return
    let cancel = false
    const hasta = String(actual.fecha ?? '').slice(0, 10)
    ;(async () => {
      // Pedidos de GeminisWin (copia gw_pedido_cliente): las peticiones de GeminisWin salen de pedidos de GeminisWin.
      let q = supabase.from('gw_pedido_cliente_linea').select('oficina, id_pedido, fecha').eq('articulo_codigo', actual.articulo).order('fecha', { ascending: false }).limit(40)
      if (hasta) q = q.lte('fecha', hasta)
      const { data: lineas } = await q
      if (cancel || !lineas?.length) return
      const numeros = [...new Set(lineas.map((l) => Number(l.id_pedido)))]
      const { data: cabs } = await supabase.from('gw_pedido_cliente').select('oficina, id_pedido').eq('cliente_codigo', cliente).in('id_pedido', numeros)
      if (cancel || !cabs?.length) return
      const claves = new Set(cabs.map((c) => `${c.oficina}/${c.id_pedido}`))
      const l = lineas.find((x) => claves.has(`${x.oficina}/${x.id_pedido}`))
      if (l) setProbable({ tienda: l.oficina as string, numero: Number(l.id_pedido) })
    })()
    return () => {
      cancel = true
    }
  }, [actual])

  const pedidoCliente = !!actual && ((!!actual.origenTienda && actual.origenNumero != null && ['PE', 'VT'].some((t) => (actual.origenTipo ?? '').toUpperCase().startsWith(t))) || !!probable)

    const nInt = (n: number) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: 2 })
    const cab = (key: string, texto: string, right = false) => (
      <th className={`px-2 py-2.5 ${right ? 'text-right' : ''}`}>
        <button
          type="button"
          onClick={() => setOrd((o) => (o?.key === key ? (o.asc ? { key, asc: false } : null) : { key, asc: true }))}
          className="inline-flex items-center gap-1 uppercase hover:text-[#1b2540]"
        >
          {texto}
          {ord?.key === key ? (ord.asc ? ' ▲' : ' ▼') : ''}
        </button>
      </th>
    )
    const datoM = (label: string, valor: string | null | undefined) => (
      <div className="min-w-0">
        <div className="text-[12px] text-[#5b6680]">{label}</div>
        <div className="truncate text-[14px] font-semibold text-[#1b2540]" title={valor ?? ''}>
          {valor || '—'}
        </div>
      </div>
    )
    const accion = 'inline-flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[13px] font-semibold hover:bg-white/20 disabled:opacity-40'
    const erpEnLista = filas.filter((r) => !r.gw)
    const todasMarcadas = erpEnLista.length > 0 && erpEnLista.every((r) => marcadas.has(r.key))
    const tarjeta = 'rounded-2xl border border-[#e1e7f3] bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)]'
    const pastilla = 'inline-flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3.5 text-[14px] font-semibold text-[#1b2540] hover:bg-[#f1f5fd] disabled:opacity-40'
    const abrirOrigen = () => {
      if (!actual) return
      const esVenta = (actual.origenTipo ?? '').toUpperCase().startsWith('V')
      if (actual.gw && actual.origenTienda && actual.origenNumero != null) setDocGw({ tipo: esVenta ? 'venta' : 'pedido', oficina: actual.origenTienda, numero: actual.origenNumero })
      else if (actual.origenTienda && actual.origenNumero != null) navigate(`/${(actual.origenTipo ?? '').toUpperCase().startsWith('VT') ? 'ventas' : 'pedidos'}/${encodeURIComponent(actual.origenTienda)}/${actual.origenNumero}`)
      else if (probable) setDocGw({ tipo: 'pedido', oficina: probable.tienda, numero: probable.numero })
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 text-[#1b2540]">
        <div className="flex flex-none flex-wrap items-center gap-2" role="group" aria-label="Estados que se ven">
          {ESTADOS_PETICION.map((e) => {
            const on = estados.has(e.value)
            return (
              <button
                key={e.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(e.value)}
                title="Pulsa para ver u ocultar este estado (ninguno marcado = todos)"
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors ${on ? 'border-[#1b2540] bg-[#1b2540] text-white' : 'border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full border border-black/10" style={{ background: e.bg }} />
                {e.label}
              </button>
            )
          })}
          <span className="flex-1" />
          <label className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px]">
            <Search size={15} className="text-[#7a849c]" aria-hidden />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Artículo, proveedor o cliente" aria-label="Buscar" className="w-[210px] bg-transparent outline-none" />
          </label>
        </div>

        {ACCIONES_EN_BLOQUE && filasMarcadas.length > 0 && (
          <div className="sticky top-0 z-20 flex flex-none flex-wrap items-center gap-2 rounded-2xl bg-[#1b2540] px-4 py-2.5 text-white shadow-lg" role="toolbar" aria-label="Acciones con las marcadas">
            <b className="mr-1 text-[14px]">{filasMarcadas.length} marcada{filasMarcadas.length === 1 ? '' : 's'}</b>
            <button type="button" disabled={enBloque} onClick={() => void cambiarEstado('atendida')} className={accion}>
              <CheckCheck size={15} /> Atendidas
            </button>
            <button type="button" disabled={enBloque} onClick={() => void cambiarEstado('pendiente')} className={accion}>
              <RotateCcw size={15} /> Volver a pendiente
            </button>
            <button type="button" disabled={enBloque} onClick={() => void cambiarEstado('anulada')} className={accion}>
              <Ban size={15} /> Anular
            </button>
            <button type="button" disabled={enBloque} onClick={() => void eliminarMarcadas()} className={`${accion} hover:bg-[#c42b1c]!`}>
              <Trash2 size={15} /> Eliminar
            </button>
            {enBloque && <span className="text-[13px] opacity-80">Un momento…</span>}
            <button type="button" onClick={() => setMarcadas(new Set())} className="ml-auto inline-flex h-8 items-center gap-1 rounded-full px-2 text-[13px] opacity-80 hover:opacity-100" title="Quitar las marcas">
              <X size={15} /> Desmarcar
            </button>
          </div>
        )}
        {hecho && (
          <p role="status" className="flex-none rounded-xl border border-[#b7dfc0] bg-[#effaf1] px-3 py-2 text-[14px] font-semibold text-[#185a18]">
            {hecho}
          </p>
        )}
        <div className={`${tarjeta} min-h-0 flex-1 overflow-auto`}>
          <table
            className="w-full min-w-[980px] border-collapse text-[14px]"
            tabIndex={0}
            aria-label="Peticiones de clientes"
            onKeyDown={(ev) => {
              if (ev.key === 'ArrowDown') (ev.preventDefault(), setSel((i) => Math.min(filas.length - 1, i + 1)))
              else if (ev.key === 'ArrowUp') (ev.preventDefault(), setSel((i) => Math.max(0, i - 1)))
              else if (ev.key === 'Enter' && actual) navigate(`/articulos/${encodeURIComponent(actual.articulo)}`)
            }}
          >
            <thead className="sticky top-0 z-10 bg-white">
              <tr className="border-b border-[#e1e7f3] text-left text-[11px] font-bold tracking-wide text-[#5b6680]">
                {ACCIONES_EN_BLOQUE && <th className="w-10 pl-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer"
                    aria-label="Marcar todas las de la lista"
                    title="Marcar o desmarcar todas las de la lista (las de GeminisWin no)"
                    checked={todasMarcadas}
                    onChange={() => setMarcadas(todasMarcadas ? new Set() : new Set(filas.filter((r) => !r.gw).map((r) => r.key)))}
                  />
                </th>}
                {cab('descripcion', 'Artículo')}
                {cab('estado', 'Estado')}
                {cab('proveedor', 'Proveedor')}
                {cab('fecha', 'Pedida el')}
                {cab('cantidad', 'Pedidas', true)}
                {cab('tramitada', 'Tramitadas', true)}
                {cab('stock', 'Stock', true)}
                {cab('udsPed', 'En camino', true)}
              </tr>
            </thead>
            <tbody>
              {filas.map((r, i) => {
                const e = ESTADOS_PETICION.find((x) => x.value === r.estado)
                return (
                  <tr
                    key={r.key}
                    onClick={() => setSel(i)}
                    onDoubleClick={() => navigate(`/articulos/${encodeURIComponent(r.articulo)}`)}
                    aria-selected={i === sel}
                    className={`cursor-pointer border-b border-[#eef2f8] last:border-0 ${i === sel ? 'bg-[#e8eefc]' : 'hover:bg-[#f6f9ff]'}`}
                  >
                    {ACCIONES_EN_BLOQUE && <td className="pl-3" onClick={(ev) => ev.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-30"
                        disabled={r.gw}
                        title={r.gw ? 'Las de GeminisWin se cambian en GeminisWin' : 'Marcar para una acción en bloque'}
                        aria-label={`Marcar ${r.descripcion}`}
                        checked={marcadas.has(r.key)}
                        onChange={() =>
                          setMarcadas((m) => {
                            const n = new Set(m)
                            if (n.has(r.key)) n.delete(r.key)
                            else n.add(r.key)
                            return n
                          })
                        }
                      />
                    </td>}
                    <td className="max-w-[420px] px-3 py-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${r.gw ? 'bg-[#eef0f4] text-[#4b5563]' : 'bg-[#e3f3e3] text-[#1A5C1A]'}`}
                          title={r.gw ? 'Hecha en GeminisWin (solo consulta)' : 'Hecha en el ERP'}
                        >
                          {r.gw ? 'GEMINIS' : 'ERP'}
                        </span>
                        <span className="truncate font-semibold" title={r.descripcion}>{r.descripcion}</span>
                      </div>
                      <div className="text-[12px] tabular-nums text-[#7a849c]">
                        {r.articulo}
                        {r.cliente ? ` · ${r.cliente}` : ''}
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <span className="whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold" style={{ background: e?.bg ?? '#eceef1', color: e?.fg ?? '#1b2540' }}>
                        {etiquetaEstado(r.estado)}
                      </span>
                    </td>
                    <td className="px-2 py-2 tabular-nums">{r.proveedor ?? '—'}</td>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{fechaEs(r.fecha)}</td>
                    <td className="px-2 py-2 text-right font-semibold tabular-nums">{nInt(r.cantidad)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.tramitada ? nInt(r.tramitada) : '—'}</td>
                    <td className={`px-2 py-2 text-right tabular-nums ${r.stock <= 0 ? 'font-bold text-[#c42b1c]' : ''}`}>{nInt(r.stock)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.udsPed ? nInt(r.udsPed) : '—'}</td>
                  </tr>
                )
              })}
              {!filas.length && (
                <tr>
                  <td colSpan={ACCIONES_EN_BLOQUE ? 9 : 8} className="px-4 py-10 text-center text-[#5b6680]">
                    {cargando ? 'Buscando…' : 'No hay peticiones con este filtro.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="grid flex-none gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className={`${tarjeta} p-4`}>
            <h3 className="mb-2 text-[15px] font-bold">Pedidos a proveedor con esta petición</h3>
            {filasT.length ? (
              <ul className="flex flex-col gap-1.5">
                {filasT.map((t) => (
                  <li key={t.key}>
                    <button
                      type="button"
                      onClick={() => navigate(`/${t.gw ? 'pedidos-geminiswin' : 'pedidos-proveedor'}/${encodeURIComponent(t.of)}/${t.numPed}`)}
                      className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl border border-[#e1e7f3] px-3 py-2 text-left text-[13px] hover:bg-[#f6f9ff]"
                    >
                      <b className="tabular-nums">
                        <ShoppingCart size={14} className="mr-1 inline text-[#1d3a8a]" aria-hidden />
                        {t.of}-{t.numPed}
                      </b>
                      <span className="text-[#5b6680]">{t.proveedor ?? ''}</span>
                      <span className="tabular-nums">{nInt(t.cantidad)} uds</span>
                      <span className="text-[#5b6680]">pedido {fechaEs(t.fecha) || '—'}</span>
                      {t.recepcion ? <span className="font-semibold text-[#15803d]">recibido {fechaEs(t.recepcion)}</span> : t.prevista ? <span className="text-[#5b6680]">llega {fechaEs(t.prevista)}</span> : null}
                      {t.entrega && <span className="font-semibold text-[#1d3a8a]">entregado {fechaEs(t.entrega)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-[#5b6680]">{actual ? 'Todavía no va en ningún pedido.' : 'Elige una petición.'}</p>
            )}
          </section>
          <section className={`${tarjeta} grid grid-cols-2 gap-x-4 gap-y-2.5 p-4 sm:grid-cols-3`}>
            <h3 className="col-span-full text-[15px] font-bold">Datos de la petición</h3>
            {datoM('Pedida el', fechaHoraEs(actual?.fecha))}
            {datoM('Entrega prevista', fechaHoraEs(actual?.prevista))}
            {datoM('Cliente', actual?.cliente)}
            {datoM('Origen', actual?.origenTienda ? `${actual.origenTipo ?? ''} ${actual.origenTienda}-${actual.origenNumero ?? ''}` : actual?.origenTipo)}
            {datoM('Empleado', actual?.empleado)}
            {datoM('Vendedor', actual?.vendedor)}
            <div className="col-span-full">{datoM('Concepto', actual?.concepto)}</div>
          </section>
        </div>

        <div className="flex flex-none flex-wrap items-center gap-2">
          <button type="button" className={pastilla} disabled={!pedidoCliente} onClick={abrirOrigen}
            title={actual && actual.origenNumero == null && probable ? `GeminisWin no dice de dónde viene: se abre el pedido/presupuesto ${probable.tienda}/${probable.numero} del mismo cliente con este artículo (probable)` : 'Abrir el pedido de cliente o la venta que originó la petición'}>
            <Link2 size={15} className="text-[#1d3a8a]" /> Pedido del cliente
          </button>
          <button type="button" className={pastilla} disabled={!actual} onClick={() => actual && navigate(`/articulos/${encodeURIComponent(actual.articulo)}`)}>
            <Package size={15} className="text-[#1d3a8a]" /> Artículo
          </button>
          <button type="button" className={pastilla} disabled={!actual || actual.gw} onClick={() => actual && navigate(`/peticiones/${encodeURIComponent(actual.tienda)}/${actual.numero}`)}
            title={actual?.gw ? 'Las peticiones de GeminisWin se abren en GeminisWin' : 'Abrir la ficha de la petición'}>
            <Link2 size={15} className="text-[#1d3a8a]" /> Ficha de la petición
          </button>
          <button type="button" className={`${pastilla} relative`} onClick={() => setImprimirResueltas(true)}
            title="Peticiones resueltas (la mercancía ya llegó) separadas por proveedor, para imprimirlas y que el almacén las prepare para reparto">
            <Printer size={15} className="text-[#1d3a8a]" /> Imprimir resueltas
            <Globo n={resueltasNuevas} className="absolute -right-2 -top-2" />
          </button>
          <span className="ml-auto text-[13px] text-[#5b6680]" role="status">
            {cargando ? 'Buscando…' : `${filas.length} peticiones`}
          </span>
        </div>

        {imprimirResueltas && <ImprimirResueltasDialog onClose={() => setImprimirResueltas(false)} />}
        {docGw && <VentaGeminisDialog tipo={docGw.tipo} oficina={docGw.oficina} numero={docGw.numero} onClose={() => setDocGw(null)} />}
      </div>
    )
}
