// Excel para importar un pedido a proveedor del ERP en GeminisWin (Gestor de Pedidos 2.0, 18/11/2026).
//
// Mismo fichero que genera la app de Importación de Pedidos (importacion-pedidos-proveedores.html), que GeminisWin
// ya acepta: Excel 5.0/95 (.xls, BIFF5), una hoja llamada «fichero», la cabecera en las mismas celdas que la
// plantilla oficial (Almacén, Proveedor, Nº Pedido, Fecha y el recordatorio de familias), los rótulos en la fila 11, la 12 vacía, las líneas desde la fila
// 13 y el total al final. Un solo descuento por línea y sin tildes ni Ñ (ese formato no las admite).
//
// Se usa la MISMA librería y versión que esa app (SheetJS 0.18.5) para que el fichero sea idéntico; se carga solo
// cuando se pulsa el botón, desde cdnjs y con huella de integridad (si el fichero cambiara, el navegador no lo usa).

import { supabase } from './supabase'
import { estilarXls, marcarTildes, RAYA_ARRIBA, RAYA_ABAJO, NUEVO, EXPO, type Cfb, type ColumnaTexto } from './biffEstilos'

const LIBRERIA = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
const HUELLA = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw'

type Celda = string | number
interface SheetJS {
  utils: {
    aoa_to_sheet(aoa: Celda[][]): Record<string, unknown>
    book_new(): unknown
    book_append_sheet(wb: unknown, ws: unknown, nombre: string): void
    sheet_to_json(ws: unknown, op: { header: 1; raw: boolean; defval: string }): unknown[][]
  }
  writeFile(wb: unknown, nombre: string, op: { bookType: string }): void
  write(wb: unknown, op: { bookType: string; type: 'array' }): ArrayBuffer
  CFB: Cfb
  read(datos: ArrayBuffer, op: { type: 'array' }): { SheetNames: string[]; Sheets: Record<string, unknown> }
}

let cargando: Promise<SheetJS> | null = null

function cargarLibreria(): Promise<SheetJS> {
  const ya = (window as unknown as { XLSX?: SheetJS }).XLSX
  if (ya) return Promise.resolve(ya)
  if (cargando) return cargando
  cargando = new Promise<SheetJS>((ok, mal) => {
    const s = document.createElement('script')
    s.src = LIBRERIA
    s.integrity = HUELLA
    s.crossOrigin = 'anonymous'
    s.async = true
    s.onload = () => {
      const x = (window as unknown as { XLSX?: SheetJS }).XLSX
      if (x) ok(x)
      else mal(new Error('No se pudo preparar el Excel.'))
    }
    s.onerror = () => {
      cargando = null
      mal(new Error('No se pudo preparar el Excel (sin conexión con el servidor de la librería). Inténtalo de nuevo.'))
    }
    document.head.appendChild(s)
  })
  return cargando
}

export interface LineaExcelGw {
  ean: string
  marca: string
  ref: string
  descripcion: string
  cajas: number | null
  uds_caja: number | null
  unidades: number
  precio: number
  descuento: number
  igic: number
  importe: number
  familia: string
  /** Código de nuestro artículo, si se sabe (sirve para reconocer el expositor). */
  articulo?: string | null
  /** Referencia del expositor del que sale la línea, si es un componente desglosado. */
  desglose?: string | null
  /** Componente de expositor que no está dado de alta en nuestro sistema. */
  nuevo?: boolean
  /** Artículo nuevo que aún lleva la descripción del proveedor (falta la propuesta con nuestro estilo). */
  sin_propuesta?: boolean
  /** Expositor del que sale el componente (para pedir sus descripciones). */
  expositor_id?: number | null
  /** Línea sin alta de un pedido importado. */
  linea_sin_alta?: number | null
  /** Descripción web del artículo nuevo (GeminisWin, pestaña Web → «Observaciones para la Web»). */
  web?: string | null
  sin_web?: boolean
  /** Plantilla de beneficios propuesta para el artículo nuevo (la de los artículos parecidos). */
  plantilla?: string | null
  /** Línea del pedido (las que tienen artículo nuestro o descripción propia en el pedido). */
  linea?: number | null
  /** Línea del expositor de la que sale el componente. */
  expositor_linea?: number | null
  /** La propia línea del expositor, a 0 €, delante de sus artículos (para que se vea de dónde salen). */
  cabecera_expositor?: boolean
}

export interface PedidoExcelGw {
  tienda?: string
  /** 'GW' si el pedido nació en GeminisWin (su número es el de allí); si no, es del ERP. */
  origen?: string | null
  numero: number
  fecha: string
  proveedor: string
  proveedor_nombre: string | null
  almacen: string | null
  estado?: string | null
  /** Número y fecha (dd/mm/aaaa) de la factura del proveedor, si el pedido los tiene: Gemma los pone al liquidar la compra. */
  factura?: string | null
  factura_fecha?: string | null
  /** Fecha prevista de llegada (dd/mm/aaaa): la del pedido o fecha del pedido + plazo del proveedor. */
  llegada?: string | null
  plazo_dias?: number | null
  llegada_fijada?: boolean
  lineas: LineaExcelGw[]
}

/** El formato Excel 5.0/95 no admite tildes ni Ñ: se cambian por la letra sin tilde. */
export function quitarAcentos(v: Celda): Celda {
  if (typeof v !== 'string') return v
  return v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[Ññ]/g, (m) => (m === 'Ñ' ? 'N' : 'n'))
}

const n2 = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100

/** Filas de la hoja «fichero», celda a celda como la plantilla de GeminisWin (14 columnas, A..N). */
export function filasExcelGw(p: PedidoExcelGw): Celda[][] {
  const fila = (): Celda[] => new Array<Celda>(14).fill('')
  const aoa: Celda[][] = []
  let r: Celda[]
  r = fila(); r[7] = 'RECORDATORIO DE FAMILIAS '; aoa.push(r)
  r = fila(); r[4] = 'ALMACEN'; r[5] = p.almacen ?? ''; r[6] = 1001; r[7] = 'L} LIBROS DE TEXTOS'
  r[11] = 20; r[12] = '-} ARTICULOS de DISENO (Escolar)'; aoa.push(r)
  r = fila(); r[6] = 100100; r[7] = 'Libros de Textos Pvp Fijo'; aoa.push(r)
  r = fila(); r[2] = 'PROVEEDOR;'; r[3] = p.proveedor; r[6] = 100125; r[7] = 'Libros de Textos L} (-25%) '; aoa.push(r)
  r = fila(); r[6] = 100130; r[7] = 'Libros de Textos L} (-30%) '
  r[11] = 209102; r[12] = 'ARTICULOS DISENO (Varios)     '; r[13] = 'NO WEB'; aoa.push(r)
  r = fila(); r[2] = 'N_ Pedido'; r[3] = String(p.numero); r[4] = 'FECHA'; r[5] = p.fecha; r[6] = 1002; r[7] = 'Libros SINLI'
  r[11] = 209162; r[12] = 'MOCHILAS (Diseno)                            '; r[13] = 'NO WEB'; aoa.push(r)
  r = fila(); r[6] = 100200; r[7] = 'Libros SINLI Pvp Fijo'
  r[11] = 209155; r[12] = 'Artículos Diseño (SUBEN A Web)               '; r[13] = 'SUBE A WEB'; aoa.push(r)
  r = fila(); r[6] = 100225; r[7] = 'Libros SINLI  (-25%) '
  r[11] = 209162; r[12] = 'MOCHILAS (Diseño) SOLO  ALTA EN WEB                           '; r[13] = 'SUBE A WEB'; aoa.push(r)
  r = fila(); r[6] = 100230; r[7] = 'Libros SINLI  (-30%) '; aoa.push(r)
  r = fila(); r[6] = 100235; r[7] = 'Libros SINLI  (-35%) '; aoa.push(r)
  // Los rótulos de las columnas van en la fila 11 y la fila 12 se queda VACÍA (Rober, 16 y 18/12/2026): con la
  // configuración «Libros y Nuevos» GeminisWin empieza a leer en la fila 12 y da por línea toda fila que tenga algo en la
  // columna A (código de barras) o en la C (referencia). Con los rótulos en la 12 metía una primera línea falsa:
  // primero «Rfcia. Proveedor / DESCRIPCION» y, al vaciar solo la C, «Codigo I.S.B.N. -> DESCRIPCION» como alta nueva.
  aoa.push(['Codigo I.S.B.N.', 'MARCA/EDITORIAL', 'Rfecia. Compra', 'DESCRIPCION', 'Caja', 'Ud./Caja', 'Udes', 'Precio U.', 'Dcto', 'Igic', 'IMPORTE', '', 'COD. FAMILIA', ''])
  aoa.push(fila())
  for (const l of p.lineas) {
    aoa.push([
      l.ean ?? '', l.marca ?? '', l.ref ?? '', l.descripcion ?? '',
      l.cajas ?? '', l.uds_caja ?? '', Number(l.unidades) || 0, Number(l.precio) || 0,
      n2(l.descuento), Number(l.igic) || 0, n2(l.importe), '', l.familia ?? '', '',
    ])
  }
  const total = p.lineas.reduce((s, l) => s + (Number(l.importe) || 0), 0)
  r = fila(); r[9] = 'TOTAL'; r[10] = n2(total); aoa.push(r)
  return aoa.map((f) => f.map(quitarAcentos))
}

export function nombreExcelGw(p: Pick<PedidoExcelGw, 'numero' | 'proveedor' | 'proveedor_nombre' | 'origen'>): string {
  // Orden fijo (Rober, 16/12/2026): Proveedor + «Pedido GW» + «ERP n42 Dic26». Ej.: «SAM MANIPULADOS_Pacsa_Pedido GW_ERP n42 Dic26.xls».
  const prov = String(quitarAcentos(p.proveedor_nombre || p.proveedor || 'PROVEEDOR')).replace(/[^\w ]+/g, '_').replace(/\s+/g, ' ').replace(/ ?_ ?/g, '_').replace(/^[_ ]+|[_ ]+$/g, '')
  const hoy = new Date()
  const mes = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][hoy.getMonth()]
  return `${prov || 'PROVEEDOR'}_Pedido GW_${p.origen === 'GW' ? 'GW' : 'ERP'} n${p.numero} ${mes}${String(hoy.getFullYear()).slice(2)}.xls`
}

/**
 * Lee el pedido del ERP, monta el Excel, lo descarga y lo deja en la cola de Gemma (4/12/2026, Rober: «que todos esos Excel se
 * guarden en una carpeta» y Gemma los suba a GeminisWin). Antes, los artículos nuevos sin descripción propuesta la piden a la IA
 * (con el estilo de los artículos parecidos ya dados de alta): es la descripción con la que GeminisWin los dará de alta.
 * Devuelve un texto para enseñar (aviso o error), o null si fue bien sin nada que contar.
 */
export async function descargarExcelGw(tienda: string, numero: number, opciones: { descargar?: boolean; encolar?: boolean } = {}): Promise<string | null> {
  try {
    const p = await leerPedidoGw(tienda, numero)
    if (typeof p === 'string') return p
    const m = await montarExcelGw(p)
    if (typeof m === 'string') return m
    // Desde la revisión (RevisarParaGemma) va a la cola de Gemma sin descargarse (Rober, 6/12/2026: «que no haya que
    // descargarlos: una vez validado, que se ponga solo en la carpeta de Gemma»); «Solo descargar» no lo encola.
    if (opciones.descargar !== false) descargarFichero(m.xls, m.nombre)
    const cola = opciones.encolar === false ? null : await encolarParaGemma(tienda, numero, m)
    return [m.aviso, cola].filter(Boolean).join(' ') || null
  } catch (e) {
    return e instanceof Error ? e.message : 'No se pudo preparar el Excel.'
  }
}

/** Lee el pedido para el Excel; antes, los artículos nuevos sin descripción propuesta la piden a la IA. */
async function leerPedidoGw(tienda: string, numero: number): Promise<PedidoExcelGw | string> {
  const leer = async () => {
    const { data, error } = await supabase.rpc('fn_compras_pedido_excel_gw', { p_tienda: tienda, p_numero: numero })
    if (error) throw new Error(error.message)
    return data as PedidoExcelGw | null
  }
  let p = await leer()
  if (!p) return `No encuentro el pedido ${numero}.`
  if (!p.lineas?.length) return `El pedido ${numero} no tiene líneas.`
  // Integral / Mándatelo (50403): ni la descripción ni el texto web los redacta la IA (Rober, 24 y 26/12/2026: «deben ser
  // idénticos a su web»). La descripción es la del proveedor y el texto web se queda vacío si nadie lo escribe a mano.
  const sinIa = p.proveedor === '50403'
  if (!sinIa && p.lineas.some((l) => l.linea_sin_alta != null && l.sin_propuesta)) {
    await supabase.functions.invoke('expositor-imagen-ia', { body: { modo: 'descripciones_pedido', tienda, numero } })
    p = (await leer()) ?? p
  }
  // Descripción web de los artículos nuevos (Rober, 21/12/2026): la que falte la redacta la IA con lo que dice el proveedor.
  if (!sinIa && p.lineas.some((l) => l.linea_sin_alta != null && l.sin_web)) {
    const { data: rWeb, error: eWeb } = await supabase.functions.invoke('pedido-descripcion-web', { body: { tienda, numero } })
    if (eWeb || (rWeb as { ok?: boolean } | null)?.ok === false) console.warn('Descripción web:', eWeb?.message ?? (rWeb as { error?: string }).error)
    p = (await leer()) ?? p
  }
  // Mismo orden que en la ficha del pedido (doble clic en «Referencia» o «Descripción»; Rober, 16/12/2026). Los
  // expositores se desglosan después, así que cada grupo sigue junto.
  const { data: cab } = await supabase.from('pedido_proveedor').select('orden_lineas').eq('tienda_terminal_codigo', tienda).eq('numero', numero).maybeSingle()
  // Pedido creado desde la factura o importado: el Excel sale en el orden del documento, que es como viene de la función.
  if (cab?.orden_lineas === 'documento') return { ...p, tienda }
  const orden = cab?.orden_lineas === 'referencia' ? 'referencia' : 'descripcion'
  const cmp = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
  const ref = (l: LineaExcelGw) => l.ref || l.articulo || ''
  const lineas = [...p.lineas].sort((a, b) =>
    orden === 'referencia' ? cmp(ref(a), ref(b)) || cmp(a.descripcion ?? '', b.descripcion ?? '') : cmp(a.descripcion ?? '', b.descripcion ?? '') || cmp(ref(a), ref(b)),
  )
  return { ...p, tienda, lineas }
}

/**
 * Las líneas tal como irán en el Excel (expositores ya desglosados y descripciones propuestas pedidas a la IA), para
 * revisarlas antes de mandarlas a Gemma (Rober, 6/12/2026: «antes de enviar el Excel a Gemma habría que revisar las
 * descripciones»). Devuelve el pedido o un texto de error.
 */
export async function lineasParaRevisarGw(tienda: string, numero: number): Promise<PedidoExcelGw | string> {
  try {
    const p = await leerPedidoGw(tienda, numero)
    if (typeof p === 'string') return p
    return { ...p, lineas: await desglosarConDescripciones(p) }
  } catch (e) {
    return e instanceof Error ? e.message : 'No se pudo leer el pedido.'
  }
}

/** Monta y descarga el Excel de importación de GeminisWin con un pedido ya preparado (p. ej. con las decisiones de E-milio). */
// No entra en la cola de Gemma: estos pedidos ya existen en GeminisWin.
export async function descargarExcelDePedido(p: PedidoExcelGw): Promise<string | null> {
  try {
    const m = await montarExcelGw(p)
    if (typeof m === 'string') return m
    descargarFichero(m.xls, m.nombre)
    return m.aviso
  } catch (e) {
    return e instanceof Error ? e.message : 'No se pudo preparar el Excel.'
  }
}

/**
 * Excel de importación tal cual, sin desglosar expositores ni mirar fotos: cabecera, líneas y TOTAL en la hoja «fichero».
 * Lo usa el Gestor de Devoluciones 2.0 para la compra negativa de un abono (cantidades e importes en negativo).
 */
export async function descargarExcelSinDesglose(p: PedidoExcelGw, nombre: string): Promise<void> {
  const X = await cargarLibreria()
  const aoa = filasExcelGw(p)
  const ws = X.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [14, 16, 16, 40, 7, 9, 8, 10, 8, 8, 12, 2, 12].map((wch) => ({ wch }))
  const wb = X.utils.book_new()
  X.utils.book_append_sheet(wb, ws, 'fichero')
  // El código de barras (columna A), siempre en formato Texto.
  const texto: ColumnaTexto[] = [{ hoja: 0, col: 0, desde: aoa.length - 1 - p.lineas.length }]
  descargarFichero(estilarXls(X.CFB, new Uint8Array(X.write(wb, { bookType: 'biff5', type: 'array' })), new Map(), texto), nombre)
}

interface ExcelMontado { xls: Uint8Array; nombre: string; aviso: string | null; lineas: number; total: number; nuevos: number }

const TEXTO_FOTO: Record<string, string> = {
  lista: 'Foto lista',
  revisar: 'Foto para revisar en el Gestor 2.0 > Fotos',
  falta: 'FALTA: buscarla a mano en el Gestor 2.0 > Fotos',
  // La foto tiene que estar en la carpeta de Imágenes ANTES de liquidar; si no, el producto sube a la web sin imagen (Luis, 22/12/2026).
  buscando: 'SIN FOTO TODAVIA: no liquidar hasta que este en la carpeta de Imagenes',
  sin_copiar: 'Foto elegida pero AUN NO COPIADA a la carpeta de Imagenes: no liquidar todavia',
  sin_foto: 'Sin foto (descartada)',
}

/** Cómo van las fotos de los artículos nuevos del pedido (los que no tienen código), según el Fotógrafo. */
async function estadoFotos(p: PedidoExcelGw): Promise<{ resumen: string; faltan: number; filas: string[][] } | null> {
  const nuevos = p.lineas.filter((l) => !l.articulo && l.ref)
  if (!nuevos.length) return null
  const { data, error } = await supabase.rpc('fn_fotografo_estado_fotos', { p_proveedor: p.proveedor, p_refs: nuevos.map((l) => l.ref) })
  if (error || !Array.isArray(data)) return null
  const estado = new Map((data as { ref: string; estado: string }[]).map((x) => [x.ref, x.estado]))
  const filas = nuevos.map((l) => { const e = estado.get(l.ref) ?? 'buscando'; return [l.ref, l.descripcion ?? '', TEXTO_FOTO[e] ?? e, e] })
  const listas = filas.filter((f) => f[3] === 'lista' || f[3] === 'sin_foto').length
  const faltan = filas.length - listas
  const resumen = !faltan ? `FOTOS ARTICULOS NUEVOS: las ${filas.length} listas.`
    : `NO LIQUIDAR TODAVIA EN GEMINISWIN: ${faltan} de ${filas.length} articulos nuevos no tienen la foto en la carpeta de Imagenes, y subirian a la web sin imagen.`
  return { resumen, faltan, filas: filas.map((f) => f.slice(0, 3)) }
}

const dec = (v: unknown) => (v == null || v === '' ? '' : n2(Number(v)).toFixed(2).replace('.', ','))

/** Fila de la hoja de precios de venta de un pedido creado desde la factura (pedido_proveedor_precio_venta). */
export interface PrecioVentaPedido {
  orden: number; tipo: string; referencia: string | null; articulo_codigo: string | null; ean: string | null; descripcion: string | null
  familia_codigo: string | null; igic_pct: number | null; coste: number | null; pvp_recomendado: number | null; pvp_actual: number | null
  tarifa_1_5: number | null; tarifa_6: number | null; dto_t6_pct: number | null; margen_pct: number | null; cambia: boolean | null; aviso: string | null
  familia_origen?: 'articulo' | 'ia' | 'mano' | 'regla' | null
  plantilla_codigo?: string | null; plantilla_origen?: 'articulo' | 'similares' | 'familia' | 'mano' | 'regla' | null
}

export async function leerPreciosVenta(tienda: string, numero: number): Promise<PrecioVentaPedido[]> {
  const { data } = await supabase.from('pedido_proveedor_precio_venta').select('*').eq('tienda_terminal_codigo', tienda).eq('numero', numero).order('orden')
  return (data ?? []) as PrecioVentaPedido[]
}

// Solo los pedidos del ERP creados desde la factura tienen hoja de precios; el resto devuelve null y el Excel sale como siempre.
async function preciosDeVenta(p: PedidoExcelGw): Promise<{ filas: string[][]; portes: number; portesIgic: number } | null> {
  if (!p.tienda || p.origen === 'GW') return null
  const filas = await leerPreciosVenta(p.tienda, p.numero)
  if (!filas.length) return null
  const { data: fams } = await supabase.from('familia').select('codigo, descripcion').in('codigo', [...new Set(filas.map((v) => v.familia_codigo).filter(Boolean))] as string[])
  const nombre = new Map((fams ?? []).map((x) => [String(x.codigo), String(x.descripcion ?? '')]))
  const { data: cab } = await supabase.from('pedido_proveedor').select('gastos_proveedor, gastos_proveedor_igic_pct').eq('tienda_terminal_codigo', p.tienda).eq('numero', p.numero).maybeSingle()
  return {
    portes: Number(cab?.gastos_proveedor) || 0,
    portesIgic: Number(cab?.gastos_proveedor_igic_pct) || 0,
    filas: filas.map((v) => [
      v.articulo_codigo ?? (v.tipo === 'nuevo' ? 'NUEVO' : ''), v.referencia ?? '', v.ean ?? '', v.descripcion ?? '', v.familia_codigo ?? 'FALTA', v.familia_codigo ? nombre.get(v.familia_codigo) ?? '' : 'FALTA LA FAMILIA: preguntar a Rober',
      v.plantilla_codigo ?? 'FALTA',
      dec(v.igic_pct), dec(v.coste), dec(v.pvp_recomendado), dec(v.tarifa_1_5), dec(v.tarifa_6), dec(v.dto_t6_pct), dec(v.margen_pct), v.aviso ?? '',
    ]),
  }
}

// Los expositores surtidos se cambian por su contenido; los componentes nuevos sin descripción propuesta la piden a la IA
// (una vez por expositor) y se vuelve a desglosar.
async function desglosarConDescripciones(p: PedidoExcelGw): Promise<LineaExcelGw[]> {
  const desglosar = async () => {
    const { data: des, error: e } = await supabase.rpc('fn_compras_desglosar_lineas', { p_proveedor: p.proveedor, p_lineas: p.lineas })
    if (e) throw new Error(e.message)
    return Array.isArray(des) ? (des as LineaExcelGw[]) : p.lineas
  }
  let lineas = await desglosar()
  // Componentes nuevos de expositor sin descripción propuesta: se piden a la IA (una vez por expositor) y se vuelve a desglosar.
  const expositores = [...new Set(lineas.filter((l) => l.sin_propuesta && l.expositor_id).map((l) => Number(l.expositor_id)))]
  if (expositores.length) {
    await Promise.all(expositores.map((id) => supabase.functions.invoke('expositor-imagen-ia', { body: { modo: 'descripciones', expositor: id } })))
    lineas = await desglosar()
  }
  return conLineaDeExpositor(p.lineas, lineas)
}

// Expositor desglosado (Rober, 9/12/2026): la línea del expositor se queda, a precio 0, y debajo van sus artículos con
// cantidades y precios; todo el grupo en azul claro y entre rayas, para que se sepa de dónde vienen.
function conLineaDeExpositor(originales: LineaExcelGw[], lineas: LineaExcelGw[]): LineaExcelGw[] {
  const out: LineaExcelGw[] = []
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i]
    if (l.desglose && lineas[i - 1]?.desglose !== l.desglose) {
      const o =
        originales.find((x) => l.expositor_linea != null && x.linea === l.expositor_linea) ??
        originales.find((x) => x.ref === l.desglose || x.articulo === l.desglose)
      out.push({
        ...(o ?? { ean: '', marca: '', ref: l.desglose, descripcion: `EXPOSITOR ${l.desglose}`, cajas: null, uds_caja: null, unidades: 1, igic: l.igic, familia: '' }),
        precio: 0, descuento: 0, importe: 0, desglose: l.desglose, nuevo: false, cabecera_expositor: true,
      } as LineaExcelGw)
    }
    out.push(l)
  }
  return out
}

// Los expositores surtidos guardados (pestaña Expositores) se cambian por su contenido, artículo por artículo, con el precio
// repartido en proporción a la tarifa (fn_compras_desglosar_lineas). Si algún componente no está dado de alta, el Excel sale
// igual y se devuelve un aviso con las referencias: GeminisWin los da de alta al importar, con la descripción propuesta.
async function montarExcelGw(p: PedidoExcelGw): Promise<ExcelMontado | string> {
  const lineas = await desglosarConDescripciones(p)
  p = { ...p, lineas }
  const X = await cargarLibreria()
  const aoa = filasExcelGw(p)
  // Informes (fotos de los artículos nuevos y expositores desglosados): solo en la hoja aparte «INFORME». La hoja que importa
  // GeminisWin («fichero») solo lleva cabecera, líneas y TOTAL, sin texto de más (Rober, 6/12/2026: «cualquier informe…
  // en la hoja adicional», para no arriesgar la importación). Los estilos de biffEstilos solo tocan la primera hoja.
  const fotos = await estadoFotos(p)
  // Expositores desglosados (4/12/2026, Rober): sus artículos van entre dos rayas y los que no están dados de alta, en
  // amarillo; el resumen de cada expositor (cuántos artículos y cuánto suman) va en la hoja «INFORME».
  const resumenExpo: string[][] = []
  const estilos = new Map<number, number>()
  const primera = aoa.length - 1 - p.lineas.length // fila de la primera línea (la última fila es el TOTAL)
  for (let i = 0; i < p.lineas.length; i++) {
    const l = p.lineas[i]
    let e = l.nuevo ? NUEVO : 0
    if (l.desglose) {
      e |= EXPO
      if (p.lineas[i - 1]?.desglose !== l.desglose) {
        e |= RAYA_ARRIBA
        let n = 0, suma = 0
        for (let j = i; j < p.lineas.length && p.lineas[j].desglose === l.desglose; j++) if (!p.lineas[j].cabecera_expositor) (n++, (suma += Number(p.lineas[j].importe) || 0))
        resumenExpo.push([String(l.desglose), String(n), n2(suma).toFixed(2).replace('.', ',')])
      }
      if (p.lineas[i + 1]?.desglose !== l.desglose) e |= RAYA_ABAJO
    }
    if (e) estilos.set(primera + i, e)
  }
  const ws = X.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [14, 16, 16, 40, 7, 9, 8, 10, 8, 8, 12, 2, 12].map((wch) => ({ wch }))
  const wb = X.utils.book_new()
  X.utils.book_append_sheet(wb, ws, 'fichero')
  // El código de barras, siempre en formato Texto (Rober, 21/12/2026): en «General», al pegarlo Excel lo estropea.
  const texto: ColumnaTexto[] = [{ hoja: 0, col: 0, desde: primera }]
  const venta = await preciosDeVenta(p)
  const nuevosWeb = p.lineas.filter((l) => l.linea_sin_alta != null)
  {
    const inf: string[][] = []
    const ahora = new Date()
    inf.push([`EXCEL GENERADO: ${ahora.toLocaleDateString('es-ES', { timeZone: 'Atlantic/Canary' })} a las ${ahora.toLocaleTimeString('es-ES', { timeZone: 'Atlantic/Canary', hour: '2-digit', minute: '2-digit' })} (hora de Canarias)`], [])
    inf.push([p.llegada
      ? `FECHA PREVISTA DE LLEGADA: ${p.llegada}${p.llegada_fijada ? ' (puesta en el pedido)' : ` (fecha del pedido + ${p.plazo_dias ?? '?'} dias del proveedor)`}`
      : 'FECHA PREVISTA DE LLEGADA: sin dato (el proveedor no tiene plazo puesto en el ERP)'], [])
    if (p.factura) inf.push([`FACTURA DEL PROVEEDOR: ${p.factura}${p.factura_fecha ? ` del ${p.factura_fecha}` : ''} (ponerla al liquidar la compra en GeminisWin)`], [])
    else inf.push(['FACTURA DEL PROVEEDOR: todavia no ha llegado. Cuando llegue, comprobar con ella cantidades, precios e IGIC antes de liquidar.'], [])
    if (venta?.filas.length) inf.push(['ARTICULOS DE ESTE PEDIDO: familia, plantilla de beneficios y precios de venta de cada uno, en la hoja PRECIOS VENTA'], [])
    if (p.factura || venta?.filas.length) inf.push(['OJO AL IMPORTAR: GeminisWin puede arrastrar el ultimo descuento de compra del articulo. El descuento y el total deben quedar como en la hoja fichero.'], [])
    // IGIC por tipo (Rober, 21/12/2026): unas líneas llevan el 3 % y otras el 7 %; tiene que cuadrar con la factura y con GeminisWin.
    {
      const porTipo = new Map<number, number>()
      for (const l of p.lineas) porTipo.set(Number(l.igic) || 0, (porTipo.get(Number(l.igic) || 0) ?? 0) + (Number(l.importe) || 0))
      if (venta?.portes) porTipo.set(venta.portesIgic, (porTipo.get(venta.portesIgic) ?? 0) + venta.portes)
      const tipos = [...porTipo.entries()].sort((a, b) => a[0] - b[0])
      const baseT = tipos.reduce((t, [, b]) => t + b, 0), cuotaT = tipos.reduce((t, [pct, b]) => t + n2((b * pct) / 100), 0)
      inf.push(['IGIC DEL PEDIDO: debe cuadrar con la factura y con la compra en GeminisWin'], ['Tipo', 'Base EUR', 'Cuota EUR'],
        ...tipos.map(([pct, b]) => [`${dec(pct)} %`, dec(b), dec((b * pct) / 100)]),
        ['TOTAL', dec(baseT), dec(cuotaT)], [`TOTAL CON IGIC: ${dec(baseT + cuotaT)} EUR`], [])
    }
    // Sobrepedidos de proveedores sin hoja PRECIOS VENTA: su familia y su plantilla, las de la ficha del artículo.
    const sobre = venta?.filas.length ? [] : p.lineas.filter((l) => l.linea_sin_alta == null && (/^RE-/i.test(l.ref ?? '') || /^00003/.test(String(l.articulo ?? ''))))
    if (sobre.length) {
      // Cada sobrepedido lleva la familia del producto, no «Códigos de Servicios» (Rober, 20/12/2026). Si la ficha está en una
      // familia de servicios, se propone la de los artículos más parecidos; si no hay parecidos claros, FALTA: no se inventa.
      const servicios = (f: string) => !f || /^05/.test(f) || /^836/.test(f) || f === '9999'
      const sinFina = sobre.filter((l) => servicios(String(l.familia ?? '')))
      const sug = new Map<string, string>()
      if (sinFina.length) {
        const { data: sg } = await supabase.rpc('fn_compras_familia_sugerida', { p_descripciones: sinFina.map((l) => l.descripcion ?? '') })
        for (const x of (sg ?? []) as { descripcion: string; familia: string | null; nombre: string | null }[]) if (x.familia) sug.set(x.descripcion, `${x.familia} ${x.nombre ?? ''} (SUGERIDA: comprobar)`)
      }
      inf.push(['SOBREPEDIDOS: familia del producto y plantilla de beneficios de cada uno (no dejar la de Codigos de Servicios)'], ['Referencia', 'Descripcion', '', 'Familia', 'Plantilla beneficios'],
        ...sobre.map((l) => [l.ref ?? '', l.descripcion ?? '', '', servicios(String(l.familia ?? '')) ? sug.get(l.descripcion ?? '') ?? 'FALTA: poner la familia del producto' : l.familia ?? '', l.plantilla || 'FALTA en la ficha']), [])
    }
    if (venta?.portes) inf.push([`PORTES DE LA FACTURA: ${dec(venta.portes)} EUR (van como gasto del pedido, no como linea)`], [])
    // Una fila por artículo nuevo, con el texto entero en una celda, para copiarlo y pegarlo tal cual en GeminisWin.
    if (nuevosWeb.length) inf.push(['DESCRIPCION WEB DE LOS ARTICULOS NUEVOS: copiar la tercera columna y pegarla en GeminisWin, pestana Web, "Observaciones para la Web"'], [],
      ['Referencia', 'Descripcion', 'Descripcion web (copiar y pegar)', 'Familia', 'Plantilla beneficios'], ...nuevosWeb.map((l) => [l.ref ?? '', l.descripcion ?? '', l.web ? marcarTildes(l.web) : 'FALTA: escribirla en la ficha del pedido del ERP', l.familia ?? '', l.plantilla || 'FALTA'] as string[]), [])
    // Artículos nuevos que van como código 3 (Rober, 24/12/2026): se dan de alta como sobrepedido de cliente, no como artículo normal.
    const cod3 = nuevosWeb.filter((l) => l.marca === 'SOBREPEDIDO')
    if (cod3.length) inf.push(['CODIGO 3 (SOBREPEDIDOS DE CLIENTE): estas lineas se dan de alta dentro del codigo 3, no como articulo normal, y no suben a la web'], [],
      ['Referencia', 'Descripcion'], ...cod3.map((l) => [l.ref ?? '', l.descripcion ?? ''] as string[]), [])
    if (fotos) inf.push([fotos.resumen], [], ['Referencia', 'Descripcion', 'Foto'], ...fotos.filas)
    if (resumenExpo.length) {
      if (inf.length) inf.push([])
      inf.push(['EXPOSITORES DESGLOSADOS (en la hoja fichero, entre rayas)'], [], ['Expositor', 'Articulos', 'Importe EUR'], ...resumenExpo)
    }
    const hoja = X.utils.aoa_to_sheet(inf.map((f) => f.map(quitarAcentos)))
    hoja['!cols'] = [18, 44, nuevosWeb.length ? 110 : 44, 12, 20].map((wch) => ({ wch }))
    X.utils.book_append_sheet(wb, hoja, 'INFORME')
  }
  // Hoja «ARTICULOS NUEVOS» (Rober, 18/12/2026): la misma plantilla, solo con las líneas en amarillo (las que no están
  // dadas de alta), para crear esos artículos con un Excel que no lleve nada más. Va la última: GeminisWin importa «fichero».
  const soloNuevos = p.lineas.filter((l) => l.nuevo)
  if (soloNuevos.length) {
    const hojaNuevos = X.utils.aoa_to_sheet(filasExcelGw({ ...p, lineas: soloNuevos }))
    hojaNuevos['!cols'] = ws['!cols']
    X.utils.book_append_sheet(wb, hojaNuevos, 'ARTICULOS NUEVOS')
    texto.push({ hoja: (wb as { SheetNames: string[] }).SheetNames.length - 1, col: 0, desde: primera })
  }
  // Precios de venta que hay que poner en la ficha de cada artículo (pedidos creados desde la factura, p. ej. Integral
  // Informática): PVP = el recomendado del proveedor; tarifas 1 a 5 = ese PVP sin IGIC; tarifa 6 con su descuento.
  if (venta?.filas.length) {
    const hojaVenta = X.utils.aoa_to_sheet(
      [['PRECIOS DE VENTA: ponerlos en la ficha de cada articulo en GeminisWin'], [],
       ['Codigo', 'Referencia', 'Codigo barras', 'Descripcion', 'Familia', 'Nombre familia', 'Plantilla beneficios', 'IGIC %', 'Coste', 'PVP (con IGIC)', 'Tarifas 1 a 5', 'Tarifa 6', 'Dto T6 %', 'Margen %', 'Aviso'],
       ...venta.filas].map((f) => f.map(quitarAcentos)),
    )
    hojaVenta['!cols'] = [14, 18, 16, 40, 9, 30, 18, 7, 9, 13, 12, 10, 9, 9, 40].map((wch) => ({ wch }))
    X.utils.book_append_sheet(wb, hojaVenta, 'PRECIOS VENTA')
    texto.push({ hoja: (wb as { SheetNames: string[] }).SheetNames.length - 1, col: 2, desde: 3 })
  }
  const xls = estilarXls(X.CFB, new Uint8Array(X.write(wb, { bookType: 'biff5', type: 'array' })), estilos, texto, (wb as { SheetNames: string[] }).SheetNames.indexOf('INFORME'))
  const nuevos = [...new Set(p.lineas.filter((l) => l.nuevo).map((l) => (l.desglose ? `${l.ref} (exp. ${l.desglose})` : l.ref)))]
  return {
    xls,
    nombre: nombreExcelGw(p),
    aviso: [nuevos.length ? `Aviso: ${nuevos.length} artículo(s) no están dados de alta (en amarillo): ${nuevos.join(', ')}. GeminisWin los dará de alta al importar, con la descripción propuesta.` : '',
            fotos && fotos.faltan ? fotos.resumen : ''].filter(Boolean).join(' ') || null,
    lineas: p.lineas.length,
    total: n2(p.lineas.reduce((s, l) => s + (Number(l.importe) || 0), 0)),
    nuevos: nuevos.length,
  }
}

function descargarFichero(xls: Uint8Array, nombre: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([xls as BlobPart], { type: 'application/vnd.ms-excel' }))
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Guarda el Excel y lo deja en la cola de Gemma. Devuelve una frase para el usuario. */
async function encolarParaGemma(tienda: string, numero: number, m: ExcelMontado): Promise<string> {
  const ruta = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.xls`
  const { error: eSube } = await supabase.storage.from('pedidos_gw').upload(ruta, new Blob([m.xls as BlobPart], { type: 'application/vnd.ms-excel' }), { contentType: 'application/vnd.ms-excel' })
  if (eSube) return `No se ha podido dejar en la cola de Gemma: ${eSube.message}`
  const { data, error } = await supabase.rpc('fn_compras_gw_encolar', { p_tienda: tienda, p_numero: numero, p_archivo: ruta, p_nombre: m.nombre, p_lineas: m.lineas, p_total: m.total, p_nuevos: m.nuevos })
  if (error) return `No se ha podido dejar en la cola de Gemma: ${error.message}`
  const r = data as { estado?: string; cambios?: number; compra?: string }
  if (r?.estado === 'repetido' && r.cambios)
    return `Este pedido ya está subido a GeminisWin: Gemma recibe el encargo de cambiar la compra ${r.compra ?? ''} (${r.cambios} ${r.cambios === 1 ? 'cambio' : 'cambios'}).`
  return r?.estado === 'repetido'
    ? 'Este pedido ya está subido a GeminisWin y la compra coincide: no hay nada que cambiar.'
    : 'Queda en la cola de Gemma para subirlo a GeminisWin.'
}

/**
 * Lee la primera hoja de un Excel con la misma librería (sirve también para el .xls antiguo, que la lectura propia
 * del ERP no entiende). Las celdas salen como texto; los números con punto decimal.
 */
export async function leerExcelConLibreria(f: File): Promise<string[][]> {
  const X = await cargarLibreria()
  const wb = X.read(await f.arrayBuffer(), { type: 'array' })
  const hoja = wb.Sheets[wb.SheetNames[0]]
  if (!hoja) return []
  return X.utils
    .sheet_to_json(hoja, { header: 1, raw: true, defval: '' })
    .map((fila) => fila.map((c) => (c == null ? '' : String(c))))
    .filter((fila) => fila.some((c) => c.trim() !== ''))
}

/** El texto que devuelve descargarExcelGw es un error de verdad (no un aviso ni la confirmación de la cola de Gemma). */
export const esErrorExcel = (t: string) => !/^(Aviso|Queda en la cola|Este pedido ya está subido)/.test(t)

/** Hoja de Excel sencilla (.xlsx) a partir de filas: para listados que se mandan a un cliente (Acuerdos de precios). */
export async function descargarHojaExcel(nombre: string, hoja: string, aoa: Celda[][], anchos?: number[], excel95 = false): Promise<void> {
  const X = await cargarLibreria()
  if (excel95) {
    // Excel 5.0/95 (.XLS), el que acepta la importación de precios de GeminisWin.
    const ws = X.utils.aoa_to_sheet(aoa)
    const wb = X.utils.book_new()
    X.utils.book_append_sheet(wb, ws, hoja.slice(0, 31))
    return descargarFichero(new Uint8Array(X.write(wb, { bookType: 'biff5', type: 'array' })), nombre)
  }
  const ws = X.utils.aoa_to_sheet(aoa)
  if (anchos) ws['!cols'] = anchos.map((wch) => ({ wch }))
  const wb = X.utils.book_new()
  X.utils.book_append_sheet(wb, ws, hoja.slice(0, 31))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(X.write(wb, { bookType: 'xlsx', type: 'array' })) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** Libro .xlsx con varias hojas (p. ej. la propuesta de renovación y los artículos que el cliente debe quitar). */
export async function descargarLibroExcel(nombre: string, hojas: { nombre: string; aoa: Celda[][]; anchos?: number[] }[]): Promise<void> {
  const X = await cargarLibreria()
  const wb = X.utils.book_new()
  for (const h of hojas) {
    const ws = X.utils.aoa_to_sheet(h.aoa)
    if (h.anchos) ws['!cols'] = h.anchos.map((wch) => ({ wch }))
    X.utils.book_append_sheet(wb, ws, h.nombre.slice(0, 31))
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(X.write(wb, { bookType: 'xlsx', type: 'array' })) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  )
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
