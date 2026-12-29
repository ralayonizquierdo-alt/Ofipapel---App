import type { OfferPrice, Payment, PriceEntry, Reservation } from '../types'
import { addDays, getNights } from './dateUtils'
import { EJERCICIO_APP } from './cuentas'
import { estadoPrecio, PRECIO_DE_FUERA } from './precioReserva'
import { NOCHES_UN_PAGO } from './conformidades'

/**
 * Reservas que no cuadran (Luis, 02/12/2026: «un aviso como el de
 * conformidades, en rojo, cuando una reserva no cuadra por lo que sea»).
 *
 * Se compara lo cobrado con lo que toca: la tarifa —ofertas incluidas—, o el
 * importe de la reserva si es un precio pactado o no hay tarifa. De ahí sale
 * qué hay que hacer con cada una:
 *
 *  · `reclamar`: se ha cobrado menos de lo que toca.
 *  · `de-mas`:   se ha cobrado más de lo que toca.
 *  · `corregir`: lo cobrado está bien y lo que está mal es el importe guardado
 *                (las de octubre, guardadas sin la tarifa de oferta).
 *  · `pactado`:  lo cobrado y la reserva coinciden, pero no salen de la tarifa:
 *                puede ser un precio pactado sin anotar, no una deuda.
 *
 *  · `fondo`:    la estancia terminó y la diferencia es pequeña, de más o de
 *                menos: va al fondo de cuadre, sin avisar. También, sea cual
 *                sea el importe, la que se ha **regularizado** (no se reclama).
 *
 * El Arenal queda fuera: lo lleva SOC, y no tiene tarifa.
 */
export type QueHacer = 'reclamar' | 'de-mas' | 'corregir' | 'pactado' | 'fondo'

export interface Reclamacion {
  r: Reservation
  que: QueHacer
  /** Lo que toca cobrar por la estancia. */
  toca: number
  cobrado: number
  /** cobrado − toca: negativo es lo que falta. */
  diferencia: number
  /** El importe guardado en la reserva no es el que toca. */
  importeMal: boolean
  /** Se decidió no reclamarla: está en el fondo por eso, no por ser poco. */
  regularizada: boolean
  /** Ya se reclamó y aún está en plazo de pago: no hace saltar la ventana. */
  esperando: boolean
}

/**
 * La ventana roja lleva solo lo que hay que reclamarle a la agencia; lo demás
 * son errores por corregir y van en el Dashboard (Luis, 02/12/2026).
 */
export const porReclamar = (lista: Reclamacion[]) => lista.filter(x => x.que === 'reclamar')

/** Menos de 1 € es redondeo, igual que en precioReserva.ts. */
const TOLERANCIA = 1
/**
 * Fondo de cuadre (Luis, 02/12/2026: «indagar esto con la agencia es más
 * costoso que los 10 €»): hasta este importe no se persigue, se suma en un
 * saldo. Por debajo de los 40 € de una limpieza, que eso sí se mira.
 */
export const LIMITE_FONDO = 15
/** Lo que se ha ido al fondo de cuadre. */
export const alFondo = (lista: Reclamacion[]) => lista.filter(x => x.que === 'fondo')
export const saldoFondo = (lista: Reclamacion[]) => redondea(alFondo(lista).reduce((s, x) => s + x.diferencia, 0))

/** La agencia suele pagar a los 5 días de la entrada. */
const DIAS_PAGO = 5
/** Lo reclamado lo paga con el mes siguiente; pasado ese plazo, vuelve a avisar. */
export const DIAS_RECLAMADA = 35

const redondea = (n: number) => Math.round(n * 100) / 100

export function reclamaciones(
  reservations: Reservation[], payments: Payment[], prices: PriceEntry[], offerPrices: OfferPrice[], hoy: string,
): Reclamacion[] {
  const cobradoDe = new Map<string, number>()
  for (const p of payments) {
    if (p.received && p.reservationId) cobradoDe.set(p.reservationId, (cobradoDe.get(p.reservationId) ?? 0) + p.amount)
  }

  const lista: Reclamacion[] = []
  for (const r of reservations) {
    if (r.status === 'cancelada' || PRECIO_DE_FUERA.includes(r.apartmentId)) continue
    // Las que entraron antes de la app llevan el importe y los cobros del Excel.
    if (Number(r.checkIn.slice(0, 4)) < EJERCICIO_APP) continue
    const precio = estadoPrecio(r, prices, offerPrices)
    const importeMal = precio.tipo === 'descuadre'
    const toca = importeMal ? precio.esperado : r.total
    const cobrado = redondea(cobradoDe.get(r.id) ?? 0)
    const diferencia = redondea(cobrado - toca)

    const falta = diferencia < -TOLERANCIA
    const sobra = diferencia > TOLERANCIA
    // Reserva de la agencia pagada de una vez y de menos (Luis, 29/12/2026):
    // sale de conformidades y se reclama ya, sin esperar los días de pago y sin
    // ir al fondo aunque sean pocos euros (los 10 € de la limpieza).
    const pagadaDeMenos = falta && !!r.pideConformidad && cobrado > 0 && r.nights <= NOCHES_UN_PAGO
    const pendienteDePago = falta && !pagadaDeMenos && !yaTocaba(r, toca, cobrado, hoy)
    const comoLaReserva = importeMal && Math.abs(cobrado - r.total) <= TOLERANCIA
    // Sin NOTAS en el cuadre: si las hay, es que se decidió reclamarla. Y con el
    // importe de la reserva bien puesto: si no, primero hay que corregirlo.
    // Regularizada (Luis, 03/12/2026): se decidió no reclamarla, sea cual sea
    // el importe; va al fondo y deja de avisar.
    const regularizada = !!r.regularizada && Math.abs(diferencia) >= 0.005
    const esFondo = regularizada || (!pagadaDeMenos && r.checkOut.slice(0, 10) <= hoy && cobrado > 0 && !r.notaCuadre?.trim()
      && Math.abs(diferencia) >= 0.005 && Math.abs(diferencia) <= LIMITE_FONDO
      && Math.abs(cobrado - r.total) <= LIMITE_FONDO)
    const que: QueHacer | null = esFondo ? 'fondo' : comoLaReserva ? 'pactado' : falta && !pendienteDePago ? 'reclamar' : sobra ? 'de-mas' : importeMal ? 'corregir' : null
    if (!que) continue
    lista.push({
      r, que, toca, cobrado, diferencia, importeMal, regularizada,
      esperando: !!r.reclamada && que !== 'corregir' && hoy < addDays(r.reclamada.fecha.slice(0, 10), DIAS_RECLAMADA),
    })
  }
  return lista
}

/**
 * ¿Lo que falta ya tendría que estar pagado? Un pago que aún no ha llegado
 * porque no le toca no es nada que reclamar. Sí lo es cuando la estancia
 * terminó; cuando es de un mes o menos y han pasado los días de pago; cuando
 * lo cobrado no llega ni a las noches ya dormidas; o cuando se escribió el
 * motivo en las NOTAS del cuadre: entonces ya se decidió reclamarla.
 */
function yaTocaba(r: Reservation, toca: number, cobrado: number, hoy: string): boolean {
  if (r.notaCuadre?.trim()) return true
  if (r.checkOut.slice(0, 10) < hoy) return true
  // En el último mes de la estancia ya no queda ningún pago por llegar: lo que
  // falta se reclama sin esperar a que el inquilino salga (Luis, 17/12/2026,
  // el 402 del 17/08 al 21/12). Es el mismo criterio que el Estado de Cobros.
  if (hoy.slice(0, 7) >= addDays(r.checkOut.slice(0, 10), -1).slice(0, 7) && hoy > addDays(r.checkIn, DIAS_PAGO)) return true
  if (hoy <= addDays(r.checkIn, DIAS_PAGO)) return false
  if (r.nights <= 31) return true
  return cobrado < toca * getNights(r.checkIn, hoy) / r.nights - TOLERANCIA
}
