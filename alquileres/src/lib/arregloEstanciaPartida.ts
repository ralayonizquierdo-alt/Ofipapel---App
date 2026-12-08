import type { Payment, Reservation } from '../types'
import { addDays, getSeason } from './dateUtils'
import { num } from './formato'

/**
 * Estancias largas que el volcado del calendario metió dos veces: cortada el
 * 31/12 en un apunte (el del calendario de ese año) y entera en otro. Los
 * cobros de ese primer año quedaron colgados del apunte corto y la estancia
 * buena se quedó sin ellos.
 *
 * El arreglo, tal y como lo decidió Luis:
 *  1. Los cobros del apunte corto pasan a la estancia entera (no se tocan su
 *     fecha ni su asiento: lo que entró en el banco no cambia).
 *  2. El apunte corto se ANULA, nunca se borra.
 *  3. El precio pactado de la estancia entera:
 *     - 'cobrado' (203, 08/12/2026): no recuerda el precio, así que es lo
 *       cobrado — «lo divides por las noches, lo multiplicas por 30».
 *     - 'porTemporada' (Piso 3, 08/12/2026): un precio al mes en invierno y
 *       otro en verano; cada noche a su temporada, ÷ 30. Los precios los
 *       escribe Luis en el aviso al aplicarlo.
 *
 * Aquí no hay ningún importe escrito a propósito: el repositorio es público.
 * Se localiza todo por apartamento y fechas.
 *
 * Es de usar y tirar: en cuanto está aplicado el aviso desaparece solo.
 */
export interface EstanciaPartida {
  apt: string
  /** La estancia entera, la buena. */
  entrada: string
  salida: string
  /** El apunte que sobra: misma entrada, cortado aquí. */
  salidaCorta: string
  precio: 'cobrado' | 'porTemporada'
}

export const ESTANCIAS_PARTIDAS: EstanciaPartida[] = [
  { apt: '203', entrada: '2025-12-03', salida: '2026-03-31', salidaCorta: '2025-12-31', precio: 'cobrado' },
  { apt: 'P3', entrada: '2025-07-26', salida: '2026-06-30', salidaCorta: '2025-12-31', precio: 'porTemporada' },
]

/** Precio al mes de cada temporada, escrito por Luis en el aviso. */
export interface PreciosMes { invierno: number; verano: number }

/** Un tramo seguido de noches de la misma temporada. */
export interface TramoTemporada { desde: string; hasta: string; verano: boolean; noches: number; importe: number }

export interface PlanPartida {
  caso: EstanciaPartida
  larga?: Reservation
  corta?: Reservation
  /** Los cobros que siguen colgados del apunte corto. */
  aMover: Payment[]
  /** Lo que queda por hacer, en cristiano. Vacío si ya está todo. */
  cambios: string[]
  /** Lo cobrado de la estancia entera, ya con los cobros movidos. */
  cobrado: number
  noches: number
  /** El precio pactado: total y, en 'cobrado', al mes. Null si faltan los precios. */
  total: number | null
  porMes: number
  tramos: TramoTemporada[]
}

const eur = (n: number) => `${num(n, 2)} €`
const dia = (iso: string) => iso.split('-').reverse().join('/')
const r2 = (n: number) => Math.round(n * 100) / 100

/** Las noches de la estancia por temporada, en tramos seguidos, con su importe (precio ÷ 30 × noches). */
export function tramosPorTemporada(entrada: string, salida: string, precios: PreciosMes | null): TramoTemporada[] {
  const tramos: TramoTemporada[] = []
  for (let d = entrada; d < salida; d = addDays(d, 1)) {
    const verano = getSeason(d) === 'VERANO'
    const ultimo = tramos[tramos.length - 1]
    if (ultimo && ultimo.verano === verano) { ultimo.noches++; ultimo.hasta = addDays(d, 1) }
    else tramos.push({ desde: d, hasta: addDays(d, 1), verano, noches: 1, importe: 0 })
  }
  for (const t of tramos) t.importe = precios ? r2((t.verano ? precios.verano : precios.invierno) / 30 * t.noches) : 0
  return tramos
}

export function planPartida(caso: EstanciaPartida, reservations: Reservation[], payments: Payment[],
  precios: PreciosMes | null = null): PlanPartida {
  const larga = reservations.find(r => r.apartmentId === caso.apt && r.checkIn === caso.entrada
    && r.checkOut === caso.salida && r.status !== 'cancelada')
  const corta = reservations.find(r => r.apartmentId === caso.apt && r.checkIn === caso.entrada
    && r.checkOut === caso.salidaCorta)
  const aMover = corta ? payments.filter(p => p.received && p.reservationId === corta.id) : []
  const tramos = tramosPorTemporada(caso.entrada, caso.salida, caso.precio === 'porTemporada' ? precios : null)
  const base: PlanPartida = { caso, larga, corta, aMover, cambios: [], cobrado: 0, noches: larga?.nights ?? 0, total: null, porMes: 0, tramos }
  if (!larga) return base

  const ids = new Set([larga.id, ...aMover.map(p => p.id)])
  const cobrado = r2(payments.filter(p => p.received && (p.reservationId === larga.id || ids.has(p.id)))
    .reduce((s, p) => s + p.amount, 0))
  const noches = larga.nights
  let total: number | null = null
  let porMes = 0
  if (caso.precio === 'cobrado') { total = cobrado; porMes = noches > 0 ? r2(cobrado / noches * 30) : 0 }
  else if (precios && precios.invierno > 0 && precios.verano > 0) total = r2(tramos.reduce((s, t) => s + t.importe, 0))

  const cambios: string[] = []
  if (aMover.length) {
    cambios.push(`${aMover.length === 1 ? 'El cobro' : `Los ${aMover.length} cobros`} del apunte corto (${eur(r2(aMover.reduce((s, p) => s + p.amount, 0)))}) `
      + `pasan a la estancia del ${dia(caso.entrada)} al ${dia(caso.salida)}`)
  }
  if (corta && corta.status !== 'cancelada') {
    cambios.push(`Se anula el apunte repetido del ${dia(caso.entrada)} al ${dia(caso.salidaCorta)} (no se borra)`)
  }
  const yaPactado = !!larga.precioPactado && (caso.precio === 'porTemporada' || Math.abs(larga.total - cobrado) < 0.01)
  if (!yaPactado) {
    cambios.push(total === null
      ? 'Precio pactado: escribe arriba el precio al mes de invierno y de verano'
      : caso.precio === 'cobrado'
        ? `Precio pactado: ${eur(cobrado)} cobrados ÷ ${noches} noches × 30 = ${eur(porMes)} al mes · la reserva pasa de ${eur(larga.total)} a ${eur(total)}`
        : `Precio pactado: ${eur(total)} (la reserva tenía ${eur(larga.total)}) · cobrado ${eur(cobrado)} · `
          + (total - cobrado > 0.005 ? `quedará por cobrar ${eur(r2(total - cobrado))}` : total - cobrado < -0.005 ? `cobrado de más ${eur(r2(cobrado - total))}` : 'queda cuadrada'))
  }
  return { ...base, cambios, cobrado, noches, total, porMes }
}

/** El motivo que queda anotado en el precio pactado. */
export function motivoPartida(p: PlanPartida, precios: PreciosMes | null): string {
  if (p.caso.precio === 'cobrado') {
    return `Calculado de lo cobrado (Luis, no recuerda el precio acordado): ${eur(p.cobrado)} ÷ ${p.noches} noches × 30 = ${eur(p.porMes)} al mes`
  }
  return `Pactado con Luis: ${eur(precios?.invierno ?? 0)} al mes en invierno y ${eur(precios?.verano ?? 0)} en verano, `
    + `cada noche a su temporada ÷ 30 (` + p.tramos.map(t => `${t.noches} noches de ${t.verano ? 'verano' : 'invierno'}`).join(', ') + ')'
}
