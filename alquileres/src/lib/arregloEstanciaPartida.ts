import type { Payment, Reservation } from '../types'
import { num } from './formato'

/**
 * Estancias largas que el volcado del calendario metió dos veces: cortada el
 * 31/12 en un apunte (el del calendario de ese año) y entera en otro. El dinero
 * de diciembre quedó colgado del apunte corto y la estancia buena se quedó sin
 * él (Luis, 08/12/2026, apartamento 203).
 *
 * El arreglo, tal y como lo decidió Luis:
 *  1. El cobro del apunte corto pasa a la estancia entera (no se toca su fecha
 *     ni su asiento: lo que entró en el banco no cambia).
 *  2. El apunte corto se ANULA, nunca se borra.
 *  3. Como no recuerda el precio acordado, el precio pactado es lo cobrado:
 *     «calculas lo cobrado y lo divides por las noches, luego lo multiplicas
 *     por 30 días y ese debe de ser el precio pactado». La limpieza de la
 *     tarifa se mantiene dentro de ese total.
 *
 * Aquí no hay ningún importe escrito a propósito: el repositorio es público.
 * Todo se calcula con lo que hay guardado en el momento de aplicarlo. Se
 * localiza por apartamento y fechas, y el cobro por su fecha.
 *
 * Es de usar y tirar, como lib/correccionesLuis.ts: en cuanto está aplicado el
 * aviso desaparece solo.
 */
export interface EstanciaPartida {
  apt: string
  /** La estancia entera, la buena. */
  entrada: string
  salida: string
  /** El apunte que sobra: misma entrada, cortado aquí. */
  salidaCorta: string
  /** Fecha del cobro que hay que pasar a la buena. */
  fechaCobro: string
}

export const ESTANCIAS_PARTIDAS: EstanciaPartida[] = [
  { apt: '203', entrada: '2025-12-03', salida: '2026-03-31', salidaCorta: '2025-12-31', fechaCobro: '2025-12-04' },
]

export interface PlanPartida {
  caso: EstanciaPartida
  larga?: Reservation
  corta?: Reservation
  /** El cobro que sigue colgado del apunte corto (o ya en la buena). */
  cobro?: Payment
  /** Lo que queda por hacer, en cristiano. Vacío si ya está todo. */
  cambios: string[]
  /** Qué falta para poder hacerlo, si falta algo. */
  problema?: string
  /** Los números del precio pactado, ya con el cobro pasado. */
  cobrado: number
  noches: number
  porMes: number
}

const eur = (n: number) => `${num(n, 2)} €`
const dia = (iso: string) => iso.split('-').reverse().join('/')
const r2 = (n: number) => Math.round(n * 100) / 100

export function planPartida(caso: EstanciaPartida, reservations: Reservation[], payments: Payment[]): PlanPartida {
  const larga = reservations.find(r => r.apartmentId === caso.apt && r.checkIn === caso.entrada
    && r.checkOut === caso.salida && r.status !== 'cancelada')
  const corta = reservations.find(r => r.apartmentId === caso.apt && r.checkIn === caso.entrada
    && r.checkOut === caso.salidaCorta)
  const delDia = payments.filter(p => p.received && p.paymentDate === caso.fechaCobro
    && (p.reservationId === corta?.id || p.reservationId === larga?.id))
  const cobro = delDia.length === 1 ? delDia[0] : undefined

  const base = { caso, larga, corta, cobro, cambios: [] as string[], cobrado: 0, noches: larga?.nights ?? 0, porMes: 0 }
  if (!larga) return base

  // Lo cobrado de la buena, contando ya el cobro que se le pasa.
  const cobrado = r2(payments.filter(p => p.received
    && (p.reservationId === larga.id || p.id === cobro?.id)).reduce((s, p) => s + p.amount, 0))
  const noches = larga.nights
  const porMes = noches > 0 ? r2(cobrado / noches * 30) : 0
  const plan = { ...base, cobrado, noches, porMes }

  const cambios: string[] = []
  if (cobro && cobro.reservationId !== larga.id) {
    cambios.push(`El cobro de ${eur(cobro.amount)} del ${dia(caso.fechaCobro)} pasa a la estancia del ${dia(caso.entrada)} al ${dia(caso.salida)}`)
  }
  if (corta && corta.status !== 'cancelada') {
    cambios.push(`Se anula el apunte repetido del ${dia(caso.entrada)} al ${dia(caso.salidaCorta)} (no se borra)`)
  }
  const yaPactado = !!larga.precioPactado && Math.abs(larga.total - cobrado) < 0.01
  if (!yaPactado) {
    cambios.push(`Precio pactado: ${eur(cobrado)} cobrados ÷ ${noches} noches × 30 = ${eur(porMes)} al mes`
      + ` · la reserva pasa de ${eur(larga.total)} a ${eur(cobrado)}`)
  }

  const problema = !cobro && !(corta?.status === 'cancelada' && yaPactado)
    ? (delDia.length > 1
      ? `Hay ${delDia.length} cobros del ${dia(caso.fechaCobro)}: no sé cuál pasar, no toco nada.`
      : `No encuentro el cobro del ${dia(caso.fechaCobro)} en ninguna de las dos: no toco nada.`)
    : undefined

  return { ...plan, cambios, problema }
}

/** El motivo que queda anotado en el precio pactado. */
export function motivoPartida(p: PlanPartida): string {
  return `Calculado de lo cobrado (Luis, no recuerda el precio acordado): ${eur(p.cobrado)} ÷ ${p.noches} noches × 30 = ${eur(p.porMes)} al mes`
}
