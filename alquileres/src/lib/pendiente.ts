import type { Payment } from '../types'

/**
 * Al cambiar el importe de una reserva, su apunte «pendiente» pasa a ser lo que
 * queda por cobrar. Lo usan el formulario de la reserva y la ficha del cuadre.
 */
export function ajustaPendiente(
  reservationId: string, total: number, payments: Payment[],
  addPayment: (p: { reservationId: string; amount: number; received: boolean }) => void,
  updatePayment: (id: string, cambios: Partial<Payment>) => void,
) {
  const suyos = payments.filter(p => p.reservationId === reservationId)
  const cobrado = suyos.filter(p => p.received).reduce((s, p) => s + p.amount, 0)
  const queda = Math.round((total - cobrado) * 100) / 100
  const sinCobrar = suyos.filter(p => !p.received)
  if (sinCobrar.length === 0) {
    if (queda > 0) addPayment({ reservationId, amount: queda, received: false })
  } else {
    updatePayment(sinCobrar[0].id, { amount: Math.max(0, queda) })
    sinCobrar.slice(1).forEach(p => updatePayment(p.id, { amount: 0 }))
  }
}
