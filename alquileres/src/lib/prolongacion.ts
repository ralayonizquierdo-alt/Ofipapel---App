import type { OfferPrice, PriceEntry, Prolongacion, Reservation } from '../types'
import { buscaTarifa, nochesDeCobro } from './priceCalc'
import { addDays, anioDeTarifa, getNights, getSeason, nombreTemporada } from './dateUtils'

/**
 * Lo que vale prolongar una estancia (Luis, 03/12/2026: «si las fechas de
 * prolongación son de la misma temporada coge el precio aplicado en la estancia
 * a la que se prolonga; si cae en otra temporada se calcula a esa temporada y en
 * el rango de tiempo que le corresponda»).
 *
 *  · Las noches nuevas de la **misma temporada** que la última noche de la
 *    estancia van al **mismo precio por noche** que se le aplicó.
 *  · Las de **otra temporada**, a la tarifa de esa temporada, con el tramo que
 *    corresponde a la estancia entera ya prolongada (la regla de siempre:
 *    `buscaTarifa`, cada noche en su temporada).
 *
 * La limpieza no se vuelve a cobrar: es una por estancia.
 */

const r2 = (n: number) => Math.round(n * 100) / 100

/** La temporada de un día como la usa la tarifa: «Invierno 2027», «Verano 2026». */
const temporadaDe = (dia: string) => {
  const season = getSeason(dia)
  return { season, year: anioDeTarifa(dia), nombre: nombreTemporada(season, anioDeTarifa(dia)) }
}

export interface ParteProlongacion {
  temporada: string
  noches: number
  porNoche: number
  importe: number
  /** `misma`: al precio de la estancia; `tarifa`: a la tarifa de esa temporada. */
  origen: 'misma' | 'tarifa'
}

export interface CalculoProlongacion {
  desde: string
  hasta: string
  noches: number
  partes: ParteProlongacion[]
  /** `null` si alguna noche cae en una temporada sin tarifa. */
  importe: number | null
  /** El importe de la reserva con la prolongación. */
  total: number | null
}

/** El precio por noche que se le aplicó a la estancia: alojamiento ÷ noches que se cobran. */
export function precioPorNocheDe(r: Reservation): number {
  const noches = nochesDeCobro(r.checkIn, r.nights)
  const alojamiento = (Number(r.total) || 0) - (Number(r.cleaningFee) || 0)
  return noches > 0 ? r2(alojamiento / noches) : 0
}

export function calculaProlongacion(
  r: Reservation, nuevaSalida: string, prices: PriceEntry[], offerPrices: OfferPrice[],
): CalculoProlongacion | null {
  const desde = r.checkOut.slice(0, 10)
  if (!nuevaSalida || nuevaSalida <= desde) return null
  const noches = getNights(desde, nuevaSalida)
  const ultima = temporadaDe(addDays(desde, -1))
  const porNoche = precioPorNocheDe(r)
  // La estancia entera ya prolongada, para el tramo y la tabla de cada temporada.
  const entera = buscaTarifa(prices, r.apartmentId, r.checkIn, r.nights + noches, offerPrices)

  const partes: ParteProlongacion[] = []
  let sinTarifa = false
  for (let i = 0, dia = desde; i < noches; i++, dia = addDays(dia, 1)) {
    const t = temporadaDe(dia)
    const misma = t.season === ultima.season && t.year === ultima.year
    let precio = porNoche
    if (!misma) {
      const parte = entera?.partes.find(p => p.entry.season === t.season && p.entry.year === t.year)
        ?? entera?.partes.find(p => p.entry.season === t.season)
      if (!parte || !entera) { sinTarifa = true; precio = 0 } else precio = r2(parte.precioTramo / entera.diasTramo)
    }
    const prev = partes[partes.length - 1]
    if (prev && prev.temporada === t.nombre && prev.origen === (misma ? 'misma' : 'tarifa')) prev.noches++
    else partes.push({ temporada: t.nombre, noches: 1, porNoche: precio, importe: 0, origen: misma ? 'misma' : 'tarifa' })
  }
  for (const p of partes) p.importe = r2(p.porNoche * p.noches)
  const importe = sinTarifa ? null : r2(partes.reduce((s, p) => s + p.importe, 0))
  return { desde, hasta: nuevaSalida, noches, partes, importe, total: importe === null ? null : r2(r.total + importe) }
}

/** La estancia como era antes de prolongarse: entrada, salida y noches originales. */
export function estanciaInicial(r: Reservation): { checkOut: string; nights: number; total: number } | null {
  const p = r.prolongaciones?.[0]
  if (!p) return null
  const total = r2((Number(r.total) || 0) - (r.prolongaciones ?? []).reduce((s, x) => s + x.importe, 0))
  return { checkOut: p.desde, nights: getNights(r.checkIn, p.desde), total }
}

/**
 * Lo que cambia en la reserva al moverle la salida. Prolongar añade una
 * prolongación con su importe; acortar recorta (o quita) las prolongaciones que
 * caen después de la nueva salida, con su importe en proporción a las noches.
 */
export function cambiosDeSalida(
  r: Reservation, salida: string, total: number, por?: string, fecha = new Date().toISOString().slice(0, 10),
): Partial<Reservation> {
  const limpieza = Number(r.cleaningFee) || 0
  const base = { checkOut: salida, nights: getNights(r.checkIn, salida), total: r2(total),
    basePrice: Math.max(0, r2(total - limpieza)) }
  const previas = r.prolongaciones ?? []
  if (salida > r.checkOut) {
    const p: Prolongacion = { desde: r.checkOut.slice(0, 10), hasta: salida, importe: r2(total - r.total), fecha }
    if (por) p.por = por
    return { ...base, prolongaciones: [...previas, p] }
  }
  const quedan = previas.filter(p => p.desde < salida).map(p => p.hasta <= salida ? p
    : { ...p, hasta: salida, importe: r2(p.importe * getNights(p.desde, salida) / nochesDe(p)) })
  return { ...base, prolongaciones: quedan.length ? quedan : null }
}

/** Una prolongación ya guardada, para el texto del cuadre y del Registro. */
export const nochesDe = (p: Prolongacion) => getNights(p.desde, p.hasta)
