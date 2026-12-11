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
 * Limpieza a 50 € para las reservas metidas desde el 18/11/2026 (acuerdo con
 * Nazaret por WhatsApp, 11/12/2026; Luis: cuenta la fecha de la reserva). Las
 * anteriores siguen con la de su tarifa (40 €). Ver lib/limpieza50.ts.
 */
export const LIMPIEZA_NUEVA = 50
export const LIMPIEZA_50_DESDE = '2026-11-18'

/**
 * La limpieza que le toca a una reserva: la de su tarifa, o nada si el
 * apartamento va sin ella. Con `fechaReserva` (el día en que se metió:
 * `createdAt`, o hoy si es nueva) desde el 18/11/2026, 50 € como mínimo.
 */
export function limpiezaDe(apartmentId: string | null | undefined, deLaTarifa: number, fechaReserva?: string): number {
  if (vaSinLimpieza(apartmentId)) return 0
  const n = Number(deLaTarifa)
  const l = Number.isFinite(n) ? n : 0
  if (l > 0 && l < LIMPIEZA_NUEVA && fechaReserva && fechaReserva.slice(0, 10) >= LIMPIEZA_50_DESDE) return LIMPIEZA_NUEVA
  return l
}
