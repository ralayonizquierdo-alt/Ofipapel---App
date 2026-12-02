import type { Payment, Reservation } from '../types'

/**
 * Cobros que entraron sin reserva y esperan a que alguien los mire.
 *
 * Los de Airbnb (Arenal 2B) se anotan así: la gestora no manda a tiempo la
 * documentación y no hay forma fiable de saber de qué estancia es cada
 * transferencia, así que no se unen solos a ninguna (Luis, 11/11/2026: «de
 * momento no unas a otra reserva, manda el aviso al dashboard como que no
 * tiene reserva hasta que pueda revisar todo»). Avisan en el Dashboard hasta
 * que se unen a una estancia o se dicen revisados.
 */
export function cobrosSinReserva(payments: Payment[]): Payment[] {
  return payments
    .filter(p => p.received && !p.reservationId && p.sinRevisar)
    .sort((a, b) => (a.paymentDate ?? '').localeCompare(b.paymentDate ?? ''))
}

/**
 * El nº de asiento de un cobro de Airbnb: el huésped y su estancia, «Diana+2
 * 05/11-14/11» (Luis, 01/12/2026). El «+N» son los acompañantes: «Diana (3
 * personas)» es Diana+2; sin el número de personas va solo el nombre.
 */
export function asientoAirbnb(r: Reservation): string {
  const m = (r.guestName ?? '').match(/^(.*?)\s*\((\d+)\s*personas?\)\s*$/i)
  const nombre = (m ? m[1] : r.guestName ?? '').trim()
  // Sin «(N personas)» en el nombre, el «3-P» del Excel de Luis que va en las notas.
  const personas = m ? Number(m[2]) : Number((r.notes ?? '').match(/\b(\d+)-P\b/)?.[1] ?? 0)
  const mas = personas > 1 ? `+${personas - 1}` : ''
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
  return `${nombre}${mas} ${dm(r.checkIn)}-${dm(r.checkOut)}`.trim()
}

const masDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Las estancias del mismo piso entre las que elegir: las que empezaron hasta
 * dos meses antes del pago o empiezan en la semana siguiente, de la más
 * reciente a la más antigua. Fuera del Arenal, las de cualquier apartamento de
 * la agencia: en un pago del 402 puede venir una limpieza atrasada de otro piso
 * (Luis, 02/12/2026).
 */
export function estanciasPosibles(p: Payment, reservations: Reservation[]): Reservation[] {
  if (p.apartmentId !== 'AP2B') return estanciasDeLaAgencia(reservations)
  const pago = p.paymentDate ?? p.createdAt.slice(0, 10)
  const desde = masDias(pago, -60)
  const hasta = masDias(pago, 7)
  return reservations
    .filter(r => r.apartmentId === p.apartmentId && r.status !== 'cancelada'
      && r.checkIn >= desde && r.checkIn <= hasta)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
}

/** Todas las estancias que no son del Arenal: por apartamento y de la más reciente a la más antigua. */
export function estanciasDeLaAgencia(reservations: Reservation[]): Reservation[] {
  return reservations
    .filter(r => r.apartmentId !== 'AP2B' && r.status !== 'cancelada')
    .sort((a, b) => a.apartmentId.localeCompare(b.apartmentId) || b.checkIn.localeCompare(a.checkIn))
}

/**
 * La que probablemente es, solo para proponerla en el desplegable: nunca se
 * une sola. Airbnb paga al día siguiente de la entrada (o cada mes en una
 * estancia larga): la que ya ha empezado, o empezó hace 3 días como mucho; si
 * una tiene justo ese neto, esa.
 */
export function estanciaSugerida(p: Payment, reservations: Reservation[]): Reservation | null {
  // Solo en el Arenal (Airbnb): en los demás se apartó a mano de la estancia en curso.
  if (!p.paymentDate || p.apartmentId !== 'AP2B') return null
  const pago = p.paymentDate
  const limite = masDias(pago, -3)
  const posibles = estanciasPosibles(p, reservations)
    .filter(r => r.checkIn <= pago && (r.checkOut >= pago || r.checkIn >= limite))
  return posibles.find(r => Math.abs(r.total - p.amount) < 0.02) ?? posibles[0] ?? null
}
