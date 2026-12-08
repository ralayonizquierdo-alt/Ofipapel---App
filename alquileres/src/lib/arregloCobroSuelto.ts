import type { Payment, Reservation } from '../types'

/**
 * Cobros apartados «sin reserva» que Luis quiere que unamos nosotros (Luis,
 * 08/12/2026: «lo haces tú por si me equivoco»).
 *
 * El primero: el «+ Limpieza» del pago de la agencia del 402 del 16/10/2026
 * («AL402 17/10-17/11 + Limpieza»). Se separó el 02/12 pensando que era de
 * otro piso y se dejó sin reserva. Mirado con Luis el 08/12: es la limpieza de
 * la PROPIA estancia larga del 402 (17/08 al 21/12/2026), que va en el mes de
 * entrada y que el pago de agosto no incluyó; el de octubre trae la mensualidad
 * justa más esa limpieza. Vuelve a su reserva.
 *
 * Se localiza la estancia del piso destino que estaba en curso el día del pago
 * (como en el asiento: la mensualidad que empieza al día siguiente). Si no hay
 * exactamente una, se enseñan las del piso y no se toca nada. Sin importes
 * escritos: el repositorio es público.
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
  { aptPago: '402', fecha: '2026-10-16', asiento: 'AL402 17/10-17/11', aptDestino: '402' },
]

export interface Candidata { r: Reservation; falta: number }

export interface PlanSuelto {
  caso: CobroSuelto
  cobro?: Payment
  /** La estancia del piso en curso el día del pago, si es una sola. */
  destino?: Candidata
  /** Las estancias del piso cerca de la fecha, con lo que les falta, para decidir. */
  cercanas: Candidata[]
  /** Cuántas estaban en curso ese día. */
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
  const exactas = conFalta.filter(c => c.r.checkIn <= caso.fecha && c.r.checkOut > caso.fecha)
  const desde = dias(caso.fecha, -120)
  const hasta = dias(caso.fecha, 30)
  const cercanas = conFalta
    .filter(c => c.r.checkIn >= desde && c.r.checkIn <= hasta)
    .sort((a, b) => b.r.checkIn.localeCompare(a.r.checkIn))
  return { caso, cobro, destino: exactas.length === 1 ? exactas[0] : undefined, cercanas, exactas: exactas.length }
}
