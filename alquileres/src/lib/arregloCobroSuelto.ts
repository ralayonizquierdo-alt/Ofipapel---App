import type { Payment, Reservation } from '../types'

/**
 * Cobros apartados «sin reserva» que Luis quiere que unamos nosotros (Luis,
 * 08/12/2026: «lo haces tú por si me equivoco»).
 *
 * El primero: la limpieza atrasada que vino dentro de un pago de la agencia
 * del 402 («AL402 17/10-17/11 + Limpieza») y que, según Luis, es del 104. Se
 * separó el 02/12 con «Un cobro, o una parte, no es de esta reserva» y se dejó
 * sin reserva.
 *
 * No se sabe de qué estancia del 104 es, así que no se adivina: se propone la
 * ÚNICA estancia del piso a la que le falte justo ese importe. Si no hay
 * ninguna o hay varias, se enseñan las del piso con lo que les falta y no se
 * toca nada. Sin importes escritos: el repositorio es público.
 */
export interface CobroSuelto {
  /** Piso del pago en el que vino. */
  aptPago: string
  fecha: string
  /** Cómo empieza su nº de asiento. */
  asiento: string
  /** Piso al que pertenece, según Luis. */
  aptDestino: string
}

export const COBROS_SUELTOS: CobroSuelto[] = [
  { aptPago: '402', fecha: '2026-10-16', asiento: 'AL402 17/10-17/11', aptDestino: '104' },
]

export interface Candidata { r: Reservation; falta: number }

export interface PlanSuelto {
  caso: CobroSuelto
  cobro?: Payment
  /** La estancia a la que falta justo el importe del cobro, si es una sola. */
  destino?: Candidata
  /** Las estancias del piso cerca de la fecha, con lo que les falta, para decidir. */
  cercanas: Candidata[]
  /** Cuántas tienen pendiente justo ese importe. */
  exactas: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
const dias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

export function planSuelto(caso: CobroSuelto, reservations: Reservation[], payments: Payment[]): PlanSuelto {
  const cobro = payments.find(p => p.received && !p.reservationId && p.sinRevisar
    && p.apartmentId === caso.aptPago && p.paymentDate === caso.fecha
    && (p.entryNumber ?? '').trim().toUpperCase().startsWith(caso.asiento.toUpperCase()))
  if (!cobro) return { caso, cercanas: [], exactas: 0 }

  const conFalta = reservations
    .filter(r => r.apartmentId === caso.aptDestino && r.status !== 'cancelada')
    .map(r => ({
      r,
      falta: r2(r.total - payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0)),
    }))
  const exactas = conFalta.filter(c => Math.abs(c.falta - cobro.amount) < 0.01)
  const desde = dias(caso.fecha, -120)
  const hasta = dias(caso.fecha, 30)
  const cercanas = conFalta
    .filter(c => c.r.checkIn >= desde && c.r.checkIn <= hasta)
    .sort((a, b) => b.r.checkIn.localeCompare(a.r.checkIn))
  return { caso, cobro, destino: exactas.length === 1 ? exactas[0] : undefined, cercanas, exactas: exactas.length }
}
