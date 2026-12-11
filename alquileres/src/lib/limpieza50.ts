import type { Payment, Reservation } from '../types'
import { LIMPIEZA_50_DESDE, LIMPIEZA_NUEVA, vaSinLimpieza } from './limpieza'
import { porApartamento } from './apartamentos'

/**
 * La limpieza a 50 € de la agencia (Real Estate).
 *
 * Nazaret, por WhatsApp (contestado a Luis el 11/12/2026): «con el tema de la
 * limpieza lo cambié a 50 € en todos tus apartamentos desde la conversación
 * telefónica, que fue el 18 de noviembre», y «te he estado pagando hasta ahora
 * 40 € de limpieza por cada reserva». Luis (11/12/2026): cuenta la FECHA DE LA
 * RESERVA, y las que no cumplan, en avisos.
 *
 * La app no guarda el día en que la agencia hizo la reserva: se usa `createdAt`,
 * el día en que entró en la app (el del WhatsApp de la agencia).
 */
export { LIMPIEZA_50_DESDE, LIMPIEZA_NUEVA }

/**
 * Lo que va en las NOTAS del cuadre (lo que se reclama): el acuerdo con las
 * palabras de Nazaret (Luis, 11/12/2026: «a las reclamaciones les incluyes en
 * las notas el texto del acuerdo que te envié por WhatsApp»).
 */
export const NOTA_ACUERDO_LIMPIEZA = 'Limpieza a 50 € según tu WhatsApp: «Con el tema de la limpieza lo cambié a 50 € '
  + 'en todos tus apartamentos desde la vez que tuvimos la conversación telefónica, que fue el 18 de noviembre. '
  + 'Y sí, te he estado pagando hasta ahora 40 € de limpieza por cada reserva.» Faltan 10 € de limpieza en esta reserva.'

/** Las notas con el acuerdo añadido al final (sin repetirlo si ya está). */
export function notaConAcuerdo(nota: string | undefined): string {
  const antes = (nota ?? '').trim()
  if (antes.includes('lo cambié a 50 €')) return antes
  return antes ? `${antes}\n${NOTA_ACUERDO_LIMPIEZA}` : NOTA_ACUERDO_LIMPIEZA
}

export interface ConLimpiezaVieja {
  r: Reservation
  /** La limpieza que lleva ahora (40 €). */
  limpieza: number
  actual: number
  correcto: number
  cobrado: number
}

/**
 * Reservas de la agencia metidas desde el 18/11/2026 con la limpieza por debajo
 * de 50 €. Fuera: las anuladas, el Arenal y el Piso 3 (sin limpieza) y las de
 * limpieza 0 (prolongaciones: no llevan limpieza).
 */
export function reservasConLimpiezaVieja(reservations: Reservation[], payments: Payment[]): ConLimpiezaVieja[] {
  const lista: ConLimpiezaVieja[] = []
  for (const r of reservations) {
    if (r.status === 'cancelada' || r.channel !== 'inmobiliaria') continue
    if (vaSinLimpieza(r.apartmentId)) continue
    if ((r.createdAt ?? '').slice(0, 10) < LIMPIEZA_50_DESDE) continue
    const limpieza = Number(r.cleaningFee) || 0
    if (limpieza <= 0 || limpieza >= LIMPIEZA_NUEVA) continue
    const actual = Number(r.total) || 0
    const correcto = Math.round((actual + LIMPIEZA_NUEVA - limpieza) * 100) / 100
    const cobrado = payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0)
    lista.push({ r, limpieza, actual, correcto, cobrado })
  }
  return lista.sort((a, b) => porApartamento(a.r, b.r))
}
