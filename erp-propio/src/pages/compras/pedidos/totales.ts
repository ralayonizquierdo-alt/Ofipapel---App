import { supabase } from '../../../lib/supabase'
import { calcularCompra, r3, type LineaCompra } from './compras'

// Totales del pedido a proveedor, reutilizables fuera de la ficha (p. ej. el Gestor de pedidos a
// proveedores, que crea pedidos y luego los recalcula con recalcularTotalesPedido).

export { calcularCompra }

type CabeceraTotales = Parameters<typeof calcularCompra>[1]

/** Artículo nuevo del pedido (aún sin dar de alta): cuenta en los totales como una línea más (Rober, 16/12/2026). */
export interface SinAltaImporte { cantidad: number | string | null; precio: number | string | null; descuento_pct: number | string | null; igic_pct: number | string | null; canon?: number | string | null }
export const lineasDeSinAlta = (filas: SinAltaImporte[]): LineaCompra[] =>
  filas.map((x) => ({ cantidad: Number(x.cantidad ?? 0), precio_compra: Number(x.precio ?? 0), descuento_pct: Number(x.descuento_pct ?? 0), igic_pct: Number(x.igic_pct ?? 0), canon: Number(x.canon ?? 0) })) as LineaCompra[]

/** Columnas de totales de pedido_proveedor a partir de las líneas y la cabecera. */
export function camposTotales(lineas: LineaCompra[], cab: CabeceraTotales) {
  const t = calcularCompra(lineas, cab)
  return {
    subtotal: t.subtotal,
    total_descuento: t.totalDto,
    base_imponible: t.baseConGastos,
    total_igic: t.totalIgic,
    total_gastos: r3(t.gastos + t.otros),
    total_canon: t.canon,
    total: t.total,
    total_a_pagar_proveedor: t.aPagarProveedor,
  }
}

/** Lee el pedido y sus líneas, recalcula los totales y los guarda. Devuelve los totales escritos. */
export async function recalcularTotalesPedido(tienda: string, numero: number) {
  const [{ data: cab, error: e1 }, { data: ls, error: e2 }, { data: sa, error: e3 }] = await Promise.all([
    supabase
      .from('pedido_proveedor')
      .select('descuento_pie_pct, igic_pie_pct, gastos_proveedor, gastos_proveedor_igic_pct, transporte_coste, transporte_igic_pct, otros_gastos, otros_gastos_igic')
      .eq('tienda_terminal_codigo', tienda)
      .eq('numero', numero)
      .single(),
    supabase
      .from('pedido_proveedor_linea')
      .select('cantidad, precio_compra, descuento_pct, igic_pct, canon')
      .eq('tienda_terminal_codigo', tienda)
      .eq('numero', numero),
    supabase
      .from('pedido_proveedor_linea_sin_alta')
      .select('cantidad, precio, descuento_pct, igic_pct, canon')
      .eq('tienda_terminal_codigo', tienda)
      .eq('numero', numero),
  ])
  if (e3) throw new Error(e3.message)
  if (e1 || !cab) throw new Error(e1?.message ?? 'No existe el pedido.')
  if (e2) throw new Error(e2.message)
  const lineas = (ls ?? []).map((l) => ({
    cantidad: Number(l.cantidad ?? 0),
    precio_compra: Number(l.precio_compra ?? 0),
    descuento_pct: Number(l.descuento_pct ?? 0),
    igic_pct: Number(l.igic_pct ?? 0),
    canon: Number(l.canon ?? 0),
  })) as LineaCompra[]
  lineas.push(...lineasDeSinAlta((sa ?? []) as SinAltaImporte[]))
  const n = (v: unknown) => Number(v ?? 0)
  const campos = camposTotales(lineas, {
    descuento_pie_pct: n(cab.descuento_pie_pct),
    igic_pie_pct: n(cab.igic_pie_pct),
    gastos_proveedor: n(cab.gastos_proveedor),
    gastos_proveedor_igic_pct: n(cab.gastos_proveedor_igic_pct),
    transporte_coste: n(cab.transporte_coste),
    transporte_igic_pct: n(cab.transporte_igic_pct),
    otros_gastos: n(cab.otros_gastos),
    otros_gastos_igic: n(cab.otros_gastos_igic),
  })
  const { error } = await supabase.from('pedido_proveedor').update(campos).eq('tienda_terminal_codigo', tienda).eq('numero', numero)
  if (error) throw new Error(error.message)
  return campos
}

/** Cuadra la base del pedido al céntimo con el total del documento del proveedor (Rober, 22/12/2026: «siempre hay que
 *  cuadrar todos los pedidos al céntimo, de cara a la Agencia Tributaria»). El proveedor calcula cada línea con más
 *  decimales que nuestros 3 y la suma se va unos céntimos; se hace como en GeminisWin: tocando milésimas el precio de UNA
 *  línea, la que menos lo nota. Solo si la diferencia es de redondeo (hasta 0,50 €); si es mayor no toca nada.
 *  Devuelve el texto de lo que ha hecho, o null si no había nada que cuadrar o no se ha podido. */
export async function cuadrarConDocumento(tienda: string, numero: number, totalDocumento: number): Promise<string | null> {
  const { data: cab } = await supabase.from('pedido_proveedor').select('base_imponible').eq('tienda_terminal_codigo', tienda).eq('numero', numero).single()
  const base = Number(cab?.base_imponible ?? NaN)
  if (!Number.isFinite(base) || !Number.isFinite(totalDocumento)) return null
  const dif = Math.round((totalDocumento - base) * 100) / 100
  if (dif === 0 || Math.abs(dif) > 0.5) return null
  const [{ data: ls }, { data: sa }] = await Promise.all([
    supabase.from('pedido_proveedor_linea').select('linea, descripcion, cantidad, precio_compra, descuento_pct').eq('tienda_terminal_codigo', tienda).eq('numero', numero),
    supabase.from('pedido_proveedor_linea_sin_alta').select('cantidad, precio, descuento_pct').eq('tienda_terminal_codigo', tienda).eq('numero', numero),
  ])
  const lineas = (ls ?? []).map((l) => ({ linea: Number(l.linea), descripcion: String(l.descripcion ?? ''), q: Number(l.cantidad ?? 0), p: Number(l.precio_compra ?? 0), f: Number(l.cantidad ?? 0) * (1 - Number(l.descuento_pct ?? 0) / 100) }))
  // Suma exacta (sin redondear) de lo que hay: la base guardada es esta suma redondeada.
  const suma = lineas.reduce((s, l) => s + l.p * l.f, 0) + (sa ?? []).reduce((s, x) => s + Number(x.cantidad ?? 0) * Number(x.precio ?? 0) * (1 - Number(x.descuento_pct ?? 0) / 100), 0)
  if (Math.round(suma * 100) / 100 !== base) return null // el pedido lleva gastos o descuento de pie: no se toca
  let mejor: { linea: number; descripcion: string; p: number; nuevo: number; peso: number } | null = null
  for (const l of lineas) {
    if (l.f <= 0 || l.p <= 0) continue
    const delta = Math.round(((totalDocumento - suma) / l.f) * 1000) / 1000
    const nuevo = Math.round((l.p + delta) * 1000) / 1000
    if (delta === 0 || nuevo <= 0) continue
    if (Math.round((suma + (nuevo - l.p) * l.f) * 100) / 100 !== totalDocumento) continue
    const peso = Math.abs(delta) / l.p
    if (!mejor || peso < mejor.peso) mejor = { linea: l.linea, descripcion: l.descripcion, p: l.p, nuevo, peso }
  }
  if (!mejor || mejor.peso > 0.05) return null // nunca más de un 5 % del precio de la línea
  const { error } = await supabase.from('pedido_proveedor_linea').update({ precio_compra: mejor.nuevo }).eq('tienda_terminal_codigo', tienda).eq('numero', numero).eq('linea', mejor.linea)
  if (error) throw new Error(error.message)
  await recalcularTotalesPedido(tienda, numero)
  const e3 = (v: number) => v.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
  return `Cuadrado al céntimo con el documento (${dif > 0 ? '+' : ''}${dif.toLocaleString('de-DE', { minimumFractionDigits: 2 })} € de redondeo): «${mejor.descripcion}» pasa de ${e3(mejor.p)} a ${e3(mejor.nuevo)} €.`
}
