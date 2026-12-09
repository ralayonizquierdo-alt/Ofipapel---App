import type { Season } from '../types'

/**
 * Una fecha guardada («2026-11-03») es un día del calendario, sin hora. Leída
 * con `new Date("2026-11-03")` el navegador la toma como las 0:00 en hora de
 * Londres (UTC), y un móvil con la hora de un país que va por detrás (América)
 * la enseña como el 2 de noviembre. Pasó en el móvil de Luis de vacaciones, el
 * 30/11/2026: el aviso «YA EXISTE» decía 02/11 de una reserva del 03/11.
 * Aquí se lee siempre como ese día, a las 0:00 de donde esté el aparato.
 * Lo que trae hora («…T10:30:00Z») se deja como está: es un momento, no un día.
 */
export function diaLocal(date: string | Date): Date {
  if (date instanceof Date) return date
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(date)
}

/** Un día del calendario → «2026-11-03», sin pasar por la hora de Londres. */
export function isoDia(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function getSeason(date: string | Date): Season {
  const d = diaLocal(date)
  const month = d.getMonth() + 1 // 1-12
  // VERANO: May(5) - Sep(9), INVIERNO: Oct(10) - Apr(4)
  return month >= 5 && month <= 9 ? 'VERANO' : 'INVIERNO'
}

/**
 * El año de la tabla de Precios que le toca a una fecha.
 *
 * La tarifa de invierno de un año N es la del invierno (N−1)/N: de octubre de
 * N−1 a abril de N. Por eso una entrada de octubre, noviembre o diciembre usa
 * la tarifa del año SIGUIENTE: el 13/11/2026 va con «Invierno 2027», la de
 * 2026/27 (595 € la semana del estudio), y no con la de 2025/26 (550 €). Lo
 * confirmó la agencia el 17/11/2026 con su tabla de Booking.
 */
export function anioDeTarifa(date: string | Date): number {
  const d = diaLocal(date)
  return getSeason(d) === 'INVIERNO' && d.getMonth() + 1 >= 10 ? d.getFullYear() + 1 : d.getFullYear()
}

/** «Verano 2026» o «Invierno 2025/26» (la tabla de invierno de 2026). */
export function nombreTemporada(season: Season, year: number): string {
  return season === 'VERANO' ? `Verano ${year}` : `Invierno ${year - 1}/${String(year).slice(2)}`
}

export function getNights(checkIn: string, checkOut: string): number {
  const start = diaLocal(checkIn)
  const end = diaLocal(checkOut)
  return Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))
}

export function getQuarter(month: number): 1 | 2 | 3 | 4 {
  if (month <= 3) return 1
  if (month <= 6) return 2
  if (month <= 9) return 3
  return 4
}

export function formatDate(date: string | undefined): string {
  if (!date) return '—'
  const d = new Date(diaLocal(date))
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

/** «16 oct 2026»: la fecha de un ingreso en el cuadre (Luis, 02/12/2026). */
export function formatDateMes(date: string): string {
  return new Date(diaLocal(date)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateShort(date: string | undefined): string {
  if (!date) return '—'
  const d = new Date(diaLocal(date))
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })
}

/**
 * El año de una estancia entre paréntesis, para que nunca haya duda de a qué año
 * es (Luis, 09/12/2026): «(2026)», o «(2025-2026)» si cruza el año.
 */
export function anioEstancia(checkIn: string | undefined, checkOut: string | undefined): string {
  const a = checkIn?.slice(0, 4), b = checkOut?.slice(0, 4)
  if (!a) return ''
  return b && b !== a ? `(${a}-${b})` : `(${a})`
}

export function formatMonthYear(year: number, month: number): string {
  const d = new Date(year, month - 1, 1)
  return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

export function getMonthDays(year: number, month: number): Date[] {
  const days: Date[] = []
  const total = getDaysInMonth(year, month)
  for (let d = 1; d <= total; d++) {
    days.push(new Date(year, month - 1, d))
  }
  return days
}

export function isDateInRange(date: string, checkIn: string, checkOut: string): boolean {
  const d = diaLocal(date).getTime()
  const ci = diaLocal(checkIn).getTime()
  const co = diaLocal(checkOut).getTime()
  return d >= ci && d < co
}

export function today(): string {
  return isoDia(new Date())
}

export function addDays(date: string, days: number): string {
  const d = new Date(diaLocal(date))
  d.setDate(d.getDate() + days)
  return isoDia(d)
}

export const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
]

export const DAY_NAMES_ES = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa', 'Do']
