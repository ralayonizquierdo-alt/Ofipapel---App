/** Almacén donde se recibe por defecto todo pedido a proveedor: 04 OFIPAPEL, S.L. Nunca los de Aliz (Rober, 7/12/2026). */
export const ALMACEN_COMPRAS = '04'

import { supabase } from '../../../lib/supabase'

// Lógica del pedido / albarán de proveedor (Compras → Pedidos a Proveedores de GeminisWin).

export interface CabeceraCompra {
  tienda_terminal_codigo: string
  numero: number | null
  fecha_hora: string | null
  proveedor_codigo: string
  almacen_codigo: string
  estado: string
  es_abono: boolean
  numero_factura_proveedor_externo: string | null
  fecha_solicitud: string | null
  fecha_prevista: string | null
  fecha_factura: string | null
  fecha_pago: string | null
  fecha_vencimiento_1: string | null
  fecha_recepcion: string | null
  transportista_codigo: string | null
  transporte_numero_factura: string | null
  transporte_factura_pagada: boolean
  transporte_forma_pago_codigo: string | null
  transporte_fecha_pago: string | null
  transporte_coste: number
  transporte_igic_pct: number
  forma_pago_codigo: string | null
  descuento_pie_pct: number
  igic_pie_pct: number
  gastos_proveedor: number
  gastos_proveedor_igic_pct: number
  otros_gastos: number
  /** IGIC de los otros gastos adicionales (suma de la ventana «Gastos adicionales - Compras»). */
  otros_gastos_igic: number
  recibido: boolean
  stock_movido: boolean
  pagado: boolean
  proveedor_pagado: boolean
  no_pasar_contabilidad: boolean
  observaciones: string | null
  /** Por qué columna se ordenan las líneas en pantalla y en el Excel de GeminisWin. */
  orden_lineas?: OrdenLineas
}

// 'documento': el orden de la factura o del documento del que se importó el pedido (el número de línea).
export type OrdenLineas = 'descripcion' | 'referencia' | 'documento'

/** Orden de las líneas de un pedido: alfabético por descripción o por referencia del proveedor (números como números). */
export function compararLineas<T>(orden: OrdenLineas | undefined, ref: (l: T) => string, desc: (l: T) => string) {
  // 'documento': no se reordena; las líneas ya vienen por su número, que es el orden del documento.
  if (orden === 'documento') return () => 0
  const cmp = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true })
  return (a: T, b: T) => (orden === 'referencia' ? cmp(ref(a), ref(b)) || cmp(desc(a), desc(b)) : cmp(desc(a), desc(b)) || cmp(ref(a), ref(b)))
}

/** Orden del documento: cada línea en su puesto de la factura; la que no lo tiene (añadida a mano) se queda detrás de la que la precede. */
export function enOrdenDeDocumento<T extends { orden_documento?: number | null }>(lineas: T[]): T[] {
  let previo = 0
  return lineas
    .map((l, i) => ({ l, i, puesto: (previo = l.orden_documento ?? previo) }))
    .sort((a, b) => a.puesto - b.puesto || a.i - b.i)
    .map((x) => x.l)
}

export const CAB_COMPRA_COLS =
  'tienda_terminal_codigo, numero, fecha_hora, proveedor_codigo, almacen_codigo, estado, es_abono, numero_factura_proveedor_externo, fecha_solicitud, fecha_prevista, fecha_factura, fecha_pago, fecha_vencimiento_1, fecha_recepcion, transportista_codigo, transporte_numero_factura, transporte_factura_pagada, transporte_forma_pago_codigo, transporte_fecha_pago, transporte_coste, transporte_igic_pct, forma_pago_codigo, descuento_pie_pct, igic_pie_pct, gastos_proveedor, gastos_proveedor_igic_pct, otros_gastos, otros_gastos_igic, recibido, stock_movido, pagado, proveedor_pagado, no_pasar_contabilidad, observaciones, orden_lineas'

export interface LineaCompra {
  articulo_codigo: string
  codigo_compra: string | null
  descripcion: string | null
  bultos: number
  cajas: number
  cantidad: number
  unidades_por_caja: number
  cajas_por_bulto: number
  coste_anterior: number | null
  precio_compra: number
  descuento_pct: number
  igic_pct: number
  canon: number // por unidad
  bonificacion: number // unidades regaladas
  /** Posición en la factura o el albarán del que salió el pedido (para verlo en ese orden junto a los artículos nuevos). */
  orden_documento?: number | null
}

export const LINEA_COMPRA_COLS =
  'linea, articulo_codigo, codigo_compra, descripcion, bultos, cajas, cantidad, unidades_por_caja, cajas_por_bulto, coste_anterior, precio_compra, descuento_pct, igic_pct, canon, bonificacion, orden_documento'

// Los de GeminisWin, en su orden (ESTADOPED 1…7). En Ofipapel solo se usan Pendiente, Pend. confirmar, Confirmado y
// Liquidado (Rober, 22/11/2026): son los únicos que salen para elegir; el resto solo se ve si un pedido antiguo lo tiene.
// Pendiente: creado o enviado, sin propuesta del proveedor. Pend. confirmar: llegó con faltas y lo que falta queda en
// restos. Confirmado: propuesta recibida y aceptada. Liquidado: llegó la mercancía, con sus gastos (Actualizar).
export const ESTADOS_COMPRA_USO = ['pendiente', 'pendiente_confirmar', 'confirmado', 'liquidado']
export const ESTADOS_COMPRA = [
  { v: 'pendiente', t: 'Pendiente' },
  { v: 'pendiente_confirmar', t: 'Pend. confirmar' },
  { v: 'confirmado', t: 'Confirmado' },
  { v: 'conformado', t: 'Conformado' },
  { v: 'pendiente_entrega', t: 'Pend. entrega' },
  { v: 'recepcionado', t: 'Recepcionado' },
  { v: 'liquidado', t: 'Liquidado' },
]

export function r3(n: number) {
  return Math.round(n * 1000) / 1000
}

export function r2(n: number) {
  return Math.round(n * 100) / 100
}

export function subLinea(l: LineaCompra) {
  return r3(l.cantidad * l.precio_compra * (1 - (l.descuento_pct || 0) / 100))
}

export function netoLinea(l: LineaCompra) {
  return r3(l.precio_compra * (1 - (l.descuento_pct || 0) / 100))
}

/** Importes del pie, en el mismo orden que la ficha de GeminisWin. */
export function calcularCompra(
  lineas: LineaCompra[],
  c: Pick<CabeceraCompra, 'descuento_pie_pct' | 'igic_pie_pct' | 'gastos_proveedor' | 'gastos_proveedor_igic_pct' | 'transporte_coste' | 'transporte_igic_pct' | 'otros_gastos'> & { otros_gastos_igic?: number },
) {
  const dtoPie = Number(c.descuento_pie_pct || 0)
  const igicPie = Number(c.igic_pie_pct || 0)
  let subtotal = 0
  let canon = 0
  let igicLineas = 0
  for (const l of lineas) {
    const sub = subLinea(l)
    subtotal += sub
    const canonLinea = (l.canon || 0) * l.cantidad
    canon += canonLinea
    // El canon digital también lleva IGIC, al tipo de su línea, igual que en GeminisWin (Rober, 28/12/2026:
    // el 01-66 y el 01-52 no cuadraban con GeminisWin justo por el IGIC del canon).
    igicLineas += ((sub * (1 - dtoPie / 100) + canonLinea) * (igicPie > 0 ? igicPie : l.igic_pct || 0)) / 100
  }
  subtotal = r2(subtotal)
  const totalDto = r2((subtotal * dtoPie) / 100)
  const base = r2(subtotal - totalDto)
  const gastos = Number(c.gastos_proveedor || 0)
  const igicGastos = r2((gastos * Number(c.gastos_proveedor_igic_pct || 0)) / 100)
  const baseConGastos = r2(base + gastos)
  const transporte = Number(c.transporte_coste || 0)
  const igicTransporte = r2((transporte * Number(c.transporte_igic_pct || 0)) / 100)
  const totalTransporte = r2(transporte + igicTransporte)
  canon = r2(canon)
  igicLineas = r2(igicLineas)
  const totalIgic = r2(igicLineas + igicGastos + igicTransporte)
  const total = r2(baseConGastos + canon + transporte + totalIgic)
  const aPagarProveedor = r2(total - totalTransporte)
  const otros = Number(c.otros_gastos || 0)
  // Fila «Otros gastos adicionales» del pie: importe, IGIC y total de la ventana de gastos.
  const otrosIgic = Number(c.otros_gastos_igic || 0)
  const otrosTotal = r2(otros + otrosIgic)
  const totalConOtros = r2(total + otrosTotal)
  return { subtotal, totalDto, base, gastos, igicGastos, baseConGastos, transporte, igicTransporte, totalTransporte, canon, igicLineas, totalIgic, total, aPagarProveedor, otros, otrosIgic, otrosTotal, totalConOtros }
}

/** Un bloque «Documento y/o Concepto» de la ventana «Gastos adicionales - Compras». */
export interface GastoCompra {
  concepto_id: number | null
  descripcion: string | null
  pagado: boolean
  forma_pago_codigo: string | null
  numero_factura: string | null
  importe: number
  /** % de IGIC del documento: en GeminisWin el campo «IGIC» es un porcentaje (2.000 al 7 → 2.140). */
  igic_pct: number
  /** IGIC en euros: importe × % (lo calcula el programa). */
  igic: number
  /** Cuentas contables: se guardan como dato, no generan asientos. */
  cuenta_partida: string | null
  cuenta_contrapartida: string | null
}

export interface ConceptoGasto {
  id: number
  codigo: string | null
  descripcion: string
  cuenta_partida: string | null
  cuenta_contrapartida: string | null
}

export const GASTO_COMPRA_COLS = 'bloque, concepto_id, descripcion, pagado, forma_pago_codigo, numero_factura, importe, igic_pct, igic, cuenta_partida, cuenta_contrapartida'

export function gastoVacio(formaPago: string | null = null): GastoCompra {
  return { concepto_id: null, descripcion: null, pagado: false, forma_pago_codigo: formaPago, numero_factura: null, importe: 0, igic_pct: 0, igic: 0, cuenta_partida: null, cuenta_contrapartida: null }
}

/** Bloque sin nada escrito (la forma de pago por defecto no cuenta). */
export function gastoSinDatos(g: GastoCompra) {
  return !g.concepto_id && !g.descripcion && !g.pagado && !g.numero_factura && !g.importe && !g.igic_pct && !g.igic && !g.cuenta_partida && !g.cuenta_contrapartida
}

/** Totales de la ventana de gastos: importe, IGIC y total. */
export function totalesGastos(gastos: GastoCompra[]) {
  const importe = r2(gastos.reduce((a, g) => a + (g.importe || 0), 0))
  const igic = r2(gastos.reduce((a, g) => a + (g.igic || 0), 0))
  return { importe, igic, total: r2(importe + igic) }
}

/**
 * «Actualizado» de GeminisWin: entra el stock en el almacén del pedido y recalcula los costes
 * del artículo (y de ese proveedor) repartiendo en el coste los gastos adicionales y el
 * transporte en proporción al importe de cada línea.
 *   puro = precio de compra · neto = puro − dto. de línea · bruto = neto − dto. de pie ·
 *   líquido = (bruto × cantidad + gastos repartidos) / (cantidad + bonificación)
 *   PM compra = media ponderada con el stock existente.
 * En un abono se elige si actualiza costes: si lo hace, toma los costes del abono y saca del
 * precio medio las unidades devueltas, sin tocar los datos de «última compra».
 * Un abono saca siempre el stock, tenga las cantidades en negativo (lo normal: «¿Desea poner todas
 * las cantidades en Negativo?») o en positivo. En una compra normal, una línea en negativo también sale.
 */
export async function actualizarCompra(
  cab: CabeceraCompra & { numero: number },
  lineas: LineaCompra[],
  empleado: string | null,
  actualizarCostes = !cab.es_abono,
) {
  if (cab.stock_movido) throw new Error('El pedido ya está actualizado.')
  if (!lineas.length) throw new Error('El pedido no tiene líneas.')
  const dtoPie = Number(cab.descuento_pie_pct || 0)
  const repartir = Number(cab.otros_gastos || 0) + Number(cab.transporte_coste || 0)
  const subs = lineas.map(subLinea)
  // El reparto va en proporción al importe de cada línea, sin signo (en un abono van en negativo).
  const totalSubs = subs.reduce((a, b) => a + Math.abs(b), 0)
  // Sentido del movimiento de cada línea: en un abono siempre sale; si no, según el signo.
  const sentidoDe = (unidades: number) => (cab.es_abono || unidades < 0 ? -1 : 1)
  const hoy = new Date().toISOString().slice(0, 10)

  const calc = lineas.map((l, i) => {
    const unidades = l.cantidad + (l.bonificacion || 0)
    const puro = r3(l.precio_compra)
    const neto = netoLinea(l)
    const bruto = r3(neto * (1 - dtoPie / 100))
    const reparto = totalSubs > 0 ? (repartir * Math.abs(subs[i])) / totalSubs : 0
    const liquido = unidades !== 0 ? r3((bruto * Math.abs(l.cantidad) + reparto) / Math.abs(unidades)) : bruto
    // `unidades` va ya en positivo; el signo lo lleva `sentido`.
    return { l, unidades: Math.abs(unidades), sentido: sentidoDe(unidades), puro, neto, bruto, liquido }
  })

  // Stock previo (todos los almacenes) para el precio medio, antes de mover nada.
  const codigos = [...new Set(lineas.map((l) => l.articulo_codigo))]
  const [{ data: stocks }, { data: arts }] = await Promise.all([
    supabase.from('articulo_almacen_stock').select('articulo_codigo, cantidad_actual').in('articulo_codigo', codigos),
    supabase.from('articulo').select('codigo_interno, precio_medio_compra').in('codigo_interno', codigos),
  ])
  const stockPrevio = new Map<string, number>()
  for (const s of stocks ?? []) stockPrevio.set(s.articulo_codigo, (stockPrevio.get(s.articulo_codigo) ?? 0) + Number(s.cantidad_actual ?? 0))
  const pmPrevio = new Map((arts ?? []).map((a) => [a.codigo_interno as string, Number(a.precio_medio_compra ?? 0)]))

  const movimientos = calc
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.unidades > 0)
    .map(({ c, i }) => ({
      tipo_movimiento: c.sentido < 0 ? 'devolucion_proveedor' : 'compra',
      sentido: c.sentido,
      almacen_codigo: cab.almacen_codigo,
      articulo_codigo: c.l.articulo_codigo,
      cantidad: c.unidades,
      costo_unitario: c.liquido,
      documento_origen_tipo: 'pedido_proveedor',
      documento_origen_tienda_codigo: cab.tienda_terminal_codigo,
      documento_origen_numero: cab.numero,
      documento_origen_linea: i + 1,
      tienda_terminal_codigo: cab.tienda_terminal_codigo,
      empleado_codigo: empleado,
    }))
  if (movimientos.length) {
    const { error } = await supabase.from('movimiento_stock').insert(movimientos)
    if (error) throw new Error(error.message)
  }

  if (actualizarCostes) {
    const acumulado = new Map<string, number>()
    for (const c of calc) {
      const previo = (stockPrevio.get(c.l.articulo_codigo) ?? 0) + (acumulado.get(c.l.articulo_codigo) ?? 0)
      const pmAnt = pmPrevio.get(c.l.articulo_codigo) ?? 0
      const quedan = previo + c.sentido * c.unidades
      const pm =
        previo > 0 && pmAnt > 0 && quedan > 0 ? r3((previo * pmAnt + c.sentido * c.unidades * c.liquido) / quedan) : cab.es_abono ? pmAnt : c.liquido
      pmPrevio.set(c.l.articulo_codigo, pm)
      acumulado.set(c.l.articulo_codigo, (acumulado.get(c.l.articulo_codigo) ?? 0) + c.sentido * c.unidades)
      const costes = { coste_puro: c.puro, coste_neto: c.neto, coste_bruto: c.bruto, precio_liquidado: c.liquido, precio_medio_compra: pm }
      if (cab.es_abono) {
        const { error } = await supabase.from('articulo').update(costes).eq('codigo_interno', c.l.articulo_codigo)
        if (error) throw new Error(error.message)
        continue
      }
      const { error: e1 } = await supabase
        .from('articulo')
        .update({
          ...costes,
          ultima_compra_fecha: hoy,
          ultima_compra_tienda: cab.tienda_terminal_codigo,
          ultima_compra_numero: cab.numero,
          ultimo_descuento_compra_pct: c.l.descuento_pct || 0,
          ultima_bonificacion_compra: c.l.bonificacion || 0,
          ultimas_unidades_compradas: c.unidades,
        })
        .eq('codigo_interno', c.l.articulo_codigo)
      if (e1) throw new Error(e1.message)
      const { error: e2 } = await supabase.from('articulo_proveedor').upsert(
        {
          articulo_codigo: c.l.articulo_codigo,
          proveedor_codigo: cab.proveedor_codigo,
          codigo_compra: c.l.codigo_compra,
          coste_puro: c.puro,
          coste_neto: c.neto,
          coste_bruto: c.bruto,
          precio_medio_compra: c.liquido,
          ultimo_descuento_pct: c.l.descuento_pct || 0,
          ultima_bonificacion: c.l.bonificacion || 0,
          ultima_compra_tienda: cab.tienda_terminal_codigo,
          ultima_compra_numero: cab.numero,
          ultima_compra_fecha: hoy,
          ultimas_unidades_compradas: c.unidades,
        },
        { onConflict: 'articulo_codigo,proveedor_codigo' },
      )
      if (e2) throw new Error(e2.message)
    }
  }

  for (let i = 0; i < calc.length; i++) {
    const c = calc[i]
    const { error } = await supabase
      .from('pedido_proveedor_linea')
      .update({
        coste_neto: c.neto,
        precio_liquidado: c.liquido,
        precio_medio_compra: pmPrevio.get(c.l.articulo_codigo) ?? c.liquido,
        total_unidades: c.unidades,
        unidades_recibidas: c.l.cantidad,
        bonificacion_recibida: c.l.bonificacion || 0,
        recibido: true,
      })
      .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
      .eq('numero', cab.numero)
      .eq('linea', i + 1)
    if (error) throw new Error(error.message)
  }

  const { error } = await supabase
    .from('pedido_proveedor')
    // Actualizar = llega la mercancía, entra el stock y se recalculan los costes con sus gastos: en Ofipapel eso es «Liquidado»
    // (Rober, 22/11/2026: no se usa Recepcionado).
    .update({ estado: 'liquidado', recibido: true, stock_movido: true, fecha_recepcion: hoy })
    .eq('tienda_terminal_codigo', cab.tienda_terminal_codigo)
    .eq('numero', cab.numero)
  if (error) throw new Error(error.message)
}
