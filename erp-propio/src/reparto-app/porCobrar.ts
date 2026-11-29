// Cuadro «Por cobrar» (app de oficina y Control de Repartos del ERP): qué sale y en qué apartado. Compartido para que
// las dos pantallas enseñen exactamente lo mismo.
import type { PorCobrar } from './api'

/**
 * Cómo se paga, por el texto de la forma de pago de GeminisWin: remesa y transferencia (y confirming,
 * pagaré o crédito) las paga el cliente por el banco y no se cobran en la entrega; Bizum es que ya está
 * pagada; lo demás (contado, contra reembolso…) se cobra en mano si queda algo pendiente.
 */
export function tipoPago(forma?: string | null): 'banco' | 'pagada' | 'mano' {
  const f = (forma ?? '').toLowerCase()
  if (f.includes('bizum')) return 'pagada'
  if (/remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto/.test(f)) return 'banco'
  return 'mano'
}

export const GRUPO_ABONOS = 'Abonos y facturas a cero · pendientes de validar en almacén'
export const GRUPO_NULOS = 'Nulos · pendientes de validar en almacén'
export const GRUPO_NO_QUIERE = 'El cliente no la quiere · pendiente de decidir'
export const ORDEN_POR_COBRAR = [
  'Contado · el repartidor no cobró',
  'Contado · entregada, sin liquidar todavía',
  'Transferencia',
  'Remesa',
  'Otras formas por banco',
  GRUPO_NO_QUIERE,
  GRUPO_ABONOS,
  GRUPO_NULOS,
]

/**
 * Solo FACTURAS (Rober, 17/11/2026): los albaranes a crédito (transferencia o remesa a 30, 60 días…) todavía no se han
 * facturado y se cobran a su vencimiento; con ellos la lista sería interminable. Lo de contado que había que cobrar en
 * mano sí sale siempre, tenga o no número de factura. Bizum es que ya está pagada. Los abonos recogidos sin validar en
 * almacén (19/11/2026) salen siempre, en su apartado. Por banco, solo remesa y transferencia INMEDIATA (28/11/2026).
 */
export function listaPorCobrar(cobros: PorCobrar[]): PorCobrar[] {
  const conFactura = (c: PorCobrar) => c.factura != null && String(c.factura).trim() !== ''
  const enMano = (c: PorCobrar) => c.contado !== false && tipoPago(c.forma_pago) === 'mano'
  // Por banco, solo lo INMEDIATO (Rober, 28/11/2026): remesa y transferencia inmediata. Confirming, pagarés, crédito y
  // las remesas o transferencias a 30, 60, 75… días se cobran a su vencimiento: no son incidencias del reparto.
  const bancoInmediato = (c: PorCobrar) => tipoPago(c.forma_pago) === 'banco' && esInmediata(c.forma_pago)
  return cobros.filter((c) => c.abono || c.nulo || c.no_quiere || (conFactura(c) && bancoInmediato(c)) || (tipoPago(c.forma_pago) === 'mano' && (conFactura(c) || enMano(c))))
}

/** «Remesa Bancaria INMEDIATA», «Transferencia INMEDIATA»: las únicas por banco que salen en las incidencias. */
export const esInmediata = (forma?: string | null) => /inmediat/i.test(forma ?? '') && /remesa|transfer/i.test(forma ?? '')

export function grupoPorCobrar(c: PorCobrar): string {
  if (c.no_quiere) return GRUPO_NO_QUIERE
  if (c.nulo) return GRUPO_NULOS
  if (c.abono) return GRUPO_ABONOS
  const f = (c.forma_pago ?? '').toLowerCase()
  if (f.includes('remesa')) return 'Remesa'
  if (f.includes('transfer')) return 'Transferencia'
  if (c.contado === false || tipoPago(c.forma_pago) === 'banco') return 'Otras formas por banco'
  // Con incidencia tampoco se cobró (Rober, 23/11/2026).
  return c.no_cobro || c.incidencia ? 'Contado · el repartidor no cobró' : 'Contado · entregada, sin liquidar todavía'
}

export function gruposPorCobrar(cobros: PorCobrar[]) {
  const lista = listaPorCobrar(cobros)
  return ORDEN_POR_COBRAR.map((g) => ({ g, filas: lista.filter((c) => grupoPorCobrar(c) === g) })).filter((x) => x.filas.length)
}

/** Lo pendiente de cobrar (sin los abonos ni los nulos, que no se cobran). */
export const sumaPorCobrar = (fs: PorCobrar[]) => fs.filter((c) => !c.abono && !c.nulo && !c.no_quiere).reduce((t, c) => t + (c.pendiente ?? 0), 0)
