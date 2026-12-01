import type { Payment } from '../types'

/**
 * Desde cuándo avisa: los cobros anotados en la app (desde octubre de 2026).
 * Los antiguos que vinieron del Excel sin fecha o que parecen repetidos se
 * revisan aparte con Luis; meterlos aquí llenaría el Dashboard de golpe.
 */
export const AVISA_DESDE = '2026-10-01'

/** Fecha con la que se ordena y se decide si avisa: la del cobro, su mes o cuándo se anotó. */
export const fechaDelCobro = (p: Payment) => p.paymentDate ?? (p.mes ? `${p.mes}-01` : p.createdAt.slice(0, 10))

/**
 * Cobros ya cobrados que no tienen nº de asiento.
 *
 * Premisa de Luis (01/12/2026): ningún cobro sin asiento. El asiento es el
 * concepto del recibo del banco («AL106 30/11-31/12», o «AIRBNB»); en los
 * antiguos, la fecha del ingreso + el apartamento («011226106»). La Entrada
 * rápida lo toma solo del recibo; si el recibo no lo trae, o el cobro se anotó
 * a mano sin él, sale aquí hasta que se escribe.
 */
export function cobrosSinAsiento(payments: Payment[]): Payment[] {
  return payments
    .filter(p => p.received && !(p.entryNumber ?? '').trim() && fechaDelCobro(p) >= AVISA_DESDE)
    .sort((a, b) => fechaDelCobro(a).localeCompare(fechaDelCobro(b)))
}
