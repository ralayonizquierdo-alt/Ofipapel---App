import { puntoOComa } from '../../../lib/numeroTecleado'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as KeyboardEventReact, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Binoculars, Check, FilePen, Mail, FilePlus2, FileSearch, PackagePlus, FileSpreadsheet, FileX2, HelpCircle, Sheet, Wallet, X } from 'lucide-react'
import { useRevisarGemma } from '../gestor2/RevisarParaGemma'
import { supabase } from '../../../lib/supabase'
import { leerPreciosVenta, type PrecioVentaPedido } from '../../../lib/excelGeminiswin'
import { avisoNumero, dejarAvisoNumero, tomarAvisoNumero, useProximoNumero } from '../../../lib/proximoNumero'
import { aplicarArticulo, tocarLinea, type LineaEnEdicion } from '../../../lib/lineaEnEdicion'
import { ahoraTrabajo, fechaTrabajo, tiendaDeTrabajo } from '../../../lib/sesionTrabajo'
import { textoRegistro, useNavRegistro, type NavDir } from '../../../components/gw/useNavRegistro'
import { useAuth } from '../../../lib/AuthContext'
import { useNexaContexto } from '../../../nexa/contexto'
import { GwDate, GwInput, GwLookupButton, GwNumber, GwSelect, GwTextArea, GwWindow, formatGw } from '../../../components/gw'
import { GwLookupDialog, type GwLookupColumn } from '../../../components/gw/GwLookupDialog'
import { modalAlPulsar } from '../../../components/gw/teclado'
import { GwCampoBusqueda } from '../../../components/gw/GwCampoBusqueda'
import { gwConCeros, useListaOrdenada, type GwListaOrdenadaDef } from '../../../components/gw/GwListaOrdenada'
import { buscarArticulo } from '../../ventas/pedidos/precios'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'
import { GwVentanaFlotante } from '../../../components/gw/GwVentanaFlotante'
import { CompraBar } from './CompraBar'
import { asuntoPedido, cargarLogoPdf, cuerpoPedido, nombrePdfPedido, pdfPedidoProveedor, type LineaPdfPedido } from './pedidoProveedorPdf'
import { GastosAdicionalesCompra } from './GastosAdicionalesCompra'
import { camposTotales, lineasDeSinAlta, recalcularTotalesPedido } from './totales'
import {
  CAB_COMPRA_COLS,
  ESTADOS_COMPRA,
  ESTADOS_COMPRA_USO,
  GASTO_COMPRA_COLS,
  LINEA_COMPRA_COLS,
  compararLineas,
  enOrdenDeDocumento,
  type OrdenLineas,
  actualizarCompra,
  calcularCompra,
  ALMACEN_COMPRAS,
  gastoSinDatos,
  gastoVacio,
  netoLinea,
  r3,
  subLinea,
  totalesGastos,
  type CabeceraCompra,
  type ConceptoGasto,
  type GastoCompra,
  type LineaCompra,
} from './compras'

// Ficha «Compras» (Compras → Pedidos a Proveedores) de GeminisWin: pedido y albarán de proveedor
// en el mismo documento. «Actualizado» entra el stock y recalcula los costes del artículo.
// Con `rapida` es «Creación rápida de pedidos»: el mismo documento con letra grande y sin
// transporte, pagos, gastos ni canon.
// «Otros gastos adicionales» abre la ventana «Gastos adicionales - Compras» (GastosAdicionalesCompra).

/** Cómo se usa la pantalla (enlace «Operativa» de la barra de estado). */
const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Hacer una compra',
    pasos: [
      'Pulsa Nuevo (F3), elige el proveedor y el almacén.',
      'Añade las líneas con «Nueva línea»: código, cantidad, precio y descuento.',
      'Cambiar las líneas: pulsa primero «Modificar». Después, un clic en cualquier casilla la abre; con ↑ y ↓ pasas a la misma casilla de la línea de arriba o de abajo, y con ← y → a la de al lado. Lo escrito se queda al salir de la línea; Esc la deja como estaba. Se guarda con F1. En consulta, el clic y las flechas ↑ ↓ solo seleccionan la línea.',
      'Guarda con F1. El número se asigna al guardar.',
      'Orden de las líneas: doble clic en el título «Referencia» o «Descripción» las ordena por esa columna (la flecha ▲ marca cuál). Los pedidos creados desde una factura o importados de un documento salen en el orden del documento (sin flecha) mientras no lo cambies. Se queda guardado en el pedido y su Excel para GeminisWin sale en ese mismo orden.',
      'Artículo que aún no existe: con el pedido ya guardado, pulsa «Añadir artículo nuevo» (la caja con el +) y pon la referencia del proveedor, la descripción, la cantidad y el precio. Es lo que en GeminisWin se hace con el código 2 «ALTA NUEVA». El ERP le propone la descripción, el Fotógrafo le busca la foto y en el Excel de GeminisWin sale en amarillo para darlo de alta. Su importe suma en el total del pedido.',
      'Cuando llegue la mercancía, pulsa «Actualizado»: entra el stock, se recalculan los costes de los artículos y el pedido queda Liquidado.',
    ],
    notas: [
      'Estados (los que usa Ofipapel): Pendiente, creado o enviado al proveedor sin su propuesta todavía. Confirmado, propuesta recibida, comprobada y aceptada. Pend. confirmar, llegó con faltas o artículos que no hay y lo que falta queda en restos. Liquidado, llegó la mercancía, con sus gastos, y se actualizó para la venta.',
      'Número: escribe un número y pulsa Intro para ir a ese pedido; si es de GeminisWin, se abre en «Pedidos de GeminisWin (consulta)». Ctrl+Intro en Número, Fecha, Proveedor o Nombre abre la lista de todos los pedidos ordenada por ese campo.',
    ],
  },
  {
    titulo: 'Pedidos creados desde la factura (Integral Informática)',
    notas: [
      'Estos pedidos los crea E-milio al llegar la factura por correo: no hay que teclearlos.',
      'Debajo de las líneas sale el cuadro azul «Precios de venta para GeminisWin»: el PVP es el recomendado del proveedor, las tarifas 1 a 5 son ese PVP sin IGIC y la tarifa 6 lleva descuento según el margen (menos del 20 %, sin descuento; del 20 al 35 %, un 10 %; más del 35 %, un 15 %).',
      'Los portes de la factura van en «Gastos proveedor», no como línea.',
      'La familia de todo lo que se pide a Integral / Mándatelo, sobrepedidos y artículos nuevos, sale puesta sola: «A-Z Multiproducto (SOLO Mándatelo)» (839101), y las sillas y mesas en mobiliario (839102). Los productos de depósito de hogar (808075) y los obsequios web de Z-regalos (055050) ponlos tú a mano. Si en otro proveedor sale en rojo es que falta: ponla tú antes de mandar el pedido a Gemma. Si el pedido es de depósito de hogar, pulsa «Es un pedido de depósito (808075)» en el cuadro azul: pasa todos los artículos de la hoja a esa familia, menos los obsequios web.',
      'Puedes cambiar la familia de cualquier línea a mano (escribe parte del nombre o el código y elige de la lista); la que pongas tú no se vuelve a tocar. Si algún artículo es un regalo promocional, cámbiale a mano la familia y la descripción (con el importe mínimo) cuando el pedido esté cerrado.',
      'Al lado de la familia va la plantilla de beneficios de cada artículo. La propone el ERP con la más usada en los artículos parecidos (misma familia); en amarillo, para que la revises. Sale en la hoja PRECIOS VENTA del Excel, para que Gemma la ponga al dar de alta el artículo.',
      'En el Excel para GeminisWin esos precios van en la hoja «PRECIOS VENTA» y los artículos nuevos en «ARTICULOS NUEVOS».',
      'Si un artículo sale como nuevo y ya tiene código de Ofipapel, ponle su código en «¿Ya lo tenemos?», en su fila de «Artículos nuevos»: pulsa el que se propone o «Buscar código…». Pasa a línea normal en su sitio de la factura, con el precio del documento, y el ERP recuerda esa referencia para la próxima vez.',
      'Si un artículo sale como nuevo y en realidad es un sobrepedido de cliente, pulsa «Pasar a código 3» en su fila de «Artículos nuevos»: la referencia pasa a llevar RE-, no sube a la web y no se le busca foto. El mismo botón lo devuelve a artículo nuevo normal.',
      'Al revés: en una línea que va a un código 3 ya existente, el botón «3 → nuevo» (junto a la referencia) la pasa a artículo nuevo, con código propio.',
      'Todos los artículos de la factura se ven juntos en la rejilla y en el orden de la factura: los que ya existen, los de código 3 y, en amarillo, los nuevos.',
    ],
  },
  {
    titulo: 'Otros gastos adicionales (reparto de gastos)',
    pasos: [
      'Con la compra en alta o en modificación (F2), pulsa «Otros gastos adicionales». Al consultar, el botón está en gris.',
      'Rellena hasta tres documentos: concepto (AIEM, despacho, forfait…), nº de factura, importe e IGIC. El total se calcula solo.',
      'Marca «Pagado» y elige la forma de pago si ya está pagado.',
      'Cierra con F4 o «Cerrar» y guarda la compra con F1.',
    ],
    notas: [
      'El campo «IGIC» de cada concepto es un porcentaje: importe 2.000 con IGIC 7 da un total de 2.140. El IGIC en euros sale en la línea de totales.',
      'Los totales pasan a la fila «Otros gastos adicionales» del pie (importe, IGIC y total) y entran en el total de la compra.',
      'Al pulsar «Actualizado», el importe (sin IGIC) se reparte en el coste de los artículos, en proporción al importe de cada línea, junto con el transporte.',
      'Las cuentas contables (Partida y Contra Part.) solo se guardan: no generan asientos.',
      'Con la compra ya Actualizada, el importe y el IGIC de los gastos no se pueden cambiar, porque ya se repartieron en los costes.',
    ],
  },
  {
    titulo: 'Mandar el pedido al proveedor',
    pasos: [
      'Con el pedido guardado y en consulta (no en modificación), pulsa el sobre morado de la barra de líneas: «Borrador de correo al proveedor».',
      'El programa hace un PDF con la referencia, la descripción y la cantidad de cada línea (sin precios) y deja el correo en la carpeta Borradores del buzón de compras, con tu firma.',
      'Pulsa «Abrir en Outlook» (o búscalo en Borradores), escribe el correo del proveedor, revisa el texto y envíalo.',
    ],
    notas: [
      'Si el proveedor ya está repasado en Gestor 2.0 → «Correos de proveedores», el borrador sale con su correo de pedidos. Si no, sale SIN destinatario y lo pones tú.',
      'El número que ve el proveedor es el de GeminisWin. Si Gemma todavía no ha subido el pedido, el programa avisa y deja hacerlo con el número del ERP.',
      'Entran también las líneas del documento que no están dadas de alta, con la referencia y la descripción del proveedor.',
      'Puedes hacer el borrador las veces que quieras: cada vez se crea uno nuevo. Borra en Outlook los que no uses.',
    ],
  },
  {
    titulo: 'Canon',
    notas: ['El botón «Canon» solo se activa en alta o en modificación, igual que «Otros gastos adicionales». El canon de cada artículo se escribe en la columna «Canon» de su línea.'],
  },
  {
    titulo: 'Abonos (devoluciones al proveedor)',
    pasos: [
      'En alta o modificación, pulsa «Abono».',
      'El programa pregunta «¿Desea poner todas las cantidades en Negativo?». Con «Sí», todas las cantidades de las líneas pasan a negativo (también las que añadas después) y los totales se recalculan. Con «No», se quedan como están.',
      'Guarda con F1. Al pulsar «Actualizado», el stock de un abono siempre sale del almacén.',
    ],
  },
]

interface Tienda {
  codigo: string
  almacen_codigo: string | null
}

interface Codigo {
  codigo: string
  nombre: string
}

interface ProveedorInfo {
  codigo: string
  nombre: string
  forma_pago_codigo: string | null
  descuento_pie_pct: number | null
  no_aplica_impuesto2: boolean
  almacen_defecto_codigo: string | null
}

const ARTICULO_COMPRA_COLS =
  'codigo_interno, descripcion, codigo_compra_habitual, coste_puro, coste_neto, ultimo_descuento_compra_pct, igic_pct, impuesto2_pct, unidades_por_caja, cajas_por_bulto'

const LOOKUP_PROVEEDOR: GwLookupColumn[] = [
  { key: 'codigo', label: 'Código', width: 90 },
  { key: 'nombre', label: 'Nombre' },
  { key: 'nif', label: 'Nif', width: 110 },
]
const LOOKUP_ARTICULO: GwLookupColumn[] = [
  { key: 'codigo_interno', label: 'Código Interno', width: 120 },
  { key: 'codigo_compra_habitual', label: 'Código Compra', width: 120 },
  { key: 'descripcion', label: 'Descripción' },
]
const LOOKUP_PEDIDO: GwLookupColumn[] = [
  { key: 'tienda_terminal_codigo', label: 'Tienda', width: 60 },
  { key: 'numero', label: 'Número', width: 90 },
  { key: 'proveedor_codigo', label: 'Proveedor', width: 90 },
  { key: 'numero_factura_proveedor_externo', label: 'Nº Factura' },
  { key: 'estado', label: 'Estado', width: 120 },
]
const LOOKUP_CODIGO: GwLookupColumn[] = [
  { key: 'codigo', label: 'Código', width: 90 },
  { key: 'nombre', label: 'Nombre' },
]
const LOOKUP_FORMA_PAGO: GwLookupColumn[] = [
  { key: 'codigo', label: 'Código', width: 90 },
  { key: 'descripcion', label: 'Descripción' },
]

// Fecha de trabajo (Utilidades → Cambio de Fecha), por defecto hoy.
const eur = (v: number) => v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function hoy() {
  return fechaTrabajo()
}

function fechaHoraEs(v: string | null | undefined) {
  if (!v) return ''
  const d = new Date(v)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function vacia(tienda: Tienda | undefined): CabeceraCompra {
  return {
    tienda_terminal_codigo: tienda?.codigo ?? '01',
    numero: null,
    fecha_hora: ahoraTrabajo().toISOString(),
    proveedor_codigo: '',
    almacen_codigo: ALMACEN_COMPRAS, // siempre el 04 por defecto, sea cual sea la tienda (Rober, 7/12/2026)
    estado: 'pendiente',
    es_abono: false,
    numero_factura_proveedor_externo: null,
    fecha_solicitud: hoy(),
    fecha_prevista: null,
    fecha_factura: null,
    fecha_pago: null,
    fecha_vencimiento_1: null,
    fecha_recepcion: null,
    transportista_codigo: null,
    transporte_numero_factura: null,
    transporte_factura_pagada: false,
    transporte_forma_pago_codigo: null,
    transporte_fecha_pago: null,
    transporte_coste: 0,
    transporte_igic_pct: 0,
    forma_pago_codigo: null,
    descuento_pie_pct: 0,
    igic_pie_pct: 0,
    gastos_proveedor: 0,
    gastos_proveedor_igic_pct: 0,
    otros_gastos: 0,
    otros_gastos_igic: 0,
    recibido: false,
    stock_movido: false,
    pagado: false,
    proveedor_pagado: false,
    no_pasar_contabilidad: false,
    observaciones: null,
  }
}

/** Línea con todas sus cantidades en negativo (abono). */
function lineaEnNegativo(l: LineaCompra): LineaCompra {
  const neg = (n: number) => (n ? -Math.abs(n) : 0)
  return { ...l, cantidad: neg(l.cantidad), cajas: neg(l.cajas), bultos: neg(l.bultos), bonificacion: neg(l.bonificacion) }
}

function lineaVacia(): LineaCompra {
  return {
    articulo_codigo: '',
    codigo_compra: '',
    descripcion: '',
    bultos: 0,
    cajas: 0,
    cantidad: 1,
    unidades_por_caja: 0,
    cajas_por_bulto: 0,
    coste_anterior: null,
    precio_compra: 0,
    descuento_pct: 0,
    igic_pct: 0,
    canon: 0,
    bonificacion: 0,
  }
}

const NUM_CAB: (keyof CabeceraCompra)[] = [
  'transporte_coste',
  'transporte_igic_pct',
  'descuento_pie_pct',
  'igic_pie_pct',
  'gastos_proveedor',
  'gastos_proveedor_igic_pct',
  'otros_gastos',
  'otros_gastos_igic',
]

// Ctrl+Intro (lista ordenada de GeminisWin) en Número, Fecha, Proveedor y Nombre: todos los pedidos ordenados por ese campo.
const defPedido = (campo: string, etiqueta: string): GwListaOrdenadaDef => ({
  fuente: 'pedido_proveedor',
  campo,
  etiqueta,
  que: 'Pedidos a proveedor',
  columnas: [
    { key: 'tienda_terminal_codigo', label: 'Ti.', width: 44 },
    { key: 'numero', label: 'Número', width: 90 },
    { key: 'fecha', label: 'Fecha', width: 100 },
    { key: 'proveedor_codigo', label: 'Proveedor', width: 90 },
    { key: 'proveedor_nombre', label: 'Nombre' },
    { key: 'estado', label: 'Estado', width: 120 },
    { key: 'total', label: 'Total', width: 110, decimales: 2 },
  ],
})
const ceros12 = (t: string | null) => (t && /^\d+$/.test(t.trim()) ? t.trim().padStart(12, '0') : t)
/** «20/11/2026» → «20261120» (la lista por fecha va como AAAAMMDDHHMM). */
const fechaOrden = (t: string | null) => {
  const m = t ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t.trim()) : null
  return m ? `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` : t
}

interface SinAltaWeb { linea: number; referencia: string | null; descripcion: string | null; descripcion_proveedor: string | null; cantidad: number; subir_web: boolean; precio: number | null; descuento_pct: number | null; igic_pct: number | null; canon: number | null; web_observaciones: string | null; marca_codigo: string | null; orden_documento: number | null }

const compararPorOrden = (orden: OrdenLineas | undefined) =>
  compararLineas<LineaCompra>(orden, (l) => l.codigo_compra || l.articulo_codigo || '', (l) => l.descripcion ?? '')
const ordenarLineas = (lineas: LineaCompra[], orden: OrdenLineas | undefined) =>
  orden === 'documento' ? enOrdenDeDocumento(lineas) : [...lineas].sort(compararPorOrden(orden))

/** Fila de pedido_proveedor_linea tal como la usa la ficha. */
const lineaDeFila = (l: Record<string, unknown>): LineaCompra => ({
  articulo_codigo: l.articulo_codigo as string,
  codigo_compra: l.codigo_compra as string | null,
  descripcion: l.descripcion as string | null,
  bultos: Number(l.bultos ?? 0),
  cajas: Number(l.cajas ?? 0),
  cantidad: Number(l.cantidad ?? 0),
  unidades_por_caja: Number(l.unidades_por_caja ?? 0),
  cajas_por_bulto: Number(l.cajas_por_bulto ?? 0),
  coste_anterior: l.coste_anterior == null ? null : Number(l.coste_anterior),
  precio_compra: Number(l.precio_compra ?? 0),
  descuento_pct: Number(l.descuento_pct ?? 0),
  igic_pct: Number(l.igic_pct ?? 0),
  canon: Number(l.canon ?? 0),
  bonificacion: Number(l.bonificacion ?? 0),
  orden_documento: (l.orden_documento as number | null | undefined) ?? null,
})

/** Artículo nuestro que podría ser uno de los «nuevos» del pedido (fn_pedido_nuevos_sugeridos). */
interface Sugerido { linea: number; articulo: string; descripcion: string | null; codigo_compra: string | null; coste: number | null }

export function PedidoProveedorFichaPage({ rapida = false }: { rapida?: boolean }) {
  const params = useParams()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const { session } = useAuth()
  const base = rapida ? '/creacion-rapida-pedidos' : '/pedidos-proveedor'
  // La ficha completa lleva la clave en la ruta; la creación rápida (ruta sin comodín), en la query.
  const resto = rapida
    ? search.get('nuevo')
      ? ['nuevo']
      : search.get('t') && search.get('n')
        ? [search.get('t') as string, search.get('n') as string]
        : []
    : (params['*'] ?? '').split('/').filter(Boolean)
  const esNuevo = resto[0] === 'nuevo'
  const claveTienda = !esNuevo && resto.length >= 2 ? decodeURIComponent(resto[0]) : null
  const claveNumero = !esNuevo && resto.length >= 2 ? Number(resto[1]) : null
  const rutaDoc = (k: { t: string; n: number }) =>
    rapida ? `${base}?t=${encodeURIComponent(k.t)}&n=${k.n}` : `${base}/${encodeURIComponent(k.t)}/${k.n}`
  const rutaNuevo = rapida ? `${base}?nuevo=1` : `${base}/nuevo`

  const [mode, setMode] = useState<'consulta' | 'edicion' | 'alta'>(esNuevo ? 'alta' : 'consulta')
  const [tiendas, setTiendas] = useState<Tienda[]>([])
  const [almacenes, setAlmacenes] = useState<Codigo[]>([])
  const [transportistas, setTransportistas] = useState<Codigo[]>([])
  const [formasPago, setFormasPago] = useState<Codigo[]>([])
  const [empleado, setEmpleado] = useState<string | null>(null)
  const [cab, setCab] = useState<CabeceraCompra | null>(null)
  const [orig, setOrig] = useState<{ cab: CabeceraCompra; lineas: LineaCompra[] } | null>(null)
  const [lineas, setLineas] = useState<LineaCompra[]>([])
  const [proveedor, setProveedor] = useState<ProveedorInfo | null>(null)
  const [orden, setOrden] = useState<'numero' | 'proveedor'>('numero')
  const [sel, setSel] = useState(0)
  // Artículo nuevo (fila amarilla) seleccionado en la rejilla: Supr lo quita (Rober, 28/12/2026).
  const [selNuevo, setSelNuevo] = useState<number | null>(null)
  const [editLinea, setEditLinea] = useState<LineaEnEdicion<LineaCompra> | null>(null)
  // Ctrl+Insert y el botón de línea nueva: la línea entra justo DEBAJO de la seleccionada, no al final.
  const [insertarEn, setInsertarEn] = useState<number | null>(null)
  // Ctrl+Intro en código o descripción: abre el buscador de artículos ya filtrado con lo escrito.
  const [filtroArticulo, setFiltroArticulo] = useState('')
  const [posicionarArticulo, setPosicionarArticulo] = useState(false)
  // Nº de la última carga de artículo pedida para la línea: una respuesta más antigua no manda.
  const cargaArticulo = useRef(0)
  /** Buscando el artículo de la línea abierta: hasta que llegue no se da por buena la línea. */
  const buscandoArticulo = useRef(false)
  /** Casilla de la línea (0 = referencia, 1 = descripción…) que coge el foco al abrirla: con ↑/↓ se sigue en la misma. */
  const [columnaLinea, setColumnaLinea] = useState(0)
  const [stockSel, setStockSel] = useState<number | null>(null)
  const [dialogo, setDialogo] = useState<null | 'proveedor' | 'almacen' | 'transportista' | 'forma_pago' | 'forma_pago_t' | 'articulo' | 'asignar' | 'buscar' | 'importar'>(null)
  const [importTexto, setImportTexto] = useState('')
  const [saving, setSaving] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const listaOrd = useListaOrdenada()
  const [cargando, setCargando] = useState(true)
  const [refresco, setRefresco] = useState(0)
  // «Otros gastos adicionales»: los tres bloques de la ventana «Gastos adicionales - Compras».
  const [conceptos, setConceptos] = useState<ConceptoGasto[]>([])
  /** Tabla «Documentos» (la misma de Caja); se relee cuando se cambia desde su ventana. */
  const cargarConceptos = useCallback(() => {
    supabase
      .from('concepto_gasto_compra')
      .select('id, codigo, descripcion, cuenta_partida, cuenta_contrapartida')
      .order('orden', { nullsFirst: false })
      .order('descripcion')
      .then(({ data }) => setConceptos((data ?? []) as ConceptoGasto[]))
  }, [])
  const [gastos, setGastos] = useState<GastoCompra[]>(() => [gastoVacio(), gastoVacio(), gastoVacio()])
  const [gastosOrig, setGastosOrig] = useState<GastoCompra[] | null>(null)
  // Bloques que ya están guardados (se vuelven a escribir aunque se hayan vaciado).
  const gastosGuardados = useRef<Set<number>>(new Set())
  const [ventanaGastos, setVentanaGastos] = useState(false)
  // Abono: pregunta «¿Desea poner todas las cantidades en Negativo?» y lo contestado.
  const [preguntaAbono, setPreguntaAbono] = useState(false)
  const [abonoNegativo, setAbonoNegativo] = useState(false)
  const [ayuda, setAyuda] = useState(false)

  const editing = mode !== 'consulta'
  const [recargaPedido, setRecargaPedido] = useState(0)
  const ro = !editing
  // En alta, el número que tendrá (se asigna de verdad al guardar).
  const proximo = useProximoNumero(mode === 'alta', cab?.tienda_terminal_codigo, 'pedido_proveedor')

  useEffect(() => {
    supabase
      .from('tienda_terminal')
      .select('codigo, almacen_codigo')
      .order('codigo')
      .then(({ data }) => setTiendas((data ?? []) as Tienda[]))
    supabase
      .from('almacen')
      .select('codigo, nombre')
      .order('codigo')
      .then(({ data }) => setAlmacenes((data ?? []) as Codigo[]))
    supabase
      .from('transportista')
      .select('codigo, nombre')
      .order('nombre')
      .then(({ data }) => setTransportistas((data ?? []) as Codigo[]))
    supabase
      .from('forma_pago')
      .select('codigo, descripcion')
      .eq('no_ver_en_compras', false)
      .order('descripcion')
      .then(({ data }) => setFormasPago((data ?? []).map((f) => ({ codigo: f.codigo as string, nombre: (f.descripcion as string) ?? '' }))))
    cargarConceptos()
    const uid = session?.user.id
    if (uid)
      supabase
        .from('empleado')
        .select('codigo')
        .eq('auth_user_id', uid)
        .maybeSingle()
        .then(({ data }) => setEmpleado(data?.codigo ?? null))
  }, [session?.user.id])

  // Navegación contra el servidor: solo el vecino (gt/lt + limit 1) y el recuento, nunca la lista.
  const nav = useNavRegistro<{ tienda_terminal_codigo: string; numero: number }>({
    tabla: 'pedido_proveedor',
    orden: orden === 'numero' ? ['tienda_terminal_codigo', 'numero'] : ['proveedor_codigo', 'numero', 'tienda_terminal_codigo'],
    actual:
      mode !== 'consulta' || !cab || cab.numero == null
        ? null
        : orden === 'numero'
          ? [cab.tienda_terminal_codigo, cab.numero]
          : [cab.proveedor_codigo, cab.numero, cab.tienda_terminal_codigo],
    select: 'tienda_terminal_codigo, numero',
  })
  const cargarClaves = nav.refrescar

  const cargarProveedor = useCallback(async (codigo: string) => {
    if (!codigo) {
      setProveedor(null)
      return null
    }
    const { data } = await supabase
      .from('proveedor')
      .select('codigo, nombre, forma_pago_codigo, descuento_pie_pct, no_aplica_impuesto2, almacen_defecto_codigo')
      .eq('codigo', codigo)
      .maybeSingle()
    setProveedor((data as ProveedorInfo | null) ?? null)
    return (data as ProveedorInfo | null) ?? null
  }, [])

  // Carga del documento: el de la URL, el último si no hay ninguno, o uno vacío en alta.
  useEffect(() => {
    let cancel = false
    async function run() {
      setCargando(true)
      setMensaje(tomarAvisoNumero())
      setEditLinea(null)
      setSel(0)
      setVentanaGastos(false)
      setPreguntaAbono(false)
      setAbonoNegativo(false)
      gastosGuardados.current = new Set()
      if (esNuevo) {
        setGastos([gastoVacio(), gastoVacio(), gastoVacio()])
        setGastosOrig(null)
        setCab(vacia(tiendas.find((t) => t.codigo === tiendaDeTrabajo(tiendas))))
        setOrig(null)
        setLineas([])
        setProveedor(null)
        setMode('alta')
        setCargando(false)
        return
      }
      let q = supabase.from('pedido_proveedor').select(CAB_COMPRA_COLS)
      if (claveTienda && claveNumero != null) q = q.eq('tienda_terminal_codigo', claveTienda).eq('numero', claveNumero)
      else q = q.order('fecha_hora', { ascending: false }).order('numero', { ascending: false })
      const { data } = await q.limit(1)
      if (cancel) return
      const raw = ((data ?? [])[0] as CabeceraCompra | undefined) ?? null
      if (!raw) {
        setCab(null)
        setOrig(null)
        setLineas([])
        setMode('consulta')
        setCargando(false)
        return
      }
      const c = { ...raw }
      for (const k of NUM_CAB) (c as unknown as Record<string, number>)[k] = Number(raw[k] ?? 0)
      const { data: ls } = await supabase
        .from('pedido_proveedor_linea')
        .select(LINEA_COMPRA_COLS)
        .eq('tienda_terminal_codigo', c.tienda_terminal_codigo)
        .eq('numero', c.numero)
        .order('linea')
      if (cancel) return
      const filasLeidas = (ls ?? []).map((l) => lineaDeFila(l as Record<string, unknown>))
      // Las líneas se enseñan por orden alfabético de descripción (Rober, 9/12/2026), venga el pedido de donde venga.
      // Con doble clic en «Referencia» o «Descripción» se cambia el orden; se guarda en el pedido (16/12/2026).
      const lns = ordenarLineas(filasLeidas, c.orden_lineas)
      // Gastos adicionales guardados (hasta tres bloques).
      const { data: gs } = await supabase
        .from('pedido_proveedor_gasto')
        .select(GASTO_COMPRA_COLS)
        .eq('tienda_terminal_codigo', c.tienda_terminal_codigo)
        .eq('numero', c.numero)
        .order('bloque')
      if (cancel) return
      const gts: GastoCompra[] = [gastoVacio(), gastoVacio(), gastoVacio()]
      for (const g of gs ?? []) {
        const b = Number(g.bloque)
        if (b < 1 || b > 3) continue
        gastosGuardados.current.add(b)
        gts[b - 1] = {
          concepto_id: g.concepto_id == null ? null : Number(g.concepto_id),
          descripcion: g.descripcion as string | null,
          pagado: !!g.pagado,
          forma_pago_codigo: g.forma_pago_codigo as string | null,
          numero_factura: g.numero_factura as string | null,
          importe: Number(g.importe ?? 0),
          igic_pct: Number(g.igic_pct ?? 0),
          igic: Number(g.igic ?? 0),
          cuenta_partida: g.cuenta_partida as string | null,
          cuenta_contrapartida: g.cuenta_contrapartida as string | null,
        }
      }
      // Compras anteriores a la ventana de gastos: su importe suelto va al primer bloque para no perderlo.
      if (!(gs ?? []).length && (c.otros_gastos || c.otros_gastos_igic)) gts[0] = { ...gts[0], importe: c.otros_gastos, igic: c.otros_gastos_igic, igic_pct: c.otros_gastos ? Math.round((c.otros_gastos_igic / c.otros_gastos) * 10000) / 100 : 0 }
      setGastos(gts)
      setGastosOrig(gts)
      // Una compra con todas sus cantidades en negativo ya contestó «Sí» en su día.
      setAbonoNegativo(c.es_abono && lns.length > 0 && lns.every((l) => l.cantidad < 0))
      setCab(c)
      setOrig({ cab: c, lineas: lns })
      cancelarLinea()
      setLineas(lns)
      setMode('consulta')
      await cargarProveedor(c.proveedor_codigo)
      if (!cancel) setCargando(false)
    }
    run()
    return () => {
      cancel = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esNuevo, claveTienda, claveNumero, tiendas.length, recargaPedido])

  const lineaSel = editLinea?.l ?? lineas[sel]

  // «Stock:» del pie: existencias del artículo de la línea seleccionada en el almacén del pedido.
  useEffect(() => {
    if (!lineaSel?.articulo_codigo || !cab?.almacen_codigo) {
      setStockSel(null)
      return
    }
    let cancel = false
    supabase
      .from('articulo_almacen_stock')
      .select('cantidad_actual')
      .eq('articulo_codigo', lineaSel.articulo_codigo)
      .eq('almacen_codigo', cab.almacen_codigo)
      .maybeSingle()
      .then(({ data }) => !cancel && setStockSel(Number(data?.cantidad_actual ?? 0)))
    return () => {
      cancel = true
    }
  }, [lineaSel?.articulo_codigo, cab?.almacen_codigo, refresco])

  // Expositores surtidos con desglose guardado (Gestor 2.0 → Expositores, 4/12/2026): bajo la línea se avisa de que en el Excel
  // de GeminisWin sale desglosado y de cuántos de sus artículos no están dados de alta. El pedido no cambia: al proveedor se le
  // pide el expositor.
  const [expositores, setExpositores] = useState<Record<string, { ref: string; n: number; nuevos: number }>>({})
  const claveExpositores = lineas.map((l) => `${l.articulo_codigo ?? ''}|${l.codigo_compra ?? ''}`).join(',')
  useEffect(() => {
    const arts = [...new Set(lineas.map((l) => l.articulo_codigo).filter((x): x is string => !!x))]
    const refs = [...new Set(lineas.map((l) => (l.codigo_compra ?? '').toUpperCase()).filter(Boolean))]
    if (!arts.length && !refs.length) {
      setExpositores({})
      return
    }
    let cancel = false
    const filtro = [arts.length ? `articulo_codigo.in.(${arts.map((a) => `"${a}"`).join(',')})` : '', refs.length ? `referencia.in.(${refs.map((r) => `"${r.replace(/"/g, '')}"`).join(',')})` : ''].filter(Boolean).join(',')
    supabase
      .from('compra_expositor')
      .select('referencia, articulo_codigo, compra_expositor_linea(articulo_codigo)')
      .or(filtro)
      .then(({ data }) => {
        if (cancel) return
        const m: Record<string, { ref: string; n: number; nuevos: number }> = {}
        for (const e of (data ?? []) as { referencia: string; articulo_codigo: string | null; compra_expositor_linea: { articulo_codigo: string | null }[] }[]) {
          const info = { ref: e.referencia, n: e.compra_expositor_linea.length, nuevos: e.compra_expositor_linea.filter((c) => !c.articulo_codigo).length }
          if (!info.n) continue
          if (e.articulo_codigo) m[`a:${e.articulo_codigo}`] = info
          m[`r:${e.referencia.toUpperCase()}`] = info
        }
        setExpositores(m)
      })
    return () => {
      cancel = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveExpositores])
  // Pedido importado del documento del proveedor (Gestor 2.0 → Importar pedido): las líneas sin artículo dado de alta van aparte
  // (pedido_proveedor_linea_sin_alta) y salen en amarillo en el Excel de GeminisWin.
  const [sinAlta, setSinAlta] = useState<SinAltaWeb[]>([])
  const [recargaSinAlta, setRecargaSinAlta] = useState(0)
  // «Añadir artículo nuevo» a mano (Rober, 16/12/2026): lo que en GeminisWin es la línea con el código 2 «ALTA NUEVA».
  const [nuevoArt, setNuevoArt] = useState<{ ref: string; desc: string; cant: string; precio: string; dto: string } | null>(null)
  const [guardandoNuevo, setGuardandoNuevo] = useState(false)
  const numEs = (t: string) => Number(puntoOComa(t))
  // Los artículos nuevos cuentan en el total del pedido: al añadir o quitar uno se guardan los totales.
  const guardarTotalesNuevos = async () => {
    if (!cab || cab.numero == null) return
    try {
      const campos = await recalcularTotalesPedido(cab.tienda_terminal_codigo, cab.numero)
      setCab((c) => (c ? { ...c, ...campos } : c))
    } catch (e) {
      setMensaje(`El artículo está, pero no se ha podido guardar el total: ${e instanceof Error ? e.message : ''}`)
    }
  }
  const anadirNuevo = async () => {
    if (!cab || cab.numero == null || !nuevoArt) return
    const cant = numEs(nuevoArt.cant)
    const precio = nuevoArt.precio.trim() ? numEs(nuevoArt.precio) : null
    const dto = nuevoArt.dto.trim() ? numEs(nuevoArt.dto) : 0
    if (!nuevoArt.ref.trim()) return setMensaje('Falta la referencia del proveedor.')
    if (!nuevoArt.desc.trim()) return setMensaje('Falta la descripción.')
    if (!(cant > 0)) return setMensaje('La cantidad tiene que ser mayor que cero.')
    if ((precio != null && !(precio >= 0)) || !(dto >= 0)) return setMensaje('Precio o descuento no válidos.')
    setGuardandoNuevo(true)
    const { error } = await supabase.rpc('fn_compras_pedido_anadir_nuevo', {
      p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_referencia: nuevoArt.ref, p_descripcion: nuevoArt.desc,
      p_cantidad: cant, p_precio: precio, p_descuento: dto,
    })
    setGuardandoNuevo(false)
    if (error) return setMensaje(`No se ha podido añadir: ${error.message}`)
    setMensaje(null)
    setNuevoArt({ ref: '', desc: '', cant: '', precio: '', dto: nuevoArt.dto })
    await guardarTotalesNuevos()
    setRecargaSinAlta((n) => n + 1)
  }
  /** IGIC y canon de un artículo nuevo (Rober, 29/12/2026): el canon digital va en la casilla de su artículo, no en
   *  una línea aparte, y lleva IGIC. */
  const cambiarNuevo = async (linea: number, campo: 'igic_pct' | 'canon', texto: string) => {
    if (!cab || cab.numero == null) return
    const v = texto.trim() ? numEs(texto) : 0
    if (!Number.isFinite(v) || v < 0) return setMensaje('Escribe un número válido.')
    const antes = Number(sinAlta.find((x) => x.linea === linea)?.[campo] ?? 0)
    if (antes === v) return
    const { error } = await supabase.from('pedido_proveedor_linea_sin_alta').update({ [campo]: v })
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo).eq('numero', cab.numero).eq('linea', linea)
    if (error) return setMensaje(`No se ha podido guardar: ${error.message}`)
    await guardarTotalesNuevos()
    setRecargaSinAlta((n) => n + 1)
  }
  const quitarNuevo = async (linea: number, ref: string | null) => {
    if (!cab || cab.numero == null || !confirm(`¿Quitar del pedido el artículo nuevo ${ref ?? ''}?`)) return
    const { error } = await supabase.from('pedido_proveedor_linea_sin_alta').delete()
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo).eq('numero', cab.numero).eq('linea', linea)
    if (error) return setMensaje(`No se ha podido quitar: ${error.message}`)
    await guardarTotalesNuevos()
    setRecargaSinAlta((n) => n + 1)
  }
  useEffect(() => {
    if (!cab || cab.numero == null) return setSinAlta([])
    let cancel = false
    supabase
      .from('pedido_proveedor_linea_sin_alta')
      .select('linea, referencia, descripcion, descripcion_proveedor, cantidad, subir_web, precio, descuento_pct, igic_pct, canon, web_observaciones, marca_codigo, orden_documento')
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
      .eq('numero', cab.numero)
      .order('linea')
      .then(({ data }) => !cancel && setSinAlta((data ?? []) as SinAltaWeb[]))
    return () => {
      cancel = true
    }
  }, [cab?.tienda_terminal_codigo, cab?.numero, recargaSinAlta])
  // Descripción web del artículo nuevo (Rober, 21/12/2026): la que Gemma pega en GeminisWin, «Observaciones para la Web».
  const guardarWebNuevo = async (linea: number, textoWeb: string) => {
    if (!cab || cab.numero == null) return
    if ((sinAlta.find((x) => x.linea === linea)?.web_observaciones ?? '') === textoWeb.trim()) return
    const { error } = await supabase.rpc('fn_compras_sin_alta_web', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_linea: linea, p_texto: textoWeb, p_por: 'manual' })
    if (error) window.alert(`No se ha podido guardar la descripción web: ${error.message}`)
    setRecargaSinAlta((n) => n + 1)
  }
  // Precios de venta de los pedidos creados desde la factura (Integral Informática): los pone Gemma en GeminisWin.
  const [preciosVenta, setPreciosVenta] = useState<PrecioVentaPedido[]>([])
  const [recargaPrecios, setRecargaPrecios] = useState(0)
  useEffect(() => {
    if (!cab || cab.numero == null) return setPreciosVenta([])
    let cancel = false
    void leerPreciosVenta(cab.tienda_terminal_codigo, cab.numero).then((d) => !cancel && setPreciosVenta(d))
    return () => {
      cancel = true
    }
  }, [cab?.tienda_terminal_codigo, cab?.numero, recargaPrecios])
  // Familias, para poner o cambiar la de cada sobrepedido (solo se leen si el pedido tiene hoja de precios).
  const [familiasVenta, setFamiliasVenta] = useState<{ codigo: string; descripcion: string | null }[]>([])
  const hayPreciosVenta = preciosVenta.length > 0
  useEffect(() => {
    if (!hayPreciosVenta || familiasVenta.length) return
    void supabase.from('familia').select('codigo, descripcion').order('codigo').limit(3000).then(({ data }) => setFamiliasVenta((data ?? []) as { codigo: string; descripcion: string | null }[]))
  }, [hayPreciosVenta, familiasVenta.length])
  const nombreFamiliaVenta = (cod: string | null) => (cod ? (familiasVenta.find((x) => x.codigo === cod)?.descripcion ?? '') : '')
  async function cambiarFamiliaVenta(orden: number, valor: string) {
    if (!cab || cab.numero == null) return
    const cod = valor.split('·')[0].trim()
    const { error } = await supabase.rpc('fn_compras_precio_venta_familia', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_orden: orden, p_familia: cod })
    if (error) setMensaje(`No se ha cambiado la familia: ${error.message}`)
    setRecargaPrecios((n) => n + 1)
  }
  // Pedido de depósito de Integral / Mándatelo: toda la hoja a la familia 808075 (Rober, 23/12/2026).
  async function pedidoDeDeposito() {
    if (!cab || cab.numero == null) return
    const { data, error } = await supabase.rpc('fn_compras_precio_venta_deposito', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero })
    if (error) setMensaje(`No se ha cambiado la familia: ${error.message}`)
    else setMensaje(`Pedido de depósito: ${(data as { cambiadas: number }).cambiadas} artículo(s) pasados a la familia 808075. Los obsequios web no se tocan.`)
    setRecargaPrecios((n) => n + 1)
  }
  // Plantillas de beneficios, para la casilla de cada fila de la hoja de precios.
  const [plantillasVenta, setPlantillasVenta] = useState<{ codigo: string; descripcion: string | null }[]>([])
  useEffect(() => {
    if (!hayPreciosVenta || plantillasVenta.length) return
    void supabase.from('plantilla_tarifa').select('codigo, descripcion').order('codigo').limit(500).then(({ data }) => setPlantillasVenta((data ?? []) as { codigo: string; descripcion: string | null }[]))
  }, [hayPreciosVenta, plantillasVenta.length])
  async function cambiarPlantillaVenta(orden: number, valor: string) {
    if (!cab || cab.numero == null) return
    const { error } = await supabase.rpc('fn_compras_precio_venta_plantilla', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_orden: orden, p_plantilla: valor.trim() })
    if (error) setMensaje(`No se ha cambiado la plantilla: ${error.message}`)
    setRecargaPrecios((n) => n + 1)
  }
  // En la web o no, de los artículos YA dados de alta (Rober, 9-10/12/2026).
  //  'gw'  = marcado «publicar en web» en GeminisWin: solo se indica (se quita a mano en GeminisWin).
  //  'erp' = publicado en la WEB NUEVA desde aquí (web_articulo.publicar): se puede quitar.
  //  'no'  = no está: pulsando «NO» se publica en la web nueva (GeminisWin y ofipapel.net no cambian).
  const codigosWeb = useMemo(() => [...new Set(lineas.map((l) => l.articulo_codigo).filter((c): c is string => !!c))].sort().join('|'), [lineas])
  const [enWeb, setEnWeb] = useState<Record<string, 'gw' | 'erp' | 'no'>>({})
  const [recargaWeb, setRecargaWeb] = useState(0)
  const publicarWeb = async (codigo: string, si: boolean) => {
    const pregunta = si
      ? 'Publicar este artículo en la web nueva.\n\nEn GeminisWin seguirá sin marcar (ofipapel.net no cambia). ¿Seguir?'
      : '¿Quitarlo de la web nueva?'
    if (!confirm(pregunta)) return
    const { data, error } = await supabase.rpc('fn_articulo_web_publicar', { p_codigo: codigo, p_si: si })
    if (error) setMensaje(`No se ha podido cambiar la web: ${error.message}`)
    else if ((data as { buscando_foto?: boolean } | null)?.buscando_foto) setMensaje(`${codigo}: publicado en la web. No tenía foto: el Fotógrafo la está buscando.`)
    setRecargaWeb((n) => n + 1)
  }
  useEffect(() => {
    const codigos = codigosWeb ? codigosWeb.split('|') : []
    if (!codigos.length) return setEnWeb({})
    let cancel = false
    void (async () => {
      const m: Record<string, 'gw' | 'erp' | 'no'> = {}
      for (let k = 0; k < codigos.length; k += 200) {
        const trozo = codigos.slice(k, k + 200)
        const [{ data }, { data: w }] = await Promise.all([
          supabase.from('articulo').select('codigo_interno, web_publicado').in('codigo_interno', trozo),
          supabase.from('web_articulo').select('articulo_codigo').eq('publicar', true).in('articulo_codigo', trozo),
        ])
        const erp = new Set(((w ?? []) as { articulo_codigo: string }[]).map((x) => x.articulo_codigo))
        for (const x of (data ?? []) as { codigo_interno: string; web_publicado: boolean | null }[])
          m[x.codigo_interno] = x.web_publicado ? 'gw' : erp.has(x.codigo_interno) ? 'erp' : 'no'
      }
      if (!cancel) setEnWeb(m)
    })()
    return () => {
      cancel = true
    }
  }, [codigosWeb, recargaWeb])
  // «Sube a la web» de los artículos nuevos (Rober, 9/12/2026): una a una o todas; se guarda al momento, sin «Modificar».
  // El Fotógrafo solo busca foto de las marcadas.
  const [guardandoWeb, setGuardandoWeb] = useState(false)
  const marcarWeb = async (lineasWeb: number[] | null, web: boolean) => {
    if (!cab || cab.numero == null) return
    setGuardandoWeb(true)
    const { error } = await supabase.rpc('fn_pedido_lineas_web', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_lineas: lineasWeb, p_web: web })
    setGuardandoWeb(false)
    if (error) setMensaje(`No se ha podido guardar «Sube a la web»: ${error.message}`)
    setRecargaSinAlta((n) => n + 1)
  }
  // Pasar un artículo nuevo a «código 3» (sobrepedido de cliente) o devolverlo a alta normal (Rober, 24/12/2026).
  const pasarCodigo3 = async (linea: number, si: boolean) => {
    if (!cab || cab.numero == null) return
    setGuardandoWeb(true)
    const { error } = await supabase.rpc('fn_compras_sin_alta_codigo3', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_linea: linea, p_si: si })
    setGuardandoWeb(false)
    if (error) setMensaje(`No se ha podido cambiar a código 3: ${error.message}`)
    setRecargaSinAlta((n) => n + 1)
  }
  // «Ya lo tenemos» (Rober, 2/1/2027): el artículo sale como nuevo pero ya tiene código de Ofipapel. Se le pone, pasa a
  // línea normal en su sitio y el ERP recuerda la referencia para los próximos documentos de ese proveedor.
  const [sugeridos, setSugeridos] = useState<Sugerido[]>([])
  const [asignando, setAsignando] = useState<SinAltaWeb | null>(null)
  const hayNuevos = sinAlta.length > 0
  useEffect(() => {
    setSugeridos([])
    if (!cab || cab.numero == null || !hayNuevos) return
    let vivo = true
    void supabase.rpc('fn_pedido_nuevos_sugeridos', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero }).then(({ data }) => vivo && setSugeridos((data ?? []) as Sugerido[]))
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cab?.tienda_terminal_codigo, cab?.numero, hayNuevos])
  const ponerCodigo = async (x: SinAltaWeb, articulo: string) => {
    if (!cab || cab.numero == null) return
    setGuardandoWeb(true)
    const { data: linea, error } = await supabase.rpc('fn_compras_nuevo_a_articulo', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_linea: x.linea, p_articulo: articulo })
    if (error) { setGuardandoWeb(false); return setMensaje(`No se ha podido poner el código: ${error.message}`) }
    // Se añade a lo que hay en pantalla, sin volver a leer el pedido: si se está modificando, no se pierde lo escrito.
    const { data: fila } = await supabase.from('pedido_proveedor_linea').select(LINEA_COMPRA_COLS)
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo).eq('numero', cab.numero).eq('linea', linea as number).maybeSingle()
    setSinAlta((v) => v.filter((n) => n.linea !== x.linea))
    if (fila) {
      const nueva = lineaDeFila(fila as Record<string, unknown>)
      setLineas((v) => ordenarLineas([...v, nueva], cab.orden_lineas))
      setOrig((o) => (o ? { ...o, lineas: ordenarLineas([...o.lineas, nueva], o.cab.orden_lineas) } : o))
    } else setMensaje('El código está puesto. Sal del pedido y vuelve a entrar para verlo.')
    await guardarTotalesNuevos()
    setGuardandoWeb(false)
    setRecargaSinAlta((n) => n + 1)
    setRecargaPrecios((n) => n + 1)
  }
  // Una línea casada con un código 3 pasa a artículo nuevo, para darle un código propio (Rober, 24/12/2026).
  const lineaANuevo = async (l: LineaCompra) => {
    if (!cab || cab.numero == null || !confirm(`¿Pasar «${l.descripcion ?? l.articulo_codigo}» a artículo nuevo? Dejará de ir al código 3 ${l.articulo_codigo}.`)) return
    setGuardandoWeb(true)
    const { data: fila } = await supabase.from('pedido_proveedor_linea').select('linea')
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo).eq('numero', cab.numero).eq('articulo_codigo', l.articulo_codigo).order('linea').limit(1)
    const linea = (fila ?? [])[0]?.linea as number | undefined
    const { error } = linea == null ? { error: { message: 'la línea ya no está en el pedido' } }
      : await supabase.rpc('fn_compras_linea_a_nuevo', { p_tienda: cab.tienda_terminal_codigo, p_numero: cab.numero, p_linea: linea })
    setGuardandoWeb(false)
    if (error) return setMensaje(`No se ha podido pasar a artículo nuevo: ${error.message}`)
    setRecargaPedido((n) => n + 1)
    setRecargaSinAlta((n) => n + 1)
    setRecargaPrecios((n) => n + 1)
  }
  // Los artículos nuevos se ven dentro de la rejilla, en amarillo (Rober, 24/12/2026): con el pedido en el orden del
  // documento, cada uno en su sitio de la factura; con otro orden, al final.
  const nuevosEn = (i: number): SinAltaWeb[] => {
    const enOrden = cab?.orden_lineas === 'documento'
    const pos = (x: SinAltaWeb) => {
      if (!enOrden || x.orden_documento == null) return lineas.length
      const k = lineas.findIndex((l) => l.orden_documento != null && l.orden_documento > (x.orden_documento as number))
      return k < 0 ? lineas.length : k
    }
    return sinAlta.filter((x) => pos(x) === i)
  }
  // Foto de cada artículo nuevo (Rober, 24/12/2026: «debería haber un check en la misma pantalla»): lo que tiene el
  // Fotógrafo para esa referencia, para saber sin salir del pedido si ya se puede liquidar en GeminisWin.
  const [fotos, setFotos] = useState<Record<string, string>>({})
  const refNormal = (t: string | null) => (t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const refsNuevos = sinAlta.map((x) => refNormal(x.referencia)).filter(Boolean).join(',')
  useEffect(() => {
    if (!cab?.proveedor_codigo || !refsNuevos) return setFotos({})
    let cancel = false
    const ver = () => supabase.from('foto_articulo_nuevo').select('ref_normal, estado')
      .eq('proveedor_codigo', cab.proveedor_codigo as string).in('ref_normal', refsNuevos.split(','))
      .then(({ data }) => {
        if (cancel) return
        const peso: Record<string, number> = { escrita: 5, emparejada: 4, aprobada: 4, revisar: 3, sin_foto: 2, descartada: 1, ya_tenia: 0 }
        const m: Record<string, string> = {}
        for (const r of (data ?? []) as { ref_normal: string; estado: string }[]) if ((peso[r.estado] ?? 0) >= (peso[m[r.ref_normal]] ?? -1)) m[r.ref_normal] = r.estado
        setFotos(m)
      })
    void ver()
    const t = window.setInterval(() => void ver(), 60_000) // el Fotógrafo trabaja solo: se refresca cada minuto
    return () => { cancel = true; window.clearInterval(t) }
  }, [cab?.proveedor_codigo, refsNuevos])
  const fotoDe = (x: SinAltaWeb): { texto: string; clase: string; ayuda: string } | null => {
    if (x.marca_codigo === 'SOBREPEDIDO') return { texto: 'Sin foto (cód. 3)', clase: 'bg-[#eee] text-[#555]', ayuda: 'Los artículos de código 3 no llevan foto.' }
    if (!x.subir_web) return { texto: 'No va a la web', clase: 'bg-[#eee] text-[#555]', ayuda: 'No está marcado para la web: no se le busca foto.' }
    const e = fotos[refNormal(x.referencia)]
    if (e === 'escrita') return { texto: '✓ Foto lista', clase: 'bg-[#e3f4e8] text-[#1e6b35]', ayuda: 'La foto ya está en la carpeta de Imágenes.' }
    if (e === 'aprobada' || e === 'emparejada') return { texto: 'Foto encontrada', clase: 'bg-[#e8f0fb] text-[#1f4fbf]', ayuda: 'Foto encontrada y aprobada; falta escribirla en la carpeta de Imágenes. No liquidar todavía.' }
    if (e === 'revisar') return { texto: 'Foto para revisar', clase: 'bg-[#fff0c2] text-[#7a4b00]', ayuda: 'El Fotógrafo ha encontrado una foto y espera tu visto bueno en Gestor 2.0 → Fotos.' }
    if (e === 'sin_foto' || e === 'descartada') return { texto: '✗ Falta foto', clase: 'bg-[#fde2e0] text-[#a11b12]', ayuda: 'Todavía no tiene foto. No liquidar en GeminisWin: subiría a la web sin imagen. Se puede subir a mano en Gestor 2.0 → Fotos.' }
    if (e === undefined) return Object.keys(fotos).length || (cab?.estado ?? 'pendiente') !== 'pendiente' ? { texto: 'Foto sin buscar', clase: 'bg-[#fbeedd] text-[#7a3e00]', ayuda: 'El Fotógrafo aún no tiene este artículo: empieza cuando el pedido se confirma.' } : null
    return null
  }
  const filaNuevo = (x: SinAltaWeb) => (
    <tr key={`nuevo-${x.linea}`} className={selNuevo === x.linea && !editLinea ? 'gw-selected' : 'bg-[#fff3c4]'}
      onClick={() => terminarLinea() && setSelNuevo(x.linea)} title="Artículo sin dar de alta: va en amarillo en el Excel de GeminisWin. Se cambia en el cuadro «Artículos nuevos», más abajo. Para quitarlo: pulsa encima y la tecla Supr.">
      <td className="truncate">
        <span className={`mr-1 inline-block rounded px-1 text-center text-[10px] font-bold leading-[14px] ${x.marca_codigo === 'SOBREPEDIDO' ? 'bg-[#e3ecff] text-[#1f4fbf]' : 'bg-[#f6d97a] text-[#6b4a00]'}`}>
          {x.marca_codigo === 'SOBREPEDIDO' ? 'CÓD. 3' : 'NUEVO'}
        </span>
        {x.referencia ?? ''}
      </td>
      <td className="truncate">
        {(() => { const ft = fotoDe(x); return ft ? <span className={`mr-1 inline-block rounded px-1 text-[10px] font-bold leading-[14px] ${ft.clase}`} title={ft.ayuda}>{ft.texto}</span> : null })()}
        {x.descripcion || x.descripcion_proveedor || ''}
      </td>
      <td /><td />
      <td className="text-right">{formatGw(x.cantidad, 3)}</td>
      <td />
      <td className="text-right">{x.precio != null ? formatGw(x.precio, 3) : ''}</td>
      <td className="text-right">{x.descuento_pct ? formatGw(x.descuento_pct, 2) : ''}</td>
      <td className="text-right">{x.igic_pct != null ? formatGw(x.igic_pct, 2) : ''}</td>
      {!rapida && <td className="text-right">{x.canon ? formatGw(x.canon, 3) : ''}</td>}
      <td />
      <td className="text-right">{formatGw(Number(x.cantidad) * Number(x.precio ?? 0) * (1 - Number(x.descuento_pct ?? 0) / 100), 2)}</td>
    </tr>
  )
  // Borrador de correo al proveedor (Rober, 08/12/2026): PDF con referencia, descripción y cantidad, en Borradores de
  // compras@ y sin destinatario hasta que estén repasados los correos de los proveedores.
  const [borrador, setBorrador] = useState<{ estado: 'haciendo' | 'hecho'; enlace?: string | null; para?: string[] } | null>(null)
  useEffect(() => setBorrador(null), [cab?.tienda_terminal_codigo, cab?.numero])
  const prepararBorrador = async () => {
    if (!cab || cab.numero == null || editing) return
    // El proveedor ve el número de GeminisWin (Rober, 08/12/2026). Solo existe cuando Gemma ya ha subido el pedido.
    const numDoc: number | string = gemma?.compra_gw?.trim() || cab.numero
    if (
      !gemma?.compra_gw?.trim() &&
      !confirm(`Este pedido todavía no está en GeminisWin, así que no tiene su número. ¿Hacer el borrador con el número del ERP (${cab.numero})?`)
    )
      return
    setMensaje(null)
    setBorrador({ estado: 'haciendo' })
    try {
      const { data: sa } = await supabase
        .from('pedido_proveedor_linea_sin_alta')
        .select('referencia, descripcion, descripcion_proveedor, cantidad')
        .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
        .eq('numero', cab.numero)
        .order('linea')
      const filas: LineaPdfPedido[] = [
        ...lineas.map((l) => ({ referencia: l.codigo_compra || l.articulo_codigo || '', descripcion: l.descripcion ?? '', cantidad: Number(l.cantidad) || 0 })),
        ...((sa ?? []) as { referencia: string | null; descripcion: string | null; descripcion_proveedor: string | null; cantidad: number }[]).map((x) => ({
          referencia: x.referencia ?? '',
          descripcion: x.descripcion_proveedor || x.descripcion || '',
          cantidad: Number(x.cantidad) || 0,
        })),
      ]
      if (!filas.length) throw new Error('El pedido no tiene líneas.')
      const nombreProv = proveedor?.nombre?.trim() || cab.proveedor_codigo
      const fecha = cab.fecha_hora ? new Date(cab.fecha_hora).toLocaleDateString('es-ES', { timeZone: 'Atlantic/Canary' }) : ''
      const pdf = pdfPedidoProveedor({ numero: numDoc, fecha, proveedor: nombreProv, lineas: filas, logo: await cargarLogoPdf() })
      const archivo = `pedidos/${cab.tienda_terminal_codigo}-${cab.numero}/${crypto.randomUUID()}.pdf`
      const { error: eSubir } = await supabase.storage.from('correo_proveedores').upload(archivo, pdf, { contentType: 'application/pdf' })
      if (eSubir) throw new Error(`No se ha podido subir el PDF: ${eSubir.message}`)
      const { data, error } = await supabase.functions.invoke('pedido-proveedor-borrador', {
        body: {
          tienda: cab.tienda_terminal_codigo,
          numero: cab.numero,
          archivo,
          asunto: asuntoPedido(numDoc),
          cuerpo: cuerpoPedido(nombreProv, numDoc, filas.length),
          nombre_pdf: nombrePdfPedido(numDoc),
          lineas: filas.length,
        },
      })
      if (error) throw new Error(error.message)
      if (!data?.ok) throw new Error(data?.error ?? 'No se ha podido crear el borrador.')
      setBorrador({ estado: 'hecho', enlace: data.enlace ?? null, para: (data.para as string[] | undefined) ?? [] })
    } catch (e) {
      setBorrador(null)
      setMensaje(e instanceof Error ? e.message : String(e))
    }
  }
  // Cola de Gemma (4/12/2026): el último Excel de GeminisWin sacado de este pedido y si Gemma ya lo ha subido.
  const [gemma, setGemma] = useState<{ estado: string; compra_gw: string | null; resultado: string | null; copiado_en: string | null } | null>(null)
  const [gemmaVer, setGemmaVer] = useState(0)
  const revision = useRevisarGemma((t) => (setMensaje(t), setGemmaVer((v) => v + 1)))
  useEffect(() => {
    if (!cab || cab.numero == null) return setGemma(null)
    let cancel = false
    supabase
      .from('compra_pedido_gw_envio')
      .select('estado, compra_gw, resultado, copiado_en')
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
      .eq('numero', cab.numero)
      .neq('estado', 'sustituido')
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }) => !cancel && setGemma(data as typeof gemma))
    return () => {
      cancel = true
    }
  }, [cab?.tienda_terminal_codigo, cab?.numero, gemmaVer])
  const expositorDe = (l: LineaCompra) => (l.articulo_codigo && expositores[`a:${l.articulo_codigo}`]) || expositores[`r:${(l.codigo_compra ?? '').toUpperCase()}`] || null

  const lineasCalculo = editLinea ? (editLinea.idx === 'nuevo' ? [...lineas, editLinea.l] : lineas.map((l, i) => (i === editLinea.idx ? editLinea.l : l))) : lineas
  const tot = useMemo(
    () =>
      calcularCompra(
        [...lineasCalculo, ...lineasDeSinAlta(sinAlta)],
        cab ?? { descuento_pie_pct: 0, igic_pie_pct: 0, gastos_proveedor: 0, gastos_proveedor_igic_pct: 0, transporte_coste: 0, transporte_igic_pct: 0, otros_gastos: 0, otros_gastos_igic: 0 },
      ),
    [lineasCalculo, cab, sinAlta],
  )

  // Contexto para NEXA («¿qué le falta a este pedido?»): el pedido guardado, en consulta.
  useNexaContexto(
    cab && cab.numero != null && mode === 'consulta'
      ? {
          documento: `${cab.es_abono ? 'Abono' : 'Pedido'} a proveedor ${cab.tienda_terminal_codigo}-${cab.numero}`,
          proveedor: cab.proveedor_codigo,
          nombreProveedor: proveedor?.nombre ?? null,
          almacen: cab.almacen_codigo,
          estado: ESTADOS_COMPRA.find((e) => e.v === cab.estado)?.t ?? cab.estado,
          fechaSolicitud: cab.fecha_solicitud,
          fechaPrevista: cab.fecha_prevista,
          fechaRecepcion: cab.fecha_recepcion,
          recibido: cab.recibido,
          stockActualizado: cab.stock_movido,
          facturaProveedor: cab.numero_factura_proveedor_externo,
          numeroLineas: lineas.length,
          lineas: lineas.slice(0, 40).map((l) => ({ articulo: l.articulo_codigo, codigoCompra: l.codigo_compra, descripcion: l.descripcion, cantidad: l.cantidad })),
          total: tot.total,
        }
      : null,
  )

  function patch(p: Partial<CabeceraCompra>) {
    setCab((c) => (c ? { ...c, ...p } : c))
  }

  // Forma de pago por defecto de los gastos adicionales: CONTADO, como en GeminisWin.
  const formaContado = useMemo(() => formasPago.find((f) => f.nombre.trim().toUpperCase() === 'CONTADO')?.codigo ?? null, [formasPago])

  /** Cambia un bloque de gastos y lleva los totales a la fila «Otros gastos adicionales» del pie. */
  function cambiarGasto(bloque: number, cambios: Partial<GastoCompra>) {
    // El IGIC en euros sale siempre de importe × %.
    const nuevos = gastos.map((g, i) => {
      if (i !== bloque - 1) return g
      const n = { ...g, ...cambios }
      return { ...n, igic: Math.round((n.importe || 0) * (n.igic_pct || 0)) / 100 }
    })
    setGastos(nuevos)
    const t = totalesGastos(nuevos)
    patch({ otros_gastos: t.importe, otros_gastos_igic: t.igic })
  }

  function abrirGastos() {
    if (!editing || !cab) return
    // La forma de pago sale en CONTADO en los bloques que aún no la tienen.
    setGastos((gs) => gs.map((g) => (g.forma_pago_codigo == null && gastoSinDatos(g) ? { ...g, forma_pago_codigo: formaContado } : g)))
    setVentanaGastos(true)
  }

  /** Botón «Abono»: al marcarlo pregunta si pone todas las cantidades en negativo. */
  function pulsarAbono() {
    if (!cab) return
    if (cab.es_abono) {
      patch({ es_abono: false })
      setAbonoNegativo(false)
      return
    }
    patch({ es_abono: true })
    setPreguntaAbono(true)
  }

  function responderAbono(si: boolean) {
    setPreguntaAbono(false)
    setAbonoNegativo(si)
    if (!si) return
    setLineas((ls) => ls.map(lineaEnNegativo))
    setEditLinea((e) => (e ? { ...e, l: lineaEnNegativo(e.l) } : e))
  }

  async function elegirProveedor(codigo: string) {
    const p = await cargarProveedor(codigo.trim())
    if (!p) {
      patch({ proveedor_codigo: codigo.trim() })
      if (codigo.trim()) setMensaje(`No existe el proveedor ${codigo.trim()}.`)
      return
    }
    setMensaje(null)
    patch({
      proveedor_codigo: p.codigo,
      forma_pago_codigo: p.forma_pago_codigo ?? cab?.forma_pago_codigo ?? null,
      descuento_pie_pct: Number(p.descuento_pie_pct ?? cab?.descuento_pie_pct ?? 0),
    })
  }

  /** Línea a partir del artículo: código, precio, dto. y coste neto anterior de este proveedor. */
  async function lineaDesdeArticulo(codigoInterno: string, previa: LineaCompra): Promise<LineaCompra | null> {
    const [{ data: a }, { data: ap }] = await Promise.all([
      supabase.from('articulo').select(ARTICULO_COMPRA_COLS).eq('codigo_interno', codigoInterno).maybeSingle(),
      supabase
        .from('articulo_proveedor')
        .select('codigo_compra, coste_puro, coste_neto, ultimo_descuento_pct')
        .eq('articulo_codigo', codigoInterno)
        .eq('proveedor_codigo', cab?.proveedor_codigo ?? '')
        .maybeSingle(),
    ])
    if (!a) return null
    const upc = Number(a.unidades_por_caja ?? 0)
    const cpb = Number(a.cajas_por_bulto ?? 0)
    // Los costes de este proveedor mandan; si están vacíos o a cero, los del artículo.
    const puro = Number(ap?.coste_puro ?? 0) || Number(a.coste_puro ?? 0)
    const anterior = Number(ap?.coste_neto ?? 0) || (a.coste_neto != null ? Number(a.coste_neto) : null)
    return {
      ...previa,
      articulo_codigo: a.codigo_interno as string,
      codigo_compra: (ap?.codigo_compra as string | null) || (a.codigo_compra_habitual as string | null) || (a.codigo_interno as string),
      descripcion: a.descripcion as string,
      unidades_por_caja: upc,
      cajas_por_bulto: cpb,
      coste_anterior: anterior,
      precio_compra: puro,
      descuento_pct: Number(ap?.ultimo_descuento_pct ?? a.ultimo_descuento_compra_pct ?? 0),
      igic_pct: Number(a.igic_pct ?? 0),
      canon: proveedor?.no_aplica_impuesto2 ? 0 : Number(a.impuesto2_pct ?? 0),
    }
  }

  /** Lo que se teclea en la línea es la referencia (código de compra del proveedor); con «+» delante, el código
   *  interno del artículo, como en GeminisWin. Sin «+» y sin referencia que coincida, se prueba el de venta, interno o barras. */
  async function resolverCodigo(codigo: string) {
    let c = codigo.trim()
    if (!c) return null
    if (c.startsWith('+')) {
      c = c.slice(1).trim()
      if (!c) return null
      const { data } = await supabase.from('articulo').select('codigo_interno').eq('codigo_interno', c).limit(1)
      if (data && data.length) return data[0].codigo_interno as string
      const a = await buscarArticulo(c)
      return a?.codigo_interno ?? null
    }
    if (cab?.proveedor_codigo) {
      const { data } = await supabase
        .from('articulo_proveedor')
        .select('articulo_codigo')
        .eq('proveedor_codigo', cab.proveedor_codigo)
        .eq('codigo_compra', c)
        .limit(1)
      if (data && data.length) return data[0].articulo_codigo as string
      // Los demás códigos de compra de ese proveedor en GeminisWin (puede haber varios por artículo).
      const { data: extra } = await supabase.rpc('fn_articulo_por_codigo_compra', { p_proveedor: cab.proveedor_codigo, p_codigo: c })
      if (extra) return extra as string
    }
    const { data } = await supabase.from('articulo').select('codigo_interno').eq('codigo_compra_habitual', c).limit(1)
    if (data && data.length) return data[0].codigo_interno as string
    const a = await buscarArticulo(c)
    return a?.codigo_interno ?? null
  }

  async function codigoLinea(codigo: string) {
    if (!editLinea) return
    const n = ++cargaArticulo.current
    buscandoArticulo.current = true
    const art = await resolverCodigo(codigo)
    const l = art ? await lineaDesdeArticulo(art, editLinea.l) : null
    if (n !== cargaArticulo.current) return
    buscandoArticulo.current = false
    if (!l) {
      setMensaje(codigo.trim().startsWith('+') ? `No existe ningún artículo con el código ${codigo.trim().slice(1)}.` : `No hay ningún artículo con la referencia ${codigo.trim()}. Para buscar por código interno, pon + delante.`)
      return
    }
    setMensaje(null)
    // Las cantidades de la línea y lo tecleado mientras se buscaba el artículo (precio, dto.…)
    // se conservan: la carga del artículo no pisa lo que ha escrito el usuario.
    setEditLinea((e) => aplicarArticulo(e, l, CANTIDADES_LINEA))
  }

  /** Las líneas solo se cambian con el pedido en modificación, y ahí se entra con «Modificar» (Rober, 30/12/2026;
   *  hasta entonces, tocar una línea lo ponía solo). */
  function entrarEdicion(): boolean {
    if (!cab) return false
    if (cab.stock_movido) {
      setMensaje('El pedido ya está Actualizado: sus líneas no se pueden cambiar.')
      return false
    }
    if (mode === 'consulta') {
      setMensaje('El pedido está en consulta: pulsa «Modificar» para cambiar sus líneas.')
      return false
    }
    return true
  }

  function nuevaLinea() {
    if (!cab?.proveedor_codigo || !proveedor) {
      setMensaje('Indica primero el proveedor.')
      return
    }
    if (!entrarEdicion()) return
    setInsertarEn(null)
    setColumnaLinea(0)
    setEditLinea({ idx: 'nuevo', l: lineaVacia() })
  }

  function editarLinea(i: number) {
    if (!lineas[i] || !entrarEdicion()) return
    setSel(i)
    setColumnaLinea(0)
    setEditLinea({ idx: i, l: { ...lineas[i] } })
  }

  /** Ctrl+Insert y el botón de línea nueva (Rober, 29/12/2026): la línea entra justo DEBAJO de la seleccionada. */
  function nuevaLineaEncima() {
    const pos = editLinea ? posicionEditada() : sel
    const ls = terminarLinea()
    if (!ls) return
    nuevaLinea()
    // Debajo de la última es lo mismo que al final.
    setInsertarEn(ls[pos] && pos + 1 < ls.length ? pos + 1 : null)
  }

  // Ctrl+Insert con una línea seleccionada (sin otra en edición): línea nueva justo debajo.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (editLinea || !cab || dialogo || modalAlPulsar(e)) return
      const t0 = e.target as HTMLElement | null
      const enCampo = !!t0 && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t0.tagName)
      // Flechas ↑/↓ fuera de un campo: mueven la línea seleccionada, como en GeminisWin (Rober, 30/12/2026).
      const paso = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
      if (paso && !enCampo && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && lineas[sel + paso]) {
        e.preventDefault()
        setSelNuevo(null)
        setSel(sel + paso)
        document.querySelector(`[data-linea-compra="${sel + paso}"]`)?.scrollIntoView({ block: 'nearest' })
        return
      }
      if (lineasBloqueadas) return
      // Insert solo, o flecha abajo en la última línea: línea nueva al final del todo.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !enCampo
          && (e.key === 'Insert' || (e.key === 'ArrowDown' && editing && lineas.length > 0 && sel >= lineas.length - 1))) {
        e.preventDefault()
        nuevaLinea()
        return
      }
      // Supr (o Ctrl+Supr) con un artículo nuevo seleccionado: lo quita del pedido (pregunta antes).
      if (e.key === 'Delete' && !enCampo && selNuevo != null) {
        const x = sinAlta.find((n) => n.linea === selNuevo)
        if (x) {
          e.preventDefault()
          setSelNuevo(null)
          void quitarNuevo(x.linea, x.referencia)
          return
        }
      }
      if (!(e.ctrlKey || e.metaKey)) return
      if (e.key === 'Insert') {
        e.preventDefault()
        nuevaLineaEncima()
        return
      }
      // Ctrl+Supr: borra la línea seleccionada (pregunta antes), como en GeminisWin.
      if (e.key === 'Delete' && lineas[sel]) {
        e.preventDefault()
        borrarLinea()
        return
      }
      // Ctrl+Intro sin ninguna línea abierta (y fuera de un campo): abre el buscador para la línea seleccionada,
      // o para una línea nueva si el pedido aún no tiene ninguna.
      const t = e.target as HTMLElement | null
      if (e.key === 'Enter' && !(t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) {
        e.preventDefault()
        if (!entrarEdicion()) return
        if (lineas[sel]) {
          editarLinea(sel)
          buscarArticuloLinea(lineas[sel].descripcion ?? '', true)
        } else if (cab.proveedor_codigo && proveedor) {
          nuevaLinea()
          buscarArticuloLinea('')
        }
      }
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  function cancelarLinea() {
    // Si aún se buscaba su artículo, ya no vale: caería en la siguiente línea que se abra.
    cargaArticulo.current++
    buscandoArticulo.current = false
    setEditLinea(null)
    setInsertarEn(null)
  }

  /** alfabetico: Ctrl+Intro en la descripción → la lista entera por orden alfabético, empezando en ese texto. */
  function buscarArticuloLinea(texto: string, alfabetico = false) {
    setFiltroArticulo(texto.trim())
    setPosicionarArticulo(alfabetico && !!texto.trim())
    setDialogo('articulo')
  }

  /** Da por buena la línea abierta y devuelve cómo quedan las líneas; null si le falta algo (ya lo ha avisado). */
  function aceptarLinea(): LineaCompra[] | null {
    if (!editLinea) return lineas
    if (buscandoArticulo.current) {
      setMensaje('Buscando el artículo de la línea: espera un segundo y repite.')
      return null
    }
    if (!editLinea.l.articulo_codigo) {
      // Como en GeminisWin: «2» (ALTA NUEVA) en la referencia = artículo que aún no existe (Rober, 21/12/2026: «no me deja
      // añadir una línea»). Se abre el recuadro de artículo nuevo con lo ya escrito, en vez de rechazar la línea.
      const cod = (editLinea.l.codigo_compra ?? '').trim().toLowerCase()
      if (/^\+?0*2(\s|$)/.test(cod) || cod.includes('alta nueva')) {
        if (cab?.numero == null) {
          setMensaje('Artículo nuevo: guarda primero el pedido (F1) y vuelve a añadirlo con «2».')
          return null
        }
        const d = (editLinea.l.descripcion ?? '').trim()
        const esRef = !!d && !/\s/.test(d)
        const n = (v: number | null | undefined) => (v ? String(v).replace('.', ',') : '')
        setNuevoArt({ ref: esRef ? d : '', desc: esRef ? '' : d, cant: n(editLinea.l.cantidad), precio: n(editLinea.l.precio_compra), dto: n(editLinea.l.descuento_pct) })
        cancelarLinea()
        setMensaje('Artículo nuevo: completa la referencia del proveedor y la descripción en el recuadro amarillo y pulsa «Añadir».')
        return null
      }
      setMensaje('Indica el código del artículo de la línea. Si el artículo aún no existe, escribe 2 en la referencia (alta nueva) o pulsa «Añadir artículo nuevo» (la caja con el +).')
      return null
    }
    // La cantidad puede ir en negativo también en una compra normal (Rober, 30/12/2026): el vale descuento de
    // Integral («31- VOUCHER:») es una línea a -1, como en GeminisWin. Lo que no vale es cero.
    if (!editLinea.l.cantidad) {
      setMensaje('Indica la cantidad de la línea (no puede ser cero).')
      return null
    }
    setMensaje(null)
    // Abono con «Sí» a las cantidades en negativo: las líneas nuevas entran también en negativo.
    const aceptada = cab?.es_abono && abonoNegativo ? lineaEnNegativo(editLinea.l) : editLinea.l
    if (!entrarEdicion()) return null
    const en = posicionEditada()
    const nuevas = editLinea.idx === 'nuevo' ? [...lineas.slice(0, en), aceptada, ...lineas.slice(en)] : lineas.map((l, k) => (k === en ? aceptada : l))
    setLineas(nuevas)
    setSel(en)
    setInsertarEn(null)
    setEditLinea(null)
    return nuevas
  }

  /** Sitio que ocupa (o va a ocupar) la línea abierta. */
  function posicionEditada() {
    return editLinea?.idx === 'nuevo' ? (insertarEn ?? lineas.length) : (editLinea?.idx ?? sel)
  }

  /** Línea nueva abierta en la que aún no se ha escrito nada. */
  function editadaVacia() {
    return editLinea?.idx === 'nuevo' && !buscandoArticulo.current && !editLinea.l.articulo_codigo && !(editLinea.l.codigo_compra ?? '').trim() && !(editLinea.l.descripcion ?? '').trim()
  }

  /** Cierra la línea abierta sin botones de aceptar ni cancelar (Rober, 30/12/2026): si no se ha tocado, la deja como
   *  estaba; si es nueva y está vacía, la descarta; si no, la acepta. Devuelve las líneas, o null si le falta algo. */
  function terminarLinea(): LineaCompra[] | null {
    if (!editLinea) return lineas
    const antes = editLinea.idx === 'nuevo' ? null : lineas[editLinea.idx]
    const igual = !!antes && !buscandoArticulo.current && (Object.keys(editLinea.l) as (keyof LineaCompra)[]).every((k) => editLinea.l[k] === antes[k])
    if (igual || editadaVacia()) {
      cancelarLinea()
      return lineas
    }
    return aceptarLinea()
  }

  /** ↑/↓ dentro de la línea abierta, como en GeminisWin (Rober, 30/12/2026): la acepta y abre la de al lado en la misma
   *  casilla. Debajo de la última, línea nueva. */
  function moverLinea(paso: 1 | -1, columna: number): boolean {
    const pos = posicionEditada()
    const vacia = editadaVacia()
    const destino = paso < 0 ? pos - 1 : vacia ? pos : pos + 1
    if (destino < 0 || (vacia && destino >= lineas.length)) return false
    const ls = terminarLinea()
    if (!ls) return false
    if (destino >= ls.length) {
      nuevaLinea()
      return true
    }
    setSel(destino)
    setColumnaLinea(columna)
    setEditLinea({ idx: destino, l: { ...ls[destino] } })
    return true
  }

  /** Un clic en una casilla la abre para escribir, como en GeminisWin (Rober, 30/12/2026). Si había otra línea abierta,
   *  se cierra sola; si le falta algo, avisa. Con el pedido en consulta o ya Actualizado, solo la selecciona. */
  function irALinea(i: number, celda: number) {
    const en = editLinea?.idx === 'nuevo' && !editadaVacia() ? posicionEditada() : null
    const ls = terminarLinea()
    if (!ls) return
    const destino = en != null && en <= i ? i + 1 : i
    setSel(destino)
    setSelNuevo(null)
    if (!editing || cab?.stock_movido || !ls[destino]) return
    // La sexta columna (coste anterior) no se escribe: su clic y los de su derecha caen una casilla antes.
    setColumnaLinea(celda <= 4 ? celda : celda === 5 ? 5 : celda - 1)
    setEditLinea({ idx: destino, l: { ...ls[destino] } })
  }

  function borrarLinea() {
    if (editLinea?.idx === 'nuevo') return cancelarLinea()
    if (cab?.stock_movido) return
    if (!lineas[sel] || !entrarEdicion()) return
    if (!confirm(`¿Borrar la línea «${lineas[sel].descripcion ?? lineas[sel].articulo_codigo}»?`)) return
    cancelarLinea()
    setLineas((ls) => ls.filter((_, k) => k !== sel))
    setSel((s) => Math.max(0, s - 1))
  }

  /** Importar líneas: una por renglón, «código;cantidad[;precio[;dto]]» (como el pegado desde Excel). */
  async function importarLineas() {
    const nuevas: LineaCompra[] = []
    const fallos: string[] = []
    for (const renglon of importTexto.split(/\r?\n/)) {
      const partes = renglon.split(/[;\t]/).map((s) => s.trim())
      if (!partes[0]) continue
      const art = await resolverCodigo(partes[0])
      const l = art ? await lineaDesdeArticulo(art, lineaVacia()) : null
      if (!l) {
        fallos.push(partes[0])
        continue
      }
      const num = (s: string | undefined) => (s ? Number(puntoOComa(s)) : NaN)
      const cant = num(partes[1])
      const precio = num(partes[2])
      const dto = num(partes[3])
      nuevas.push({
        ...l,
        cantidad: cant > 0 ? cant : 1,
        precio_compra: Number.isNaN(precio) ? l.precio_compra : precio,
        descuento_pct: Number.isNaN(dto) ? l.descuento_pct : dto,
      })
    }
    setLineas((ls) => [...ls, ...nuevas])
    setDialogo(null)
    setImportTexto('')
    setMensaje(`${nuevas.length} líneas importadas${fallos.length ? ` · sin artículo: ${fallos.join(', ')}` : ''}.`)
  }

  /** Doble clic en el título «Referencia» o «Descripción»: ordena las líneas por esa columna y lo deja guardado en el
   *  pedido, para que su Excel de GeminisWin salga igual. */
  async function ordenarLineasPor(orden: OrdenLineas) {
    if (!cab) return
    const filas = terminarLinea()
    if (!filas) return
    setCab({ ...cab, orden_lineas: orden })
    setLineas(ordenarLineas(filas, orden))
    setSel(0)
    if (mode === 'consulta') {
      setOrig((o) => (o ? { cab: { ...o.cab, orden_lineas: orden }, lineas: ordenarLineas(o.lineas, orden) } : o))
      const { error } = await supabase
        .from('pedido_proveedor')
        .update({ orden_lineas: orden })
        .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
        .eq('numero', cab.numero)
      if (error) window.alert(`No se ha podido guardar el orden: ${error.message}`)
    }
  }

  async function guardar() {
    if (!cab) return
    if (!cab.proveedor_codigo || !proveedor) {
      setMensaje('El proveedor es obligatorio.')
      return
    }
    if (!cab.almacen_codigo) {
      setMensaje('El almacén es obligatorio.')
      return
    }
    // La línea que quede abierta se da por buena; si le falta algo, avisa y no guarda.
    const filas = terminarLinea()
    if (!filas) return
    setSaving(true)
    setMensaje(null)
    try {
      let numero = cab.numero
      if (mode === 'alta') {
        const { data, error } = await supabase.rpc('fn_siguiente_numero', {
          p_tienda: cab.tienda_terminal_codigo,
          p_tipo_documento: 'pedido_proveedor',
          p_serie: '',
        })
        if (error) throw new Error(error.message)
        numero = data as number
      }
      const fila = { ...cab, numero, ...camposTotales([...filas, ...lineasDeSinAlta(sinAlta)], cab) }
      if (mode === 'alta') {
        const { error } = await supabase.from('pedido_proveedor').insert(fila)
        if (error) throw new Error(error.message)
      } else {
        const { tienda_terminal_codigo: _t, numero: _n, ...upd } = fila
        const { error } = await supabase
          .from('pedido_proveedor')
          .update(upd)
          .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
          .eq('numero', cab.numero)
        if (error) throw new Error(error.message)
      }
      if (!cab.stock_movido) {
        const filasLinea = filas.map((l, i) => ({
          tienda_terminal_codigo: cab.tienda_terminal_codigo,
          numero,
          linea: i + 1,
          ...l,
          total_unidades: l.cantidad + (l.bonificacion || 0),
          total_unidades_bonificadas: l.bonificacion || 0,
          coste_neto: netoLinea(l),
        }))
        if (filasLinea.length) {
          const { error } = await supabase.from('pedido_proveedor_linea').upsert(filasLinea, { onConflict: 'tienda_terminal_codigo,numero,linea' })
          if (error) throw new Error(error.message)
        }
        if (mode !== 'alta') {
          const { error } = await supabase
            .from('pedido_proveedor_linea')
            .delete()
            .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
            .eq('numero', cab.numero)
            .gt('linea', filasLinea.length)
          if (error) throw new Error(error.message)
        }
      }
      // Gastos adicionales: los bloques con datos y los que ya estaban guardados (aunque se vacíen).
      if (!rapida) {
        const filasGasto = gastos
          .map((g, i) => ({ g, bloque: i + 1 }))
          .filter(({ g, bloque }) => !gastoSinDatos(g) || gastosGuardados.current.has(bloque))
          .map(({ g, bloque }) => ({
            tienda_terminal_codigo: cab.tienda_terminal_codigo,
            numero,
            bloque,
            ...g,
            forma_pago_codigo: gastoSinDatos(g) ? null : g.forma_pago_codigo,
            total: Math.round(((g.importe || 0) + (g.igic || 0)) * 100) / 100,
          }))
        if (filasGasto.length) {
          const { error } = await supabase.from('pedido_proveedor_gasto').upsert(filasGasto, { onConflict: 'tienda_terminal_codigo,numero,bloque' })
          if (error) throw new Error(error.message)
          for (const f of filasGasto) gastosGuardados.current.add(f.bloque)
        }
        setGastosOrig(gastos)
      }
      setSaving(false)
      cargarClaves()
      if (mode === 'alta') {
        dejarAvisoNumero(avisoNumero(numero, proximo))
        navigate(rutaDoc({ t: cab.tienda_terminal_codigo, n: numero as number }), { replace: true })
      } else {
        setOrig({ cab: { ...cab }, lineas: filas })
        setMode('consulta')
      }
    } catch (e) {
      setSaving(false)
      setMensaje((e as Error).message)
    }
  }

  /** F1 con el cursor aún en una casilla de la línea: primero se da por escrito lo tecleado y luego se guarda. */
  const guardarAhora = useRef(guardar)
  useLayoutEffect(() => {
    guardarAhora.current = guardar
  })
  function pedirGuardar() {
    const campo = document.activeElement
    if (campo instanceof HTMLElement && campo.closest('[data-linea-abierta]')) campo.blur()
    window.setTimeout(() => void guardarAhora.current(), 0)
  }

  function cancelar() {
    setEditLinea(null)
    setMensaje(null)
    setVentanaGastos(false)
    setPreguntaAbono(false)
    if (mode === 'alta') {
      navigate(base)
      return
    }
    if (gastosOrig) setGastos(gastosOrig)
    if (orig) {
      setAbonoNegativo(orig.cab.es_abono && orig.lineas.length > 0 && orig.lineas.every((l) => l.cantidad < 0))
      setCab(orig.cab)
      setLineas(orig.lineas)
      cargarProveedor(orig.cab.proveedor_codigo)
    }
    setMode('consulta')
  }

  async function actualizar() {
    if (!cab || cab.numero == null || cab.stock_movido) return
    if (mode !== 'consulta') {
      setMensaje('Guarda el pedido antes de Actualizarlo.')
      return
    }
    if (!lineas.length) {
      setMensaje('El pedido no tiene líneas.')
      return
    }
    const sinPrecio = lineas.filter((l) => !(l.precio_compra > 0)).length
    if (sinPrecio && !cab.es_abono && !confirm(`Hay ${sinPrecio} líneas sin precio: el coste de esos artículos quedará a cero. ¿Seguir?`)) return
    const accion = cab.es_abono ? 'sacará del' : 'entrará en el'
    if (!confirm(`¿Actualizar el pedido ${cab.numero}? Se ${accion} almacén ${cab.almacen_codigo} el stock de sus ${lineas.length} líneas${cab.es_abono ? '' : ' y se recalcularán los costes de los artículos'}.`)) return
    // En un abono se elige si actualiza los costes de los artículos (pendiente de confirmar con Luis cómo lo pregunta GeminisWin).
    const costes = cab.es_abono ? confirm('¿Actualizar también los costes de los artículos con los precios de este abono?') : true
    setSaving(true)
    try {
      await actualizarCompra({ ...cab, numero: cab.numero }, lineas, empleado, costes)
      const c = { ...cab, estado: 'liquidado', recibido: true, stock_movido: true, fecha_recepcion: hoy() }
      setCab(c)
      setOrig({ cab: c, lineas })
      setRefresco((r) => r + 1)
      setMensaje(costes ? 'Actualizado: stock y costes al día.' : 'Actualizado: stock al día, costes sin tocar.')
    } catch (e) {
      setMensaje((e as Error).message)
    }
    setSaving(false)
  }

  async function togglePagado() {
    if (!cab) return
    const v = !cab.pagado
    // Pagado no cambia el estado: Liquidado es cuando llega la mercancía y se actualiza (Rober, 22/11/2026).
    const cambios = {
      pagado: v,
      proveedor_pagado: v,
      fecha_pago: v ? cab.fecha_pago ?? hoy() : cab.fecha_pago,
    }
    if (editing) {
      patch(cambios)
      return
    }
    if (cab.numero == null) return
    const { error } = await supabase
      .from('pedido_proveedor')
      .update(cambios)
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
      .eq('numero', cab.numero)
    if (error) {
      setMensaje(error.message)
      return
    }
    const c = { ...cab, ...cambios }
    setCab(c)
    setOrig((o) => (o ? { ...o, cab: c } : o))
  }

  async function eliminarPedido() {
    if (!cab || cab.numero == null || cab.stock_movido || cab.recibido) return
    if (!confirm(`¿Eliminar el pedido ${cab.tienda_terminal_codigo}/${cab.numero} y sus ${lineas.length} líneas? No se puede deshacer.`)) return
    const { error } = await supabase
      .from('pedido_proveedor')
      .delete()
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
      .eq('numero', cab.numero)
    if (error) {
      setMensaje(`No se pudo eliminar: ${error.message}`)
      return
    }
    navigate('/pedidos-proveedor', { replace: true })
  }

  // F1 guarda, Alt+Retroceso cancela, AvPág/RePág navegan…: las teclas las pone CompraBar (teclasFicha).

  const ir = (k?: { t: string; n: number }) => k && navigate(rutaDoc(k))
  const lista = (campo: string, etiqueta: string, transformar: (t: string | null) => string | null = (t) => t) => (texto: string | null) =>
    listaOrd.abrir(defPedido(campo, etiqueta), {
      texto: transformar(texto),
      ancla: cab && cab.numero != null ? `${cab.tienda_terminal_codigo}|${cab.numero}` : null,
      onPick: (r) => ir({ t: String(r.tienda_terminal_codigo), n: Number(r.numero) }),
    })
  // Ir a un pedido escribiendo su número (en el móvil la lupa es incómoda). Primero en la tienda del pedido abierto;
  // si no, en cualquier tienda. Si solo existe en GeminisWin (llega por el espejo), se dice: esta ficha es la del ERP.
  const irANumero = async (texto: string) => {
    const n = Number(texto.replace(/\D/g, ''))
    if (!n) return
    const { data } = await supabase.from('pedido_proveedor').select('tienda_terminal_codigo, numero').eq('numero', n).limit(20)
    const filas = (data ?? []) as { tienda_terminal_codigo: string; numero: number }[]
    const k = filas.find((f) => f.tienda_terminal_codigo === cab?.tienda_terminal_codigo) ?? filas[0]
    if (k) {
      ir({ t: k.tienda_terminal_codigo, n: Number(k.numero) })
      return
    }
    const { data: gw } = await supabase.from('gw_pedido_proveedor').select('oficina, numero').eq('numero', n).limit(1)
    const g = (gw ?? [])[0] as { oficina: string; numero: number } | undefined
    // Si es de GeminisWin, se abre en su ficha de consulta.
    if (g) navigate(`/pedidos-geminiswin/${encodeURIComponent(g.oficina)}/${g.numero}`)
    else setMensaje(`No hay ningún pedido con el número ${n} (ni en el ERP ni en GeminisWin).`)
  }
  const irNav = async (d: NavDir) => {
    const k = await nav.ir(d)
    if (k) ir({ t: k.tienda_terminal_codigo, n: Number(k.numero) })
  }
  const canNavigate = mode === 'consulta' && !!cab
  const nombreTransportista = transportistas.find((a) => a.codigo === cab?.transportista_codigo)?.nombre ?? ''
  const lineasBloqueadas = !!cab?.stock_movido
  const columnas = rapida ? 11 : 12
  const txt = rapida ? 'text-[17px]' : 'text-[15px]'

  const selectFormaPago = (key: 'forma_pago_codigo' | 'transporte_forma_pago_codigo', dlg: 'forma_pago' | 'forma_pago_t') => (
    <div className="flex min-w-0 flex-1 gap-1">
      <GwSelect disabled={ro} value={cab?.[key] ?? ''} onChange={(e) => patch({ [key]: e.target.value || null })}>
        <option value="" />
        {formasPago.map((f) => (
          <option key={f.codigo} value={f.codigo}>
            {f.nombre}
          </option>
        ))}
      </GwSelect>
      <GwLookupButton disabled={ro} onClick={() => setDialogo(dlg)} title="Buscar forma de pago" />
    </div>
  )

  const cabeceraTiendaNumero = (
    <fieldset className={`gw-group grid ${rapida ? 'w-[610px]' : 'w-[495px]'} grid-cols-[78px_minmax(0,1fr)_minmax(0,1.6fr)_96px] items-end gap-x-1 !pt-[2px]`}>
      <Campo label="Tienda" title="OFICINA">
        <GwSelect
          disabled={mode !== 'alta'}
          value={cab?.tienda_terminal_codigo ?? ''}
          onChange={(e) => {
            patch({ tienda_terminal_codigo: e.target.value })
          }}
        >
          {tiendas.map((t) => (
            <option key={t.codigo} value={t.codigo}>
              {t.codigo}
            </option>
          ))}
        </GwSelect>
      </Campo>
      <Campo label={<u>N</u>} labelRest="úmero" title="En alta, el próximo libre; se confirma al guardar">
        {mode === 'consulta' ? (
          <GwCampoBusqueda
            className="gw-num"
            inputMode="numeric"
            enterKeyHint="go"
            value={cab?.numero != null ? String(cab.numero) : ''}
            onBuscar={irANumero}
            onLista={lista('numero_ord', 'Número', ceros12)}
          />
        ) : (
          <GwInput readOnly className="gw-num" value={String(cab?.numero ?? (mode === 'alta' ? (proximo ?? '') : ''))} />
        )}
      </Campo>
      <Campo label="Fecha y Hora">
        {mode === 'consulta' ? (
          <GwCampoBusqueda value={fechaHoraEs(cab?.fecha_hora)} onLista={lista('fecha_ord', 'Fecha', fechaOrden)} />
        ) : (
          <GwInput readOnly value={fechaHoraEs(cab?.fecha_hora)} />
        )}
      </Campo>
      <button
        type="button"
        className="gw-btn !h-[48px] flex-col !gap-0 !text-[18px] !opacity-100 disabled:!text-black"
        disabled={ro || lineasBloqueadas}
        title="Abono: devolución al proveedor (el stock sale del almacén). Al marcarlo pregunta si pone las cantidades en negativo"
        onClick={pulsarAbono}
      >
        <span>
          <u>A</u>bono
        </span>
        <Marca on={!!cab?.es_abono} />
      </button>
    </fieldset>
  )

  const grupoAlmacen = (
    <fieldset className="gw-group min-w-0 flex-1 !pt-0">
      <legend>Almacen</legend>
      <div className="flex gap-1">
        <GwInput readOnly className="!w-[52px]" value={cab?.almacen_codigo ?? ''} />
        <GwSelect disabled={ro || lineasBloqueadas} value={cab?.almacen_codigo ?? ''} onChange={(e) => patch({ almacen_codigo: e.target.value })}>
          {almacenes.map((a) => (
            <option key={a.codigo} value={a.codigo}>
              {a.nombre}
            </option>
          ))}
        </GwSelect>
        <GwLookupButton disabled={ro || lineasBloqueadas} onClick={() => setDialogo('almacen')} title="Buscar almacén" />
      </div>
    </fieldset>
  )

  const grupoProveedor = (
    <fieldset className="gw-group min-w-0 flex-1 !pt-0">
      <legend>Proveedor</legend>
      <div className="flex gap-1">
        {mode === 'consulta' ? (
          <GwCampoBusqueda
            className="!w-[130px]"
            value={cab?.proveedor_codigo ?? ''}
            onBuscar={(t) => lista('proveedor_codigo', 'Proveedor', (x) => (x ? gwConCeros(x) : x))(t)}
            onLista={lista('proveedor_codigo', 'Proveedor', (t) => (t ? gwConCeros(t) : t))}
          />
        ) : (
          <GwInput
            className="!w-[130px]"
            disabled={ro || lineas.length > 0}
            title={lineas.length > 0 ? 'Con líneas no se cambia el proveedor' : undefined}
            value={cab?.proveedor_codigo ?? ''}
            onChange={(e) => patch({ proveedor_codigo: e.target.value })}
            onBlur={(e) => editing && lineas.length === 0 && elegirProveedor(e.target.value)}
          />
        )}
        {mode === 'consulta' ? (
          <GwCampoBusqueda
            className="!text-[17px]"
            value={proveedor?.nombre ?? ''}
            onBuscar={(t) => lista('proveedor_nombre', 'Nombre del proveedor')(t)}
            onLista={lista('proveedor_nombre', 'Nombre del proveedor')}
          />
        ) : (
          <GwInput readOnly className="!text-[17px]" value={proveedor?.nombre ?? ''} />
        )}
        <GwLookupButton disabled={ro || lineas.length > 0} onClick={() => setDialogo('proveedor')} title="Buscar proveedor" />
      </div>
    </fieldset>
  )

  const grupoFactura = (
    <fieldset className={`gw-group !pt-0 ${rapida ? 'min-w-0 flex-1' : 'w-[190px]'}`}>
      <legend>Número Factura</legend>
      <GwInput
        disabled={ro}
        title="Nº de factura o albarán del proveedor"
        value={cab?.numero_factura_proveedor_externo ?? ''}
        onChange={(e) => patch({ numero_factura_proveedor_externo: e.target.value || null })}
      />
    </fieldset>
  )

  const fecha = (key: 'fecha_solicitud' | 'fecha_prevista' | 'fecha_factura' | 'fecha_pago' | 'fecha_vencimiento_1') => (
    <GwDate disabled={ro} value={cab?.[key]} onChange={(v) => patch({ [key]: v })} />
  )

  return (
    <div
      className={`flex min-w-[1180px] flex-col gap-[3px] [&_.gw-input]:h-[25px] ${rapida ? '[&_.gw-input]:text-[17px]' : '[&_.gw-input]:text-[15px]'} [&_.gw-label]:text-[15px] [&_.gw-label]:leading-[17px] [&_legend]:text-[16px]`}
      title={rapida ? 'Creación rápida de pedidos' : undefined}
    >
      {revision.modal}
      {rapida ? (
        <div className="flex gap-1.5">
          <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <div className="flex gap-1.5">
              {cabeceraTiendaNumero}
              {grupoAlmacen}
            </div>
            <div className="flex gap-1.5">
              {grupoProveedor}
              <div className="w-[300px]">{grupoFactura}</div>
            </div>
          </div>
          <fieldset className="gw-group grid w-[340px] grid-cols-2 gap-x-1 !pt-0">
            <legend>Fechas</legend>
            <span className="gw-label">F. Solicitud</span>
            <span className="gw-label">F. Llegada</span>
            {fecha('fecha_solicitud')}
            {fecha('fecha_prevista')}
            <span className="gw-label mt-2">F. Factura:</span>
            <span className="mt-1">{fecha('fecha_factura')}</span>
          </fieldset>
        </div>
      ) : (
        <>
          <div className="flex gap-1.5">
            {cabeceraTiendaNumero}
            {grupoAlmacen}
            {grupoProveedor}
          </div>
          <div className="flex gap-1.5">
            {grupoFactura}
            <fieldset className="gw-group grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-1 !pt-0">
              <legend>Fechas</legend>
              <span className="gw-label">F. Solicitud:</span>
              {fecha('fecha_solicitud')}
              <span className="gw-label">F. Llegada:</span>
              {fecha('fecha_prevista')}
              <span className="gw-label">F. Factura:</span>
              {fecha('fecha_factura')}
              <span className="gw-label">F. Pago:</span>
              {fecha('fecha_pago')}
              <span className="gw-label">F. Vencim.:</span>
              {fecha('fecha_vencimiento_1')}
            </fieldset>
          </div>
          <fieldset className="gw-group grid grid-cols-[minmax(0,1.5fr)_minmax(0,0.65fr)_minmax(0,1.1fr)_minmax(0,0.6fr)_minmax(0,0.6fr)_minmax(0,0.33fr)_minmax(0,0.6fr)] items-end gap-x-1 !pt-0">
            <legend>Transporte</legend>
            <Campo label="Transportista">
              <div className="flex gap-1">
                <GwSelect className="!w-[96px]" disabled={ro} value={cab?.transportista_codigo ?? ''} onChange={(e) => patch({ transportista_codigo: e.target.value || null })}>
                  <option value="" />
                  {transportistas.map((t) => (
                    <option key={t.codigo} value={t.codigo}>
                      {t.codigo}
                    </option>
                  ))}
                </GwSelect>
                <GwInput readOnly value={nombreTransportista} />
                <GwLookupButton disabled={ro} onClick={() => setDialogo('transportista')} title="Buscar transportista" />
              </div>
            </Campo>
            <Campo label="Nº de Factura">
              <GwInput disabled={ro} value={cab?.transporte_numero_factura ?? ''} onChange={(e) => patch({ transporte_numero_factura: e.target.value || null })} />
            </Campo>
            <div className="flex min-w-0 flex-col">
              <label className="gw-label flex items-center gap-1 !text-[17px]">
                <input
                  type="checkbox"
                  disabled={ro}
                  checked={!!cab?.transporte_factura_pagada}
                  onChange={(e) => patch({ transporte_factura_pagada: e.target.checked })}
                />
                <span>
                  Fac<u>t</u>ura Pagada
                </span>
              </label>
              {selectFormaPago('transporte_forma_pago_codigo', 'forma_pago_t')}
            </div>
            <Campo label="Fecha pago">
              <GwDate disabled={ro} value={cab?.transporte_fecha_pago} onChange={(v) => patch({ transporte_fecha_pago: v })} />
            </Campo>
            <Campo label="Coste" right>
              <GwNumber decimals={2} disabled={ro} value={cab?.transporte_coste ?? 0} onChange={(v) => patch({ transporte_coste: v ?? 0 })} />
            </Campo>
            <Campo label="%IGIC">
              <GwNumber decimals={2} disabled={ro} value={cab?.transporte_igic_pct ?? 0} onChange={(v) => patch({ transporte_igic_pct: v ?? 0 })} />
            </Campo>
            <Campo label="Total" right>
              <GwNumber decimals={2} value={tot.totalTransporte} />
            </Campo>
          </fieldset>
        </>
      )}

      {/* Rejilla de líneas */}
      <div className={`${rapida ? 'h-[300px]' : 'h-[266px]'} overflow-y-auto overflow-x-hidden border border-[var(--gw-border)] bg-white`}>
        <table className={`gw-grid table-fixed ${txt} [&_td]:h-[22px] [&_td]:py-0 [&_th]:truncate ${rapida ? '[&_th]:text-[17px]' : '[&_th]:text-[15px]'}`}>
          <colgroup>
            <col style={{ width: rapida ? '9%' : '10.5%' }} />
            <col style={{ width: rapida ? '33%' : '22%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: rapida ? '7%' : '8%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '5%' }} />
            {!rapida && <col style={{ width: '7%' }} />}
            <col style={{ width: '7%' }} />
            <col style={{ width: rapida ? '10%' : '11.5%' }} />
          </colgroup>
          <thead className="sticky top-0 z-10">
            <tr>
              <th
                className="cursor-pointer select-none"
                title="Referencia del proveedor. Para meter el código interno, pon + delante (como en GeminisWin). Doble clic: ordenar las líneas por referencia (el Excel sale igual)"
                onDoubleClick={() => void ordenarLineasPor('referencia')}
              >
                Referencia{cab?.orden_lineas === 'referencia' ? ' ▲' : ''}
              </th>
              <th
                className="cursor-pointer select-none"
                title="Doble clic: ordenar las líneas por descripción (el Excel sale igual)"
                onDoubleClick={() => void ordenarLineasPor('descripcion')}
              >
                Descripción{cab?.orden_lineas === 'documento' ? '' : cab?.orden_lineas !== 'referencia' ? ' ▲' : ''}
              </th>
              <th className="!text-right">Bultos</th>
              <th className="!text-right">Cajas</th>
              <th className="!text-right">Cantidad</th>
              <th className="!text-right" title="Coste neto anterior: rojo si el nuevo es más caro, verde si es más barato">
                Cte. Neto Ant.
              </th>
              <th className="!text-center">Precio</th>
              <th className="!text-center">Dto.</th>
              <th className="!text-center">Igic</th>
              {!rapida && <th className="!text-center">Canon</th>}
              <th className="!text-center">Bonificac.</th>
              <th className="!text-center">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {lineas.map((l, i) => [
              ...nuevosEn(i).map(filaNuevo),
              editLinea?.idx === 'nuevo' && insertarEn === i && (
                <FilaEdicion
                  key="nueva-encima"
                  l={editLinea.l}
                  rapida={rapida}
                  onChange={(p) => setEditLinea((e) => tocarLinea(e, p))}
                  onCodigo={codigoLinea}
                  onBuscar={buscarArticuloLinea}
                  esUltima={posicionEditada() >= lineas.length - 1}
                  columna={columnaLinea}
                  onMover={moverLinea}
                  onNueva={nuevaLineaEncima}
                  onBorrar={borrarLinea}
                  onOk={terminarLinea}
                  onCancel={cancelarLinea}
                />
              ),
              editLinea && editLinea.idx === i ? (
                <FilaEdicion
                  key={i}
                  l={editLinea.l}
                  rapida={rapida}
                  onChange={(p) => setEditLinea((e) => tocarLinea(e, p))}
                  onCodigo={codigoLinea}
                  onBuscar={buscarArticuloLinea}
                  esUltima={posicionEditada() >= lineas.length - 1}
                  columna={columnaLinea}
                  onMover={moverLinea}
                  onNueva={nuevaLineaEncima}
                  onBorrar={borrarLinea}
                  onOk={terminarLinea}
                  onCancel={cancelarLinea}
                />
              ) : (
                <tr
                  key={i}
                  data-linea-compra={i}
                  className={`scroll-mt-[26px] ${i === sel && !editLinea ? 'gw-selected' : ''}`}
                  onClick={(e) => irALinea(i, (e.target as HTMLElement).closest('td')?.cellIndex ?? 0)}
                >
                  <td className="truncate">
                    {l.articulo_codigo && l.articulo_codigo in enWeb && (() => {
                      const cod = l.articulo_codigo
                      const e = enWeb[cod]
                      if (e === 'gw')
                        return (
                          <span className="mr-1 inline-block w-[30px] rounded bg-[#dff3df] text-center text-[10px] font-bold leading-[14px] text-[#1d6b1d]" title="Está en la web (marcado en GeminisWin; se quita allí)">
                            WEB
                          </span>
                        )
                      return (
                        <button
                          type="button"
                          className={`mr-1 inline-block w-[30px] cursor-pointer rounded text-center text-[10px] font-bold leading-[14px] underline-offset-2 hover:underline ${e === 'erp' ? 'bg-[#dcebfa] text-[#1d4f8a]' : 'bg-[#eceff4] text-[#5b6478]'}`}
                          title={e === 'erp' ? 'En la web nueva (puesto desde el ERP). Pulsa para quitarlo' : 'No está en la web. Pulsa para publicarlo en la web nueva'}
                          onClick={(ev) => {
                            ev.stopPropagation()
                            void publicarWeb(cod, e !== 'erp')
                          }}
                        >
                          {e === 'erp' ? 'WEB' : 'NO'}
                        </button>
                      )
                    })()}
                    {l.codigo_compra || l.articulo_codigo}
                    {l.articulo_codigo.startsWith('00003') && !editing && !lineasBloqueadas && (
                      <button type="button" disabled={guardandoWeb} className="ml-1 rounded border border-[#1f4fbf] bg-white px-1 text-[10px] font-semibold leading-[14px] text-[#1f4fbf]"
                        title={`Va al código 3 ${l.articulo_codigo} (sobrepedido). Pulsa para pasarlo a artículo nuevo, con código propio.`}
                        onClick={(ev) => { ev.stopPropagation(); void lineaANuevo(l) }}>
                        3 → nuevo
                      </button>
                    )}
                  </td>
                  <td className="truncate" title={expositorDe(l) ? `${l.descripcion ?? ''} · En el Excel de GeminisWin se desglosa en ${expositorDe(l)!.n} artículos${expositorDe(l)!.nuevos ? ` (${expositorDe(l)!.nuevos} sin dar de alta)` : ''}` : undefined}>
                    {l.descripcion}
                    {expositorDe(l) && (
                      <span className={`ml-2 rounded px-1.5 text-[11px] font-semibold ${expositorDe(l)!.nuevos ? 'bg-[#fff1c2] text-[#7a3e00]' : 'bg-[#e3f4e8] text-[#1e6b35]'}`}>
                        ⤷ se desglosa en {expositorDe(l)!.n} art.{expositorDe(l)!.nuevos ? ` (${expositorDe(l)!.nuevos} nuevos)` : ''}
                      </span>
                    )}
                  </td>
                  <td className="text-right">{l.bultos ? formatGw(l.bultos, 2) : ''}</td>
                  <td className="text-right">{l.cajas ? formatGw(l.cajas, 2) : ''}</td>
                  <td className="text-right">{formatGw(l.cantidad, 3)}</td>
                  <td className={`text-right ${colorAnterior(l)}`}>{l.coste_anterior != null ? formatGw(l.coste_anterior, 3) : ''}</td>
                  <td className="text-right">{formatGw(l.precio_compra, 3)}</td>
                  <td className="text-right">{l.descuento_pct ? formatGw(l.descuento_pct, 2) : ''}</td>
                  <td className="text-right">{formatGw(Number(cab?.igic_pie_pct ?? 0) > 0 ? cab?.igic_pie_pct : l.igic_pct, 2)}</td>
                  {!rapida && <td className="text-right">{l.canon ? formatGw(l.canon, 3) : ''}</td>}
                  <td className="text-right">{l.bonificacion ? formatGw(l.bonificacion, 2) : ''}</td>
                  <td className="text-right">{formatGw(subLinea(l), 2)}</td>
                </tr>
              ),
            ])}
            {nuevosEn(lineas.length).map(filaNuevo)}
            {editLinea?.idx === 'nuevo' && insertarEn == null && (
              <FilaEdicion
                key={`nueva-${lineas.length}`}
                l={editLinea.l}
                rapida={rapida}
                onChange={(p) => setEditLinea((e) => tocarLinea(e, p))}
                onCodigo={codigoLinea}
                onBuscar={buscarArticuloLinea}
                esUltima={posicionEditada() >= lineas.length - 1}
                columna={columnaLinea}
                onMover={moverLinea}
                onNueva={nuevaLineaEncima}
                onBorrar={borrarLinea}
                onOk={terminarLinea}
                onCancel={cancelarLinea}
              />
            )}
            {Array.from({ length: Math.max(0, 11 - lineas.length - sinAlta.length - (editLinea?.idx === 'nuevo' ? 1 : 0)) }, (_, k) => (
              <tr key={`v${k}`} onClick={() => editLinea && terminarLinea()}>
                {Array.from({ length: columnas }, (_, j) => (
                  <td key={j}>&nbsp;</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Artículos nuevos del pedido (sin dar de alta): casilla «Sube a la web», una a una o todas (Rober, 9/12/2026). */}
      {nuevoArt && (
        <form
          className="flex flex-wrap items-end gap-2 border border-[#e8d58a] bg-[#fffbea] px-2 py-1.5 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault()
            void anadirNuevo()
          }}
        >
          <b className="w-full">Añadir artículo nuevo (aún sin dar de alta)</b>
          <label className="flex flex-col">Referencia del proveedor
            <input autoFocus className="gw-input w-[150px]" value={nuevoArt.ref} onChange={(e) => setNuevoArt({ ...nuevoArt, ref: e.target.value })} />
          </label>
          <label className="flex min-w-[220px] flex-1 flex-col">Descripción
            <input className="gw-input" value={nuevoArt.desc} onChange={(e) => setNuevoArt({ ...nuevoArt, desc: e.target.value })} />
          </label>
          <label className="flex flex-col">Cantidad
            <input className="gw-input w-[80px] text-right" inputMode="decimal" value={nuevoArt.cant} onChange={(e) => setNuevoArt({ ...nuevoArt, cant: e.target.value })} />
          </label>
          <label className="flex flex-col">Precio
            <input className="gw-input w-[90px] text-right" inputMode="decimal" value={nuevoArt.precio} onChange={(e) => setNuevoArt({ ...nuevoArt, precio: e.target.value })} />
          </label>
          <label className="flex flex-col">Dto. %
            <input className="gw-input w-[70px] text-right" inputMode="decimal" value={nuevoArt.dto} onChange={(e) => setNuevoArt({ ...nuevoArt, dto: e.target.value })} />
          </label>
          <button type="submit" className="gw-btn" disabled={guardandoNuevo}>{guardandoNuevo ? 'Añadiendo…' : 'Añadir'}</button>
          <button type="button" className="gw-btn" onClick={() => setNuevoArt(null)}>Cerrar</button>
          <span className="w-full text-[#7a6a2a]">Entra como artículo nuevo: el ERP le propone la descripción, el Fotógrafo le busca la foto y sale en amarillo en el Excel de GeminisWin. Su importe suma en el total del pedido.</span>
        </form>
      )}
      {preciosVenta.length > 0 && (
        <div className="border border-[#b9cdea] bg-[#f3f7fd] px-2 py-1 text-[13px]">
          <b>Precios de venta para GeminisWin ({preciosVenta.length})</b>
          <span className="ml-2 text-[#44597a]">
            PVP = el recomendado del proveedor (con IGIC) · Tarifas 1 a 5 = ese PVP sin IGIC · Tarifa 6 = con su descuento según el margen.
            {Number(cab?.gastos_proveedor) > 0 && <b className="ml-2">Portes: {eur(Number(cab?.gastos_proveedor))} €</b>}
          </span>
          <div className="text-[#44597a]">
            Familia: en los pedidos a Mándatelo sale puesta sola (A-Z Multiproducto Informática). Para cambiarla, escribe parte del nombre o el código y elige de la lista.
            {cab?.proveedor_codigo === '50403' && (
              <button type="button" className="gw-btn ml-2" title="Pone la familia 808075 «Artículos de Hogar (Depósito Mándatelo)» a todos los artículos de esta hoja, menos los obsequios web" onClick={() => void pedidoDeDeposito()}>
                Es un pedido de depósito (808075)
              </button>
            )}
            {preciosVenta.some((v) => !v.familia_codigo) && <b className="ml-1 text-[#9b1c1c]">Hay {preciosVenta.filter((v) => !v.familia_codigo).length} sin familia: ponla antes de mandarlo a Gemma.</b>}
          </div>
          <div className="text-[#44597a]">
            Plantilla de beneficios: en Mándatelo va por el IGIC (Info/web7% con el 7, Info/Web3% con el 3); en el resto la propone el ERP mirando los artículos parecidos. Cámbiala si no es la buena; si la borras, vuelve la propuesta.
            {preciosVenta.some((v) => !v.plantilla_codigo) && <b className="ml-1 text-[#9b1c1c]">Hay {preciosVenta.filter((v) => !v.plantilla_codigo).length} sin plantilla: ponla antes de mandarlo a Gemma.</b>}
          </div>
          <datalist id="plantillas-venta">
            {plantillasVenta.map((x) => <option key={x.codigo} value={x.codigo}>{x.descripcion ?? ''}</option>)}
          </datalist>
          <datalist id="familias-venta">
            {familiasVenta.filter((x) => x.codigo.length === 6).map((x) => <option key={x.codigo} value={`${x.codigo} · ${x.descripcion ?? ''}`} />)}
          </datalist>
          <div className="mt-1 max-h-[150px] overflow-auto">
            <table className="w-full border-collapse tabular-nums">
              <thead>
                <tr className="text-left text-[#44597a]">
                  <th className="pr-2">Código</th><th className="pr-2">Referencia</th><th className="pr-2">Cód. barras</th><th className="pr-2">Descripción</th>
                  <th className="pr-2">Familia</th><th className="pr-2">Plantilla</th><th className="pr-2 text-right">Coste</th><th className="pr-2 text-right">PVP</th>
                  <th className="pr-2 text-right">T1 a T5</th><th className="pr-2 text-right">T6</th><th className="pr-2 text-right">Margen</th><th>Aviso</th>
                </tr>
              </thead>
              <tbody>
                {preciosVenta.map((v) => (
                  <tr key={v.orden} className={v.aviso ? 'bg-[#fff3c4]' : undefined}>
                    <td className="pr-2">{v.articulo_codigo ?? (v.tipo === 'nuevo' ? 'NUEVO' : '')}</td>
                    <td className="pr-2">{v.referencia}</td>
                    <td className="pr-2">{v.ean}</td>
                    <td className="max-w-[320px] truncate pr-2" title={v.descripcion ?? ''}>{v.descripcion}</td>
                    <td className="pr-2">
                      <input
                        key={`${v.orden}-${v.familia_codigo ?? ''}`}
                        list="familias-venta"
                        defaultValue={v.familia_codigo ? `${v.familia_codigo} · ${nombreFamiliaVenta(v.familia_codigo)}` : ''}
                        placeholder="Falta la familia"
                        aria-label={`Familia de ${v.referencia ?? v.descripcion ?? 'la línea'}`}
                        title={v.familia_origen === 'ia' ? 'Propuesta por E-milio: revísala' : v.familia_origen === 'articulo' ? 'La que ya tiene el artículo' : v.familia_origen === 'mano' ? 'Puesta a mano' : v.familia_origen === 'regla' ? 'Familia por defecto de los pedidos a Mándatelo' : 'Sin familia'}
                        className={`h-6 w-[230px] border px-1 ${v.familia_codigo ? (v.familia_origen === 'ia' ? 'border-[#e0b84a] bg-[#fffbea]' : 'border-[#b9cdea] bg-white') : 'border-[#d9534f] bg-[#fdecec]'}`}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={(e) => { const cod = e.currentTarget.value.split('·')[0].trim(); if (cod !== (v.familia_codigo ?? '')) void cambiarFamiliaVenta(v.orden, cod) }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                      />
                    </td>
                    <td className="pr-2">
                      <input
                        key={`${v.orden}-pl-${v.plantilla_codigo ?? ''}`}
                        list="plantillas-venta"
                        defaultValue={v.plantilla_codigo ?? ''}
                        placeholder="Falta"
                        aria-label={`Plantilla de beneficios de ${v.referencia ?? v.descripcion ?? 'la línea'}`}
                        title={v.plantilla_origen === 'articulo' ? 'La que ya tiene el artículo' : v.plantilla_origen === 'similares' ? 'La más usada en los artículos parecidos: revísala' : v.plantilla_origen === 'familia' ? 'La de la familia' : v.plantilla_origen === 'mano' ? 'Puesta a mano' : v.plantilla_origen === 'regla' ? 'Mándatelo: según el IGIC del artículo' : 'Sin plantilla'}
                        className={`h-6 w-[110px] border px-1 ${v.plantilla_codigo ? (v.plantilla_origen === 'similares' ? 'border-[#e0b84a] bg-[#fffbea]' : 'border-[#b9cdea] bg-white') : 'border-[#d9534f] bg-[#fdecec]'}`}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={(e) => { const cod = e.currentTarget.value.trim(); if (cod !== (v.plantilla_codigo ?? '')) void cambiarPlantillaVenta(v.orden, cod) }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                      />
                    </td>
                    <td className="pr-2 text-right">{v.coste == null ? '' : eur(v.coste)}</td>
                    <td className="pr-2 text-right font-semibold">{v.pvp_recomendado == null ? '' : eur(v.pvp_recomendado)}</td>
                    <td className="pr-2 text-right">{v.tarifa_1_5 == null ? '' : eur(v.tarifa_1_5)}</td>
                    <td className="pr-2 text-right">{v.tarifa_6 == null ? '' : `${eur(v.tarifa_6)}${v.dto_t6_pct ? ` (-${v.dto_t6_pct} %)` : ''}`}</td>
                    <td className="pr-2 text-right">{v.margen_pct == null ? '' : `${Math.round(v.margen_pct)} %`}</td>
                    <td>{v.aviso}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {sinAlta.length > 0 && (
        <div className="border border-[#e8d58a] bg-[#fffbea] px-2 py-1 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <b>Artículos nuevos ({sinAlta.length}) · sube a la web: {sinAlta.filter((x) => x.subir_web).length}</b>
            <button type="button" className="gw-btn" disabled={guardandoWeb || sinAlta.every((x) => x.subir_web)} onClick={() => void marcarWeb(null, true)}>
              Todos a la web
            </button>
            <button type="button" className="gw-btn" disabled={guardandoWeb || sinAlta.every((x) => !x.subir_web)} onClick={() => void marcarWeb(null, false)}>
              Ninguno a la web
            </button>
            <span className="text-[#7a6a2a]">El Fotógrafo solo busca foto de los marcados. En las líneas, WEB = ya está en la web; NO = no está (eso se cambia en GeminisWin).</span>
          </div>
          <div className="text-[#7a6a2a]">Descripción web (características): sale en la hoja INFORME del Excel para pegarla en GeminisWin, pestaña Web → «Observaciones para la Web». Si está vacía, la IA la escribe al sacar el Excel solo con lo que dice el proveedor; corrígela aquí si hace falta.</div>
          <div className="mt-1 max-h-[220px] overflow-y-auto">
            {sinAlta.map((x) => (
              <div key={x.linea} className="border-b border-[#efe3ae] py-[2px]">
              <label className="flex cursor-pointer items-center gap-2 py-[1px]">
                <input type="checkbox" className="h-4 w-4" disabled={guardandoWeb} checked={x.subir_web} onChange={(e) => void marcarWeb([x.linea], e.target.checked)} />
                <span className="w-[120px] shrink-0 truncate tabular-nums">{x.referencia ?? '?'}</span>
                <span className="min-w-0 flex-1 truncate">{x.descripcion || x.descripcion_proveedor || ''}</span>
                <span className="shrink-0 tabular-nums">×{formatGw(x.cantidad, 0)}</span>
                {!lineasBloqueadas && (['igic_pct', 'canon'] as const).map((campo) => (
                  <span key={campo} className="flex shrink-0 items-center gap-1 text-[12px]" onClick={(e) => e.preventDefault()}>
                    {campo === 'igic_pct' ? 'IGIC %' : 'Canon'}
                    <input
                      key={`${campo}-${x[campo] ?? 0}`}
                      className={`gw-input gw-num !w-[58px] ${campo === 'igic_pct' && !x.igic_pct ? '!border-[#c42b1c] !bg-[#fdecea]' : ''}`}
                      inputMode="decimal"
                      placeholder={campo === 'igic_pct' ? 'Falta' : undefined}
                      defaultValue={x[campo] ? String(x[campo]).replace('.', ',') : ''}
                      title={campo === 'igic_pct' ? 'IGIC de este artículo nuevo. En rojo: el documento no lo trae y va al 0 %; escríbelo si lleva' : 'Canon por unidad (canon digital, LPI). Lleva IGIC.'}
                      onBlur={(e) => void cambiarNuevo(x.linea, campo, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                    />
                  </span>
                ))}
                {(() => { const ft = fotoDe(x); return ft ? <span className={`shrink-0 rounded px-1.5 text-[12px] font-semibold ${ft.clase}`} title={ft.ayuda}>{ft.texto}</span> : null })()}
                {!lineasBloqueadas && (
                  <button type="button" disabled={guardandoWeb}
                    className={`shrink-0 rounded border px-1.5 text-[12px] font-semibold ${x.marca_codigo === 'SOBREPEDIDO' ? 'border-[#1f4fbf] bg-[#e3ecff] text-[#1f4fbf]' : 'border-[#c9b96a] bg-white text-[#7a6a2a]'}`}
                    title={x.marca_codigo === 'SOBREPEDIDO' ? 'Va como código 3 (sobrepedido de cliente). Pulsa para dejarlo como artículo nuevo normal.' : 'Pasar a código 3 (sobrepedido de cliente): referencia con RE-, no sube a la web y no se le busca foto.'}
                    onClick={(e) => { e.preventDefault(); void pasarCodigo3(x.linea, x.marca_codigo !== 'SOBREPEDIDO') }}>
                    {x.marca_codigo === 'SOBREPEDIDO' ? 'Código 3 ✓' : 'Pasar a código 3'}
                  </button>
                )}
                {!lineasBloqueadas && (
                  <button type="button" className="shrink-0 px-1 text-[#b3261e]" title="Quitar este artículo nuevo del pedido" aria-label={`Quitar ${x.referencia ?? ''}`}
                    onClick={(e) => { e.preventDefault(); void quitarNuevo(x.linea, x.referencia) }}>
                    <X size={14} />
                  </button>
                )}
              </label>
              {!lineasBloqueadas && (
                <div className="mb-[2px] flex flex-wrap items-center gap-1.5 text-[12px]">
                  <b className="text-[#1f4fbf]">¿Ya lo tenemos?</b>
                  {sugeridos.filter((g) => g.linea === x.linea).map((g) => (
                    <button key={g.articulo} type="button" disabled={guardandoWeb || !!editLinea}
                      className="rounded border border-[#1f4fbf] bg-[#e3ecff] px-1.5 font-semibold text-[#1f4fbf] disabled:opacity-50"
                      title={`Poner el código ${g.articulo}. Su referencia: ${g.codigo_compra ?? '—'}${g.coste ? ` · coste ${eur(g.coste)} €` : ''}`}
                      onClick={() => void ponerCodigo(x, g.articulo)}>
                      {g.articulo} · {g.descripcion}{g.coste ? ` · ${eur(g.coste)} €` : ''}
                    </button>
                  ))}
                  <button type="button" disabled={guardandoWeb || !!editLinea} className="rounded border border-[#8a8a8a] bg-white px-1.5 font-semibold disabled:opacity-50"
                    title={editLinea ? 'Termina antes la línea que estás escribiendo' : 'Buscar el artículo por código, referencia o descripción y ponérselo'}
                    onClick={() => { setAsignando(x); setDialogo('asignar') }}>
                    Buscar código…
                  </button>
                </div>
              )}
              <textarea key={`${x.linea}:${x.web_observaciones ?? ''}`} rows={2} defaultValue={x.web_observaciones ?? ''} maxLength={2000} aria-label={`Descripción web de ${x.referencia ?? 'la línea'}`}
                placeholder="Descripción web: características del artículo"
                className="mb-[2px] w-full border border-[#d8c77a] bg-white px-1 py-[1px] text-[13px]" onBlur={(e) => void guardarWebNuevo(x.linea, e.target.value)} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pie: líneas, observaciones, estado y Actualizado, gastos y totales */}
      <div className="grid grid-cols-[465px_minmax(0,1fr)_minmax(0,500px)] gap-x-1.5">
        <div className="flex flex-col gap-[3px]">
          <div className="flex border border-[var(--gw-border)] bg-[var(--gw-face)]">
            <MiniBtn title="Importar líneas (pegar «código;cantidad;precio;dto» desde Excel)" disabled={!editing || !proveedor || lineasBloqueadas} onClick={() => terminarLinea() && setDialogo('importar')}>
              <Sheet size={15} />
            </MiniBtn>
            <MiniBtn title="Buscar artículo (Ctrl+Intro en código o descripción)" disabled={!editLinea} onClick={() => setDialogo('articulo')}>
              <Binoculars size={15} />
            </MiniBtn>
            <MiniBtn title="Nueva línea debajo de la seleccionada (también Ctrl+Insert) · Insert solo o flecha abajo en la última: al final" disabled={!editing || !cab || lineasBloqueadas} onClick={nuevaLineaEncima}>
              <FilePlus2 size={15} />
            </MiniBtn>
            <MiniBtn
              title="Añadir artículo nuevo (aún sin dar de alta; lo que en GeminisWin es el código 2 «ALTA NUEVA»): referencia, descripción, cantidad y precio"
              disabled={editing || !cab || cab.numero == null || lineasBloqueadas}
              onClick={() => setNuevoArt((v) => v ?? { ref: '', desc: '', cant: '', precio: '', dto: '' })}
            >
              <PackagePlus size={15} />
            </MiniBtn>
            <MiniBtn
              title="Modificar línea"
              disabled={!editing || !cab || !!editLinea || !lineas[sel] || lineasBloqueadas}
              onClick={() => editarLinea(sel)}
            >
              <FilePen size={15} />
            </MiniBtn>
            <MiniBtn title="Borrar línea (Ctrl+Supr)" disabled={!editing || !cab || (!lineas[sel] && !editLinea) || lineasBloqueadas} onClick={borrarLinea}>
              <FileX2 size={15} />
            </MiniBtn>
            <MiniBtn
              title="Excel para importar este pedido en GeminisWin (Excel 5.0/95, hoja «fichero»). Antes de mandarlo a Gemma se revisan descripción y referencia; también se puede solo descargar"
              disabled={editing || !cab || cab.numero == null || (!lineas.length && !sinAlta.length)}
              onClick={() => {
                if (cab?.numero != null) revision.abrir(cab.tienda_terminal_codigo, cab.numero)
              }}
            >
              <FileSpreadsheet size={15} className="text-[#127a12]" />
            </MiniBtn>
            <MiniBtn
              title="Revisar la propuesta del proveedor (PDF) con la IA y contestarle con confirmación o reparos"
              disabled={editing || !cab || cab.numero == null || !lineas.length}
              onClick={() => cab?.numero != null && navigate(`/gestor-pedidos-proveedor/semanal?vista=propuestas&pedido=${encodeURIComponent(cab.tienda_terminal_codigo)}-${cab.numero}`)}
            >
              <FileSearch size={15} className="text-[#1a4fd0]" />
            </MiniBtn>
            <MiniBtn
              title="Borrador de correo al proveedor: PDF con referencia, descripción y cantidad (sin precios) en Borradores de compras@. Lleva el correo de pedidos del proveedor si ya está repasado; si no, sin destinatario. Lo abres en Outlook, lo revisas y lo envías"
              disabled={editing || !cab || cab.numero == null || (!lineas.length && !sinAlta.length) || borrador?.estado === 'haciendo'}
              onClick={prepararBorrador}
            >
              <Mail size={15} className="text-[#8a3ab9]" />
            </MiniBtn>
          </div>
          {borrador && (
            <span className="rounded bg-[#e8f4e8] px-1.5 text-[13px] font-semibold text-[#1b5e20]" role="status">
              {borrador.estado === 'haciendo' ? (
                'Preparando el borrador en compras@…'
              ) : (
                <>
                  Borrador listo en compras@ {borrador.para?.length ? `para ${borrador.para.join(', ')}` : '(sin destinatario: ponlo tú)'}.{' '}
                  {borrador.enlace ? (
                    <a href={borrador.enlace} target="_blank" rel="noreferrer" className="underline">
                      Abrir en Outlook
                    </a>
                  ) : (
                    'Lo tienes en la carpeta Borradores.'
                  )}
                </>
              )}
            </span>
          )}
          {sinAlta.length > 0 && (
            <span className="rounded bg-[#fff3c4] px-1.5 text-[13px] font-semibold text-[#8a5a00]" title={sinAlta.map((x) => `${x.referencia ?? '?'} ×${x.cantidad}`).join('\n')}>
              + {sinAlta.length} línea(s) del documento sin dar de alta: van en amarillo en el Excel de GeminisWin
            </span>
          )}
          {gemma && gemma.estado !== 'repetido' && (
            <span
              className={`rounded px-1.5 text-[13px] font-semibold ${gemma.estado === 'subido' ? 'bg-[#dff3df] text-[#1d6b1d]' : gemma.estado === 'error' ? 'bg-[#fde2e2] text-[#a11]' : 'bg-[#e4ecfb] text-[#1a4fd0]'}`}
              title={gemma.resultado ?? ''}
            >
              {gemma.estado === 'subido'
                ? `Subido a GeminisWin por Gemma${gemma.compra_gw ? ` (compra ${gemma.compra_gw})` : ''}`
                : gemma.estado === 'error'
                  ? `Gemma no ha podido subirlo: ${gemma.resultado ?? 'sin motivo'}`
                  : gemma.copiado_en
                    ? 'En la carpeta de Gemma: lo sube a GeminisWin en su próxima pasada'
                    : 'En cola para Gemma (falta copiarlo a la carpeta)'}
            </span>
          )}
          <span className="gw-label !text-[17px]">Observaciones</span>
          <GwTextArea
            className={`${rapida ? '!h-[32px]' : '!h-[48px]'} resize-none !text-[16px]`}
            disabled={ro}
            value={cab?.observaciones ?? ''}
            onChange={(e) => patch({ observaciones: e.target.value || null })}
          />
          {!rapida && (
            <div className="grid grid-cols-[minmax(0,1fr)_150px] gap-x-1.5">
              <div className="flex min-w-0 flex-col gap-[3px]">
                <label className="gw-label flex items-center gap-1 !text-[17px]">
                  <input type="checkbox" disabled={ro} checked={!!cab?.proveedor_pagado} onChange={(e) => patch({ proveedor_pagado: e.target.checked })} />
                  Factura proveedor pagada
                </label>
                {selectFormaPago('forma_pago_codigo', 'forma_pago')}
                <label className="gw-label flex items-center gap-1 !text-[17px]">
                  <input type="checkbox" disabled={ro} checked={!!cab?.no_pasar_contabilidad} onChange={(e) => patch({ no_pasar_contabilidad: e.target.checked })} />
                  No pasar a contabilidad
                </label>
              </div>
              <div className="flex flex-col gap-[3px]">
                <button
                  type="button"
                  className="gw-btn !h-[36px] gap-1 !text-[18px]"
                  disabled={!cab || cab.numero == null || saving}
                  title="Marca el pedido como pagado al proveedor"
                  onClick={togglePagado}
                >
                  <Marca on={!!cab?.pagado} />
                  Pagado
                </button>
                <button
                  type="button"
                  className="gw-btn !h-[36px] gap-1 !text-[18px]"
                  disabled={!cab || cab.numero == null}
                  title="Pagos al proveedor"
                  onClick={() => navigate('/pagos-proveedor')}
                >
                  <Wallet size={15} className="text-[#8a6d1d]" />
                  <span>
                    <u>P</u>agos
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-[3px]">
          <div className="flex h-[34px] items-center gap-4 px-1 text-[17px] text-[#1a4fd0]">
            <span>Nº Lineas: {lineas.length}</span>
            <span title="Stock del artículo de la línea seleccionada en el almacén del pedido">Stock: {stockSel != null ? formatGw(stockSel, 2) : ''}</span>
          </div>
          <div className="flex gap-1">
            <GwSelect className="!h-[36px] !text-[19px]" disabled={ro} value={cab?.estado ?? 'pendiente'} onChange={(e) => patch({ estado: e.target.value })}>
              {ESTADOS_COMPRA.filter((s) => ESTADOS_COMPRA_USO.includes(s.v) || s.v === (cab?.estado ?? 'pendiente')).map((s) => (
                <option key={s.v} value={s.v}>
                  {s.t}
                </option>
              ))}
            </GwSelect>
            <button
              type="button"
              className="gw-btn !h-[36px] w-[150px] shrink-0 gap-1 !text-[18px] !opacity-100 disabled:!text-black"
              disabled={!cab || cab.numero == null || cab.stock_movido || saving}
              title={cab?.stock_movido ? `Actualizado el ${cab.fecha_recepcion ?? ''}` : 'Actualizar: mueve el stock y recalcula los costes'}
              onClick={actualizar}
            >
              <Marca on={!!cab?.stock_movido} />
              {rapida ? 'Actualiz.' : 'Actualizado'}
            </button>
          </div>
          {!rapida && (
            <>
              <div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1">
                <span className="gw-label !text-[16px]">Gastos proveed.:</span>
                <GwNumber decimals={2} disabled={ro} value={cab?.gastos_proveedor ?? 0} onChange={(v) => patch({ gastos_proveedor: v ?? 0 })} />
                <GwNumber decimals={2} value={r3(tot.gastos + tot.igicGastos)} />
              </div>
              <div className="grid grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1">
                <button
                  type="button"
                  className="gw-btn !h-[28px] !text-[16px]"
                  disabled={ro}
                  title="Canon de las líneas (solo en alta o modificación)"
                  onClick={() => setMensaje(`Total canon: ${formatGw(tot.canon, 2)}. El canon de cada artículo se escribe en la columna «Canon» de su línea.`)}
                >
                  Canon
                </button>
                <span className="whitespace-nowrap text-right text-[16px]">Y Transporte:</span>
                <span className="pr-1 text-right text-[17px] font-bold">{formatGw(tot.transporte, 2)}</span>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-x-1">
                <button
                  type="button"
                  className="gw-btn !h-[28px] !justify-end truncate !text-[16px]"
                  disabled={ro}
                  title="Otros gastos adicionales (reparto de gastos): abre la ventana «Gastos adicionales - Compras». Solo en alta o modificación"
                  onClick={abrirGastos}
                >
                  <span>
                    <u>O</u>tros gastos adicionales:
                  </span>
                </button>
                <span className="pr-1 text-right text-[17px] font-bold" title="Importe de los otros gastos adicionales (sin IGIC)">
                  {formatGw(tot.otros, 2)}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col gap-[3px] text-[17px] font-bold">
          <div className="grid grid-cols-[46px_88px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1">
            <span />
            <span />
            <span />
            <span className="text-right text-[#1a4fd0]" title="Subtotal">
              {formatGw(tot.subtotal, 2)}
            </span>
            <span className="gw-label !text-[17px]">Dto.:</span>
            <GwNumber decimals={2} disabled={ro} value={cab?.descuento_pie_pct ?? 0} onChange={(v) => patch({ descuento_pie_pct: v ?? 0 })} />
            <GwNumber decimals={2} value={tot.totalDto} />
            <span className="text-right" title="Base tras el descuento de pie">
              {formatGw(tot.base, 2)}
            </span>
            <span className="gw-label !text-[17px]">Igic:</span>
            <GwNumber decimals={2} disabled={ro} value={cab?.igic_pie_pct ?? 0} onChange={(v) => patch({ igic_pie_pct: v ?? 0 })} />
            <span className="text-right" title="IGIC de las líneas">
              {formatGw(tot.igicLineas, 2)}
            </span>
            {rapida ? (
              <span className="text-right text-[#1a4fd0]" title="Total">
                {formatGw(tot.total, 2)}
              </span>
            ) : (
              <span className="border border-[var(--gw-border)] bg-white px-1 text-right" title="Base">
                {formatGw(tot.base, 2)}
              </span>
            )}
            {!rapida && (
              <>
                <span className="gw-label !text-[17px]">Igic:</span>
                <GwNumber decimals={2} disabled={ro} value={cab?.gastos_proveedor_igic_pct ?? 0} onChange={(v) => patch({ gastos_proveedor_igic_pct: v ?? 0 })} />
                <span className="text-right" title="IGIC de los gastos del proveedor">
                  {formatGw(tot.igicGastos, 2)}
                </span>
                <span className="text-right text-[#1a4fd0]" title="Base con gastos del proveedor">
                  {formatGw(tot.baseConGastos, 2)}
                </span>
                <span />
                <span className="text-right" title="Total canon">
                  {tot.canon ? formatGw(tot.canon, 2) : ''}
                </span>
                <span className="text-right" title="Total IGIC (líneas, gastos y transporte)">
                  {formatGw(tot.totalIgic, 2)}
                </span>
                <span className="text-right" title="Total del documento">
                  {formatGw(tot.total, 2)}
                </span>
                <span />
                <span className="text-right" title="IGIC de los otros gastos adicionales">
                  {formatGw(tot.otrosIgic, 2)}
                </span>
                <span className="text-right" title="Total de los otros gastos adicionales">
                  {formatGw(tot.otrosTotal, 2)}
                </span>
                <span className="text-right text-[#1a4fd0]" title="Total con otros gastos adicionales">
                  {formatGw(tot.totalConOtros, 2)}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <CompraBar
        mode={mode}
        canNavigate={canNavigate}
        saving={saving}
        onFirst={() => irNav('primero')}
        onPrev={() => irNav('anterior')}
        onNext={() => irNav('siguiente')}
        onLast={() => irNav('ultimo')}
        onSort={() => setOrden((o) => (o === 'numero' ? 'proveedor' : 'numero'))}
        onSearch={() => setDialogo('buscar')}
        // Impresora: abre sus «Informes de…», como GeminisWin (Luis, 30/10/2026).
        onPrint={() => navigate('/listados-compras/pedidos')}
        onNew={() => navigate(rutaNuevo)}
        onEdit={() => cab && setMode('edicion')}
        puedeEliminar={!!cab && cab.numero != null && !cab.stock_movido && !cab.recibido}
        onDelete={eliminarPedido}
        onSave={pedirGuardar}
        onCancel={cancelar}
        onExit={() => navigate('/')}
      />
      <div className="flex justify-between gap-4 text-[12px] text-[#444]">
        <span>
          {cargando
            ? 'Cargando…'
            : !cab
              ? 'No hay pedidos a proveedor. Pulsa Nuevo para crear uno.'
              : mode === 'alta'
                ? 'Alta de pedido a proveedor · el número se asigna al guardar (F1)'
                : mode === 'edicion'
                  ? 'Modificando · F1 guarda'
                  : `Orden: ${orden === 'numero' ? 'por número' : 'por proveedor'}${textoRegistro(nav)}`}
          {!rapida && (
            <button type="button" className="ml-3 inline-flex items-center gap-1 text-[#1a4fd0] underline" onClick={() => setAyuda(true)}>
              <HelpCircle size={12} /> Operativa
            </button>
          )}
        </span>
        {mensaje && <span className="font-bold text-[#c42b1c]">{mensaje}</span>}
      </div>

      {ventanaGastos && editing && (
        <GastosAdicionalesCompra
          gastos={gastos}
          conceptos={conceptos}
          onDocumentosCambiados={cargarConceptos}
          formasPago={formasPago}
          importeBloqueado={lineasBloqueadas}
          onChange={cambiarGasto}
          onCerrar={() => setVentanaGastos(false)}
        />
      )}
      {preguntaAbono && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-[240px]">
          <GwWindow title="Compras" onClose={() => responderAbono(false)} className="w-[620px] max-w-[95vw]">
            <div className="flex flex-col gap-8 bg-white px-9 pb-11 pt-12">
              <div className="flex items-center gap-4">
                <span className="flex h-[56px] w-[56px] shrink-0 items-center justify-center rounded-full bg-[#1976d2] text-[34px] font-bold leading-none text-white">?</span>
                <span className="text-[18px]">¿Desea poner todas las cantidades en Negativo?</span>
              </div>
              <div className="flex justify-end gap-4">
                <button type="button" autoFocus className="gw-btn !h-[40px] w-[135px] !text-[18px]" onClick={() => responderAbono(true)}>
                  Sí
                </button>
                <button type="button" className="gw-btn !h-[40px] w-[135px] !text-[18px]" onClick={() => responderAbono(false)}>
                  No
                </button>
              </div>
            </div>
          </GwWindow>
        </div>
      )}
      {ayuda && (
        <GwVentanaFlotante titulo="Operativa — Compras" onCerrar={() => setAyuda(false)} ancho={620}>
          <GwOperativa bloques={OPERATIVA} />
        </GwVentanaFlotante>
      )}

      {dialogo === 'proveedor' && (
        <GwLookupDialog
          title="Proveedores"
          table="proveedor"
          eq={{ tipo: 'proveedor' }}
          columns={LOOKUP_PROVEEDOR}
          searchColumns={['codigo', 'nombre', 'nif']}
          orderBy="codigo"
          keyColumn="codigo"
          onClose={() => setDialogo(null)}
          onPick={(r) => {
            setDialogo(null)
            elegirProveedor(String(r.codigo))
          }}
        />
      )}
      {(dialogo === 'almacen' || dialogo === 'transportista') && (
        <GwLookupDialog
          title={dialogo === 'almacen' ? 'Almacenes' : 'Transportistas'}
          table={dialogo}
          columns={LOOKUP_CODIGO}
          searchColumns={['codigo', 'nombre']}
          orderBy="codigo"
          keyColumn="codigo"
          onClose={() => setDialogo(null)}
          onPick={(r) => {
            const d = dialogo
            setDialogo(null)
            if (d === 'almacen') patch({ almacen_codigo: String(r.codigo) })
            else patch({ transportista_codigo: String(r.codigo) })
          }}
        />
      )}
      {(dialogo === 'forma_pago' || dialogo === 'forma_pago_t') && (
        <GwLookupDialog
          title="Formas de pago"
          table="forma_pago"
          columns={LOOKUP_FORMA_PAGO}
          searchColumns={['codigo', 'descripcion']}
          orderBy="descripcion"
          keyColumn="codigo"
          onClose={() => setDialogo(null)}
          onPick={(r) => {
            const d = dialogo
            setDialogo(null)
            patch(d === 'forma_pago' ? { forma_pago_codigo: String(r.codigo) } : { transporte_forma_pago_codigo: String(r.codigo) })
          }}
        />
      )}
      {dialogo === 'articulo' && (
        <GwLookupDialog
          title="Artículos"
          table="articulo"
          columns={LOOKUP_ARTICULO}
          searchColumns={['codigo_interno', 'codigo_compra_habitual', 'descripcion', 'codigo_barras_principal']}
          orderBy="descripcion"
          keyColumn="codigo_interno"
          filtroInicial={filtroArticulo}
          posicionar={posicionarArticulo ? 'descripcion' : undefined}
          onClose={() => { setDialogo(null); setFiltroArticulo('') }}
          onPick={async (r) => {
            setDialogo(null)
            setFiltroArticulo('')
            if (!editLinea) return
            const n = ++cargaArticulo.current
            buscandoArticulo.current = true
            const l = await lineaDesdeArticulo(String(r.codigo_interno), editLinea.l)
            if (n !== cargaArticulo.current) return
            buscandoArticulo.current = false
            if (l) setEditLinea((e) => aplicarArticulo(e, l, CANTIDADES_LINEA))
          }}
        />
      )}
      {dialogo === 'asignar' && asignando && (
        <GwLookupDialog
          title={`¿Qué artículo nuestro es ${asignando.referencia ?? ''}?`}
          table="articulo"
          columns={LOOKUP_ARTICULO}
          searchColumns={['codigo_interno', 'codigo_compra_habitual', 'descripcion', 'codigo_barras_principal']}
          orderBy="descripcion"
          keyColumn="codigo_interno"
          onClose={() => { setDialogo(null); setAsignando(null) }}
          onPick={(r) => {
            const x = asignando
            setDialogo(null)
            setAsignando(null)
            void ponerCodigo(x, String(r.codigo_interno))
          }}
        />
      )}
      {listaOrd.dialogo}
      {dialogo === 'buscar' && (
        <GwLookupDialog
          title="Localizar pedidos a proveedor"
          table="pedido_proveedor"
          columns={LOOKUP_PEDIDO}
          searchColumns={['proveedor_codigo', 'numero_factura_proveedor_externo']}
          orderBy="numero"
          keyColumn="numero"
          onClose={() => setDialogo(null)}
          onPick={(r) => {
            setDialogo(null)
            ir({ t: String(r.tienda_terminal_codigo), n: Number(r.numero) })
          }}
        />
      )}
      {dialogo === 'importar' && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 pt-28" onClick={() => setDialogo(null)}>
          <div onClick={(e) => e.stopPropagation()}>
            <GwWindow title="Importar líneas" onClose={() => setDialogo(null)} className="w-[520px]">
              <div className="flex flex-col gap-2 p-2">
                <span className="gw-label">Una línea por renglón: código;cantidad;precio;dto (precio y dto opcionales). Se puede pegar desde Excel.</span>
                <GwTextArea className="!h-[200px] font-mono" value={importTexto} onChange={(e) => setImportTexto(e.target.value)} />
                <div className="flex justify-end gap-2">
                  <button type="button" className="gw-btn w-[110px]" onClick={() => setDialogo(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="gw-btn w-[110px]" disabled={!importTexto.trim()} onClick={importarLineas}>
                    Importar
                  </button>
                </div>
              </div>
            </GwWindow>
          </div>
        </div>
      )}
    </div>
  )
}

/** Cte. Neto Ant.: rojo si el coste neto nuevo sube, verde si baja, gris si se mantiene. */
function colorAnterior(l: LineaCompra) {
  if (l.coste_anterior == null) return 'text-[#808080]'
  const nuevo = netoLinea(l)
  const ant = r3(l.coste_anterior)
  if (nuevo > ant + 0.0005) return 'text-[#e00000]'
  if (nuevo < ant - 0.0005) return 'text-[#127a12]'
  return 'text-[#808080]'
}

function Marca({ on }: { on: boolean }) {
  return on ? <Check size={14} strokeWidth={3} className="text-[#127a12]" /> : <X size={14} strokeWidth={3} className="text-[#c42b1c]" />
}

function Campo({ label, labelRest, title, right, children }: { label: ReactNode; labelRest?: string; title?: string; right?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col" title={title}>
      <span className={`gw-label !text-[17px] ${right ? 'text-right' : ''}`}>
        {label}
        {labelRest}
      </span>
      {children}
    </div>
  )
}

function MiniBtn({ title, disabled, onClick, children }: { title: string; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="flex h-[30px] flex-1 items-center justify-center gap-1 gw-boton-barra"
    >
      {children}
    </button>
  )
}

/** Al cambiar de artículo, la línea conserva sus cantidades. */
const CANTIDADES_LINEA = ['bultos', 'cajas', 'cantidad', 'bonificacion'] as const

/** Foco en la casilla con todo marcado: lo que se escriba sustituye al valor. */
function irA(campo: HTMLInputElement | undefined) {
  campo?.focus()
  campo?.select()
}

function FilaEdicion({
  l,
  rapida,
  onChange,
  onCodigo,
  onBuscar,
  esUltima,
  columna,
  onMover,
  onNueva,
  onBorrar,
  onOk,
  onCancel,
}: {
  l: LineaCompra
  rapida: boolean
  /** Es la última línea del pedido. */
  esUltima: boolean
  /** Casilla que coge el foco al abrirse. */
  columna: number
  /** ↑/↓: a la línea de al lado, en la misma casilla. false = no se ha movido. */
  onMover: (paso: 1 | -1, columna: number) => boolean
  onChange: (p: Partial<LineaCompra>) => void
  onCodigo: (c: string) => void
  /** Ctrl+Intro en código o descripción: buscador de artículos con lo escrito. */
  onBuscar: (texto: string, alfabetico?: boolean) => void
  /** Ctrl+Insert: línea nueva debajo. */
  onNueva: () => void
  /** Ctrl+Supr: borra la línea (pregunta antes). */
  onBorrar: () => void
  /** Intro en la última casilla. */
  onOk: () => unknown
  /** Esc: deja la línea como estaba. */
  onCancel: () => void
}) {
  const filaRef = useRef<HTMLTableRowElement>(null)
  // Al abrirse, el foco va a su casilla y la fila queda a la vista. Solo al montar: después manda el usuario.
  useEffect(() => {
    filaRef.current?.scrollIntoView({ block: 'nearest' })
    const campos = filaRef.current?.querySelectorAll('input')
    irA(campos?.[Math.min(columna, campos.length - 1)])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Los números se dan por escritos al salir de la casilla: las teclas salen primero y actúan ya con el dato puesto.
  const acciones = useRef({ onMover, onNueva, onOk })
  useLayoutEffect(() => {
    acciones.current = { onMover, onNueva, onOk }
  })
  function teclas(e: KeyboardEventReact<HTMLTableRowElement>) {
    if (!(e.target instanceof HTMLInputElement)) return
    if ((e.ctrlKey || e.metaKey) && (e.key === 'Insert' || e.key === 'Delete')) {
      e.preventDefault()
      e.stopPropagation() // la pantalla también atiende estas teclas: sin esto borraría dos líneas
      if (e.key === 'Delete') return onBorrar()
      e.target.blur()
      window.setTimeout(() => acciones.current.onNueva(), 0)
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const campo = e.target
    const campos = Array.from(filaRef.current?.querySelectorAll('input') ?? [])
    const col = campos.indexOf(campo)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
      return
    }
    const paso = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    // ←/→: a la casilla de al lado, si está entera marcada (recién entrado) o el cursor ya está en ese borde del texto.
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const der = e.key === 'ArrowRight'
      const ini = campo.selectionStart ?? 0
      const fin = campo.selectionEnd ?? 0
      const entera = ini === 0 && fin === campo.value.length
      const borde = ini === fin && ini === (der ? campo.value.length : 0)
      if (!entera && !borde) return
      e.preventDefault()
      irA(campos[der ? col + 1 : col - 1])
      return
    }
    const ultima = e.key === 'Enter' && col === campos.length - 1
    if (!paso && !ultima) return
    e.preventDefault()
    e.stopPropagation()
    // Con la flecha mantenida no se crea una línea nueva al llegar al final.
    if (e.repeat && paso > 0 && esUltima) return
    // Referencia recién tecleada: primero se busca su artículo.
    if (paso && col === 0 && codigo && codigo !== (l.codigo_compra ?? '')) {
      if (codigo !== enviado.current) buscar(codigo)
      return
    }
    campo.blur()
    window.setTimeout(() => {
      const hecho = paso ? acciones.current.onMover(paso, col) : acciones.current.onOk()
      if (!hecho && campo.isConnected) irA(campo)
    }, 0)
  }
  const [codigo, setCodigo] = useState(l.codigo_compra ?? '')
  useEffect(() => setCodigo(l.codigo_compra ?? ''), [l.codigo_compra])
  // Código ya enviado a buscar con Intro: al salir del campo no se vuelve a cargar.
  const enviado = useRef<string | null>(null)
  const buscar = (c: string) => {
    enviado.current = c
    onCodigo(c)
  }
  const celda = '!h-[21px] !border-0 !px-1 !text-[15px]'
  // Bultos y cajas calculan la cantidad con las unidades por caja y cajas por bulto del artículo.
  const porCajas = (cajas: number) => (l.unidades_por_caja > 0 ? { cajas, cantidad: cajas * l.unidades_por_caja } : { cajas })
  const porBultos = (bultos: number) =>
    l.cajas_por_bulto > 0 ? { bultos, ...porCajas(bultos * l.cajas_por_bulto) } : { bultos }
  return (
    <tr ref={filaRef} data-linea-abierta className="scroll-mt-[26px] bg-[#fff8dc]" onKeyDown={teclas}>
      <td className="!p-0">
        <GwInput
          className={celda}
          placeholder="Referencia (+código)"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              enviado.current = codigo // al salir del campo hacia el buscador no se busca lo escrito
              onBuscar(codigo)
              return
            }
            if (e.key === 'Enter') buscar(codigo)
          }}
          onBlur={() => codigo && codigo !== l.codigo_compra && codigo !== enviado.current && buscar(codigo)}
        />
      </td>
      <td className="!p-0">
        <GwInput
          className={celda}
          value={l.descripcion ?? ''}
          onChange={(e) => onChange({ descripcion: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              onBuscar(l.descripcion ?? '', true)
            }
          }}
        />
      </td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={2} value={l.bultos} onChange={(v) => onChange(porBultos(v ?? 0))} />
      </td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={2} value={l.cajas} onChange={(v) => onChange(porCajas(v ?? 0))} />
      </td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={3} value={l.cantidad} onChange={(v) => onChange({ cantidad: v ?? 0 })} />
      </td>
      <td className={`text-right ${colorAnterior(l)}`}>{l.coste_anterior != null ? formatGw(l.coste_anterior, 3) : ''}</td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={3} value={l.precio_compra} onChange={(v) => onChange({ precio_compra: v ?? 0 })} />
      </td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={2} value={l.descuento_pct} onChange={(v) => onChange({ descuento_pct: v ?? 0 })} />
      </td>
      <td className="!p-0">
        <GwNumber className={celda} decimals={2} value={l.igic_pct} onChange={(v) => onChange({ igic_pct: v ?? 0 })} />
      </td>
      {!rapida && (
        <td className="!p-0">
          <GwNumber className={celda} decimals={3} value={l.canon} onChange={(v) => onChange({ canon: v ?? 0 })} />
        </td>
      )}
      <td className="!p-0">
        <GwNumber className={celda} decimals={2} value={l.bonificacion} onChange={(v) => onChange({ bonificacion: v ?? 0 })} />
      </td>
      <td className="text-right">{formatGw(subLinea(l), 2)}</td>
    </tr>
  )
}
