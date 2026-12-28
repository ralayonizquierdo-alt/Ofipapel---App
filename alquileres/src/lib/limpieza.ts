import type { Season } from '../types'
import { today } from './dateUtils'

/**
 * Qué apartamentos van sin limpieza.
 *
 * **El Arenal (AP-2-B) no lleva los 40 €.** Lo gestiona SOC Properties y se
 * alquila por Airbnb: la limpieza la cobra Airbnb y se la queda la gestora, y
 * lo que llega al banco es el neto. Cobrarle 40 € encima sería cobrarla dos
 * veces.
 *
 * Esto estaba escrito en un solo sitio —el lector del informe anual de Airbnb,
 * que guardaba `cleaningFee: 0`—, pero no como regla del apartamento. Así que
 * cualquier reserva del Arenal metida por otro camino (pegando el aviso, el
 * formulario, la subida de reservas) se llevaba los 40 € de la tarifa, y la
 * limpieza volvía a aparecer (propietario, 29/10/2026: «habíamos dicho que ese
 * apartamento no llevaba limpieza»). Ahora la regla vive aquí y la usan todos.
 *
 * **El Piso 3 tampoco la lleva** (Luis, 02/12/2026): sus dos comisiones sí.
 */

/** Los que no llevan limpieza, por id. */
export const SIN_LIMPIEZA = ['AP2B', 'P3']

/** ¿Este apartamento va sin limpieza? */
export function vaSinLimpieza(apartmentId: string | null | undefined): boolean {
  return !!apartmentId && SIN_LIMPIEZA.includes(apartmentId)
}

/**
 * Limpieza a 50 € desde el 18/11/2026: **solo en lo que se publica** (lo que paga
 * el cliente en Booking). Las reservas llevan la de su tarifa, 40 €, que es lo
 * que manda la agencia (Nazaret, correo del 17/12/2026; Luis, 28/12/2026). Del
 * 11/12 al 28/12/2026 se aplicó también a las reservas (lib/limpieza50.ts).
 */
export const LIMPIEZA_NUEVA = 50
export const LIMPIEZA_50_DESDE = '2026-11-18'

/**
 * La limpieza que le toca a una reserva: la de su tarifa, o nada si el
 * apartamento va sin ella. `fechaReserva` ya no cambia nada (se deja para no
 * tocar a quien la pasa).
 */
export function limpiezaDe(apartmentId: string | null | undefined, deLaTarifa: number, fechaReserva?: string): number {
  if (vaSinLimpieza(apartmentId)) return 0
  void fechaReserva
  // Lo que llega de la agencia es SIEMPRE la limpieza de la tarifa (40 €). Nazaret,
  // correo del 17/12/2026: «solo hemos aumentado el precio de la limpieza a 50 € en
  // la plataforma de Booking, pero cuando te enviemos el dinero… también vamos a
  // enviarte los 40 €». Hasta el 28/12/2026 aquí subía a 50 € desde el 18/11.
  const n = Number(deLaTarifa)
  return Number.isFinite(n) ? n : 0
}

/** Lo que se publica: desde el 18/11/2026, 50 € como mínimo (lo que paga el cliente en Booking). */
function limpiezaPublicada(deLaTarifa: number, fecha: string): number {
  const n = Number(deLaTarifa)
  const l = Number.isFinite(n) ? n : 0
  return l > 0 && l < LIMPIEZA_NUEVA && fecha.slice(0, 10) >= LIMPIEZA_50_DESDE ? LIMPIEZA_NUEVA : l
}

/**
 * ¿Rige el pacto con Real Estate en esa fecha? Va junto con la limpieza a 50 €
 * (Luis, 02/12/2026: «la fórmula y los 50 € se cambian juntos»): web =
 * (base + limpieza) × 1,30. Sin fecha, hoy.
 */
export function hayPacto(fecha: string = today()): boolean {
  return fecha.slice(0, 10) >= LIMPIEZA_50_DESDE
}

/** La limpieza que se publica hoy en las tablas de precios: 50 € (o 0 si la tarifa va sin ella). */
export function limpiezaHoy(deLaTarifa: number): number {
  return limpiezaPublicada(deLaTarifa, today())
}

/**
 * Una tabla de tarifa (o de oferta, con `mes`) lleva el pacto si sigue en
 * vigor el 18/11/2026 o después: el Verano 2026 y el Invierno 2025/26 se
 * quedan con la cuenta de antes y 40 € de limpieza; el Invierno 2026/27 y lo
 * que venga, con la nueva.
 */
export function pactoEnTarifa(season: Season, year: number, mes?: number): boolean {
  const fin = mes
    ? `${year}-${String(mes).padStart(2, '0')}-31`
    : season === 'VERANO' ? `${year}-09-30` : `${year}-04-30`
  return fin >= LIMPIEZA_50_DESDE
}

/** La limpieza de una tabla de tarifa: con el pacto, la de hoy (50 €); si no, la suya. */
export function limpiezaDeTabla(deLaTarifa: number, pacto: boolean): number {
  return pacto ? limpiezaHoy(deLaTarifa) : Number(deLaTarifa) || 0
}
