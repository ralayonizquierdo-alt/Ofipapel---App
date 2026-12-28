import type { OfferPrice, Payment, PriceEntry, Reservation } from '../types'
import { buscaTarifa } from './priceCalc'
import { LIMPIEZA_NUEVA, limpiezaDe, vaSinLimpieza } from './limpieza'
import { NOTA_ACUERDO_LIMPIEZA } from './limpieza50'
import { usuarioActual } from './auth'
import { formatDate, today } from './dateUtils'
import { num } from './formato'

/** Ver components/ArregloNazaret.tsx. */
const eur = (n: number) => `${num(n, 2)} €`
const r2 = (n: number) => Math.round(n * 100) / 100

type Fechas = { apt: string; entrada: string; salida: string }
const POR_MESES: Fechas[] = [
  { apt: '402', entrada: '2026-08-17', salida: '2026-12-21' },
  { apt: '106', entrada: '2026-11-30', salida: '2027-02-27' },
]
const COMO_SE_COBRO: Fechas = { apt: '105', entrada: '2026-09-19', salida: '2026-11-28' }
const LIMPIEZA_DE: Fechas = { apt: '402', entrada: '2026-08-17', salida: '2026-12-21' }
const LIMPIEZA_A: Fechas = { apt: '204', entrada: '2026-11-08', salida: '2026-12-17' }
/** El pago de octubre del 402 en el que vino la limpieza dos veces. */
const PAGO_DOBLE = { fecha: '2026-10-16', asiento: 'AL402 17/10' }

const NOTA_LIMPIEZA = 'Limpieza 40 €: es lo que manda la agencia (Nazaret, correo del 17/12/2026: los 50 € son solo lo que paga el cliente en Booking).'
const NOTA_402 = 'Resuelto con Nazaret (correos del 17 y 24/12/2026): se paga por meses completos, tengan 30 o 31 días. '
  + 'La limpieza que vino dos veces en el pago del 16/10 pasa al 204 del 08/11, al que le faltaba la suya.'
const NOTA_204 = 'Resuelto con Nazaret (17/12/2026): la limpieza que faltaba se compensa con la que el 402 del 17/08 recibió dos veces en octubre.'
const MOTIVO_105 = 'Como lo cobró la agencia: el primer mes completo y el resto de noches ÷ 30 en un solo pago (Luis, 28/12/2026)'

export interface Cambio { r: Reservation; campos: Partial<Reservation>; texto: string }


export function planNazaret(reservations: Reservation[], payments: Payment[], prices: PriceEntry[], offerPrices: OfferPrice[],
  nombre: (id: string) => string = id => id) {
  const de = (f: Fechas) => reservations.find(r => r.apartmentId === f.apt && r.checkIn === f.entrada && r.checkOut === f.salida && r.status !== 'cancelada')
  const cobrado = (id: string, ps: Payment[] = payments) => r2(ps.filter(p => p.received && p.reservationId === id).reduce((s, p) => s + p.amount, 0))
    const cambios = new Map<string, Cambio>()
  const suma = (r: Reservation, campos: Partial<Reservation>, texto: string) => {
    const c = cambios.get(r.id) ?? { r, campos: {}, texto: '' }
    c.campos = { ...c.campos, ...campos }
    c.texto = c.texto ? `${c.texto}; ${texto}` : texto
    cambios.set(r.id, c)
  }
  const tarifaDe = (r: Reservation) => buscaTarifa(prices, r.apartmentId, r.checkIn, r.nights, offerPrices)

  // 2. Meses completos (con la limpieza de la tarifa).
  for (const f of POR_MESES) {
    const r = de(f)
    const t = r && tarifaDe(r)
    if (!r || !t || r.precioPactado) continue
    const limpieza = limpiezaDe(r.apartmentId, Number(t.entry.cleaningFee) || 0)
    const total = r2(t.base + limpieza)
    if (Math.abs(total - r.total) >= 0.01 || r.cleaningFee !== limpieza) {
      suma(r, { basePrice: t.base, cleaningFee: limpieza, discountPct: 0, total },
        `por meses completos: ${eur(r.total)} → ${eur(total)}${r.cleaningFee !== limpieza ? ` (limpieza ${eur(r.cleaningFee)} → ${eur(limpieza)})` : ''}`)
    }
  }
  // 1. Limpieza a 40 € donde se subió a 50 €.
  for (const r of reservations) {
    if (r.status === 'cancelada' || r.channel !== 'inmobiliaria' || vaSinLimpieza(r.apartmentId)) continue
    if (cambios.has(r.id) || Number(r.cleaningFee) !== LIMPIEZA_NUEVA) continue
    const t = tarifaDe(r)
    const limpieza = t ? limpiezaDe(r.apartmentId, Number(t.entry.cleaningFee) || 0) : 0
    if (!(limpieza > 0 && limpieza < LIMPIEZA_NUEVA)) continue
    const total = r2(r.total - (LIMPIEZA_NUEVA - limpieza))
    suma(r, { cleaningFee: limpieza, total }, `limpieza ${eur(LIMPIEZA_NUEVA)} → ${eur(limpieza)}: ${eur(r.total)} → ${eur(total)}`)
  }
  // Las NOTAS con el acuerdo de los 50 €.
  for (const c of cambios.values()) {
    if ((c.r.notaCuadre ?? '').includes(NOTA_ACUERDO_LIMPIEZA.slice(0, 40))) c.campos.notaCuadre = NOTA_LIMPIEZA
  }
  // 3. El 105 del 19/09, como se cobró.
  const r105 = de(COMO_SE_COBRO)
  if (r105 && !r105.precioPactado) {
    const total = cobrado(r105.id)
    suma(r105, {
      total, basePrice: r2(total - (r105.cleaningFee || 0)), discountPct: 0,
      precioPactado: { motivo: MOTIVO_105, por: usuarioActual() ?? undefined, fecha: today() },
    }, `precio pactado igual a lo cobrado (${eur(total)})`)
  }
  // 4. La limpieza doble del 402, al 204.
  const r402 = de(LIMPIEZA_DE)
  const r204 = de(LIMPIEZA_A)
  const doble = r402 && payments.filter(p => p.received && p.reservationId === r402.id && p.paymentDate === PAGO_DOBLE.fecha
    && (p.entryNumber ?? '').toUpperCase().startsWith(PAGO_DOBLE.asiento) && Math.abs(p.amount - (r402.cleaningFee || 0)) < 0.01)
  const mover = doble && doble.length === 1 && r204 ? doble[0] : undefined
  if (mover && r402 && r204) {
    suma(r402, { notaCuadre: NOTA_402 }, `la limpieza de ${eur(mover.amount)} del pago del ${formatDate(mover.paymentDate)} pasa al ${nombre('204')} del ${formatDate(r204.checkIn)}`)
    suma(r204, { notaCuadre: NOTA_204 }, `recibe esa limpieza de ${eur(mover.amount)}`)
  }
  const lista = [...cambios.values()]
  const despues = payments.map(p => mover && p.id === mover.id ? { ...p, reservationId: r204!.id } : p)
  const queda = (c: Cambio) => {
    const dif = r2(cobrado(c.r.id, despues) - (c.campos.total ?? c.r.total))
    return Math.abs(dif) < 1 ? 'cuadrada' : dif < 0 ? `faltan ${eur(-dif)}` : `${eur(dif)} de más`
  }
  return { cambios: lista, mover, r204, despues, queda }
}
