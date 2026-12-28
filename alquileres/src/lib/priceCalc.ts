import type { PriceEntry, PriceCalculation, ApartmentType, StayType, OfferPrice, OfferTarifa, Season } from '../types'
import { addDays, anioDeTarifa, diaLocal, getSeason, isoDia, nombreTemporada } from './dateUtils'
import { num } from './formato'

/** El nombre de cada tipo en las tablas de tarifas (Precios y la ficha). */
export const APT_TYPE_LABELS: Record<ApartmentType, string> = {
  '1BR': '1 Dormitorio (104, 105)',
  '2BR': '2 Dormitorios (106, 203, 204)',
  '2BR_ATICO': 'Ático 402 (2 Dorm.)',
  '3BR': 'Piso 3 (3 Dorm.)',
}

const CHANNEL_FEE = 0.15
const CLEANING_FEE = 40
const DISCOUNT_DIRECT = 0.10

export function getApartmentType(apartmentId: string): ApartmentType {
  if (apartmentId === '402') return '2BR_ATICO'
  if (apartmentId === 'P3' || apartmentId === 'PISO3') return '3BR'
  if (['106', '203', '204'].includes(apartmentId)) return '2BR'
  return '1BR'
}

export function getBasePrice(priceEntry: PriceEntry, stayType: StayType): number {
  switch (stayType) {
    case '1semana': return priceEntry.price1week
    case '2semanas': return priceEntry.price2weeks
    case '3semanas': return priceEntry.price3weeks
    case '1mes': return priceEntry.price1month
    case 'directo': return priceEntry.price1month * 0.9
    default: return priceEntry.price1week
  }
}

export function calcExtension(contractedType: StayType, priceEntry: PriceEntry, extraDays: number): number {
  const basePrice = getBasePrice(priceEntry, contractedType)
  const baseDays = stayTypeDays(contractedType)
  return (basePrice / baseDays) * extraDays
}

/** Los cuatro tramos con los que se tarifica. 'directo' y 'otro' no son tramos. */
export type Tramo = '1semana' | '2semanas' | '3semanas' | '1mes'

/**
 * Tramo que corresponde a una estancia, según la regla del propietario:
 * siempre se baja al tramo más cercano por debajo.
 *
 *    7 – 13 noches → 1 semana
 *   14 – 20        → 2 semanas
 *   21 – 29        → 3 semanas
 *   30 o más       → 1 mes
 *
 * Por debajo de 7 noches no hay tramo definido; se usa el de 1 semana, que es
 * el mismo criterio (bajar al más cercano) llevado al extremo inferior.
 */
export function tramoPorNoches(nights: number): Tramo {
  if (nights >= 30) return '1mes'
  if (nights >= 21) return '3semanas'
  if (nights >= 14) return '2semanas'
  return '1semana'
}

export interface PrecioTramo {
  tramo: Tramo
  /** Días que cubre el tramo: 7, 14, 21 o 30. */
  diasTramo: number
  /** Precio de tarifa del tramo, sin prorratear. */
  precioTramo: number
  /** Precio base de la estancia: precioTramo / diasTramo × noches. */
  base: number
}

/** El precio de la tabla para ese tramo, sin prorratear. */
function precioDelTramo(e: PriceEntry, tramo: Tramo): number {
  const n = Number({
    '1semana': e.price1week, '2semanas': e.price2weeks, '3semanas': e.price3weeks, '1mes': e.price1month,
  }[tramo])
  return Number.isFinite(n) ? n : 0
}

/**
 * Precio base de una estancia. El precio de tarifa nunca se cobra tal cual: se
 * divide entre los días del tramo y se multiplica por las noches reales.
 * Ejemplo del propietario: 10 noches con tarifa de 1 semana de 495 €
 * → 495 / 7 × 10 = 707,14 €.
 */
export function precioPorNoches(priceEntry: PriceEntry, nights: number): PrecioTramo {
  const tramo = tramoPorNoches(nights)
  const diasTramo = stayTypeDays(tramo)
  const precioTramo = precioDelTramo(priceEntry, tramo)
  const noches = Number.isFinite(nights) && nights > 0 ? nights : 0
  return {
    tramo,
    diasTramo,
    precioTramo,
    base: Math.round((precioTramo / diasTramo) * noches * 100) / 100,
  }
}

export function stayTypeDays(stayType: StayType): number {
  switch (stayType) {
    case '1semana': return 7
    case '2semanas': return 14
    case '3semanas': return 21
    case '1mes': return 30
    case 'directo': return 30
    default: return 7
  }
}

/** Las noches de una estancia que van con una misma tabla de Precios. */
export interface ParteTarifa {
  entry: PriceEntry
  noches: number
  precioTramo: number
  base: number
}

/**
 * Las noches que se cobran. Son las reales, salvo en una reserva de **un mes
 * justo** (del 7/08 al 7/09, o de fin de mes a fin de mes), que se cobra como
 * 30 aunque tenga 31. Con más de un mes cuentan todas: 61 son 61 (Luis,
 * 02/12/2026).
 */
export function nochesDeCobro(checkIn: string, nights: number): number {
  if (nights !== 31) return nights
  const entrada = isoDia(diaLocal(checkIn))
  const salida = addDays(entrada, nights)
  const finDeMes = (d: string) => addDays(d, 1).endsWith('-01')
  return entrada.slice(8) === salida.slice(8) || (finDeMes(entrada) && finDeMes(salida)) ? 30 : nights
}

export type TarifaEstancia = PrecioTramo & {
  /** Un mes justo de 31 noches, cobrado como 30. */
  mesJusto?: boolean
  /** La tabla del día de entrada. */
  entry: PriceEntry
  oferta?: OfferPrice
  /**
   * Una por temporada que pisa la estancia (casi siempre una sola): la agencia
   * paga cada noche según la época en que cae (Luis, 02/12/2026). El tramo sale
   * de las noches de toda la estancia y es el mismo en todas.
   */
  partes: ParteTarifa[]
  /** Con 1 mes o más: la cuenta por meses completos (ver `porMesesCompletos`). */
  meses?: MesTarifa[]
}

/** Un mes completo de una estancia larga, o los días que sobran al final. */
export interface MesTarifa {
  desde: string
  hasta: string
  noches: number
  importe: number
  /** Un mes entero dentro de una sola temporada: el precio del mes, tal cual. */
  completo: boolean
  /** En `completo`, la tabla de la que sale el precio. */
  entry?: PriceEntry
}

/** El mismo día del mes siguiente (o el último, si no lo tiene: 31/01 → 28/02). */
function mesDespues(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const ny = m === 12 ? y + 1 : y
  const nm = m === 12 ? 1 : m + 1
  const ultimo = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}

/**
 * REGLA de Luis (28/12/2026), la de Nazaret en su correo del 24/12/2026: una
 * estancia de un mes o más **se paga mes a mes, y cada mes vale el precio del
 * mes entero, tenga 30 o 31 días**. Los meses se cuentan desde el día de
 * entrada (del 17/08 al 17/09…) o, si se entra el último día de un mes, de fin
 * de mes a fin de mes (del 30/11 al 31/12, al 31/01…). Un mes que cae entre dos
 * temporadas va noche a noche, cada una a su precio ÷ 30 (del 17/09 al 17/10 del
 * 402: 14 noches de verano y 16 de invierno), y los días que sobran al final,
 * igual. Antes cada noche valía el precio ÷ 30, y un mes de 31 días salía a 31
 * noches: la agencia los cobra como un mes y salían descuadres de una noche.
 */
export function porMesesCompletos(entrada: string, salida: string, tablaDe: (dia: string) => PriceEntry | null): MesTarifa[] | null {
  const finDeMes = (x: string) => addDays(x, 1).endsWith('-01')
  const siguiente = (x: string) => finDeMes(x) ? addDays(mesDespues(addDays(x, 1)), -1) : mesDespues(x)
  const porNoches = (a: string, b: string) => {
    let s = 0, n = 0
    for (let x = a; x < b; x = addDays(x, 1), n++) {
      const e = tablaDe(x)
      if (!e) return null
      s += Number(e.price1month) / 30
    }
    return { importe: Math.round(s * 100) / 100, noches: n }
  }
  const meses: MesTarifa[] = []
  let ini = entrada
  for (let i = 0; i < 60 && siguiente(ini) <= salida; i++) {
    const fin = siguiente(ini)
    const e = tablaDe(ini)
    if (!e) return null
    let mismo = true
    for (let x = ini; x < fin && mismo; x = addDays(x, 1)) if (tablaDe(x)?.id !== e.id) mismo = false
    const n = porNoches(ini, fin)
    if (!n) return null
    meses.push(mismo
      ? { desde: ini, hasta: fin, noches: n.noches, importe: Number(e.price1month) || 0, completo: true, entry: e }
      : { desde: ini, hasta: fin, noches: n.noches, importe: n.importe, completo: false })
    ini = fin
  }
  if (ini < salida) {
    const n = porNoches(ini, salida)
    if (!n) return null
    meses.push({ desde: ini, hasta: salida, noches: n.noches, importe: n.importe, completo: false })
  }
  return meses.length ? meses : null
}

/** Pisos cuyo precio no sale de la tarifa de la casa: el Arenal lo pone SOC por Airbnb. */
export const PRECIO_DE_FUERA = ['AP2B']

/**
 * La tarifa que toca aplicar a una estancia: busca en la lista de precios la
 * del tipo de apartamento y la temporada de la fecha de entrada, y prorratea.
 * Devuelve null si no hay precios cargados para ese año.
 *
 * **La tarifa de oferta manda.** Si hay una para el mes de entrada y ese tipo
 * de apartamento, se aplica esa y no la general: para eso se crea. Es lo que
 * decidió el propietario —«si hay oferta para un mes, siempre la oferta»— y
 * recoge lo que ya se hacía a mano, como ofrecer octubre al precio del año
 * anterior. El mes que manda es el de **entrada**, igual que la temporada.
 */
export function buscaTarifa(
  prices: PriceEntry[], apartmentId: string, checkIn: string, nochesReales: number,
  offerPrices: OfferPrice[] = [],
): TarifaEstancia | null {
  if (!apartmentId || !checkIn || !(nochesReales > 0)) return null
  // REGLA de Luis (09/12/2026): el Arenal no se rige por las tarifas de la casa
  // ni por sus ofertas, ni está en Precios. Su precio lo pone SOC por Airbnb.
  if (PRECIO_DE_FUERA.includes(apartmentId)) return null
  const entrada = diaLocal(checkIn)
  if (Number.isNaN(entrada.getTime())) return null
  const nights = nochesDeCobro(checkIn, nochesReales)
  const mesJusto = nights !== nochesReales
  const season = getSeason(entrada)
  const aptType = getApartmentType(apartmentId)
  const year = entrada.getFullYear()

  const mes = entrada.getMonth() + 1
  for (const o of offerPrices) {
    if (o.year !== year || o.month !== mes) continue
    const suya = tarifaDeOferta(o, apartmentId)
    if (!suya) continue
    const comoGeneral = comoTarifa(o, suya, season, year, aptType)
    const p = precioPorNoches(comoGeneral, nights)
    return {
      entry: comoGeneral, oferta: o, ...p, mesJusto,
      partes: [{ entry: comoGeneral, noches: nights, precioTramo: p.precioTramo, base: p.base }],
    }
  }

  // Manda la tabla del año que le toca a la entrada (anioDeTarifa: de octubre a
  // diciembre, la de invierno del año siguiente); la del año después solo si esa
  // aún no existe. Antes valía la primera que apareciera en la lista, así que una
  // estancia de enero de 2026 podía calcularse con la de 2027 (Luis, 06/11/2026);
  // y del 06/11 al 17/11/2026 noviembre y diciembre cogían el invierno pasado.
  const tablaDe = (dia: Date | string) => {
    const anio = anioDeTarifa(dia)
    return tarifaDelAnio(prices, aptType, getSeason(dia), anio)
      ?? tarifaDelAnio(prices, aptType, getSeason(dia), anio + 1)
  }
  const entry = tablaDe(entrada)
  if (!entry) return null
  const tramo = precioPorNoches(entry, nights)

  // Noche a noche: cada una con la tabla de su temporada. Si la de la temporada
  // siguiente aún no existe, se sigue con la que había.
  const noches: { entry: PriceEntry; n: number }[] = []
  for (let i = 0, dia = isoDia(entrada); i < nights; i++, dia = addDays(dia, 1)) {
    const ultima = noches[noches.length - 1]
    const suya = tablaDe(dia) ?? ultima?.entry ?? entry
    if (ultima?.entry.id === suya.id) ultima.n++
    else noches.push({ entry: suya, n: 1 })
  }
  const partes = noches.map(x => {
    const precioTramo = precioDelTramo(x.entry, tramo.tramo)
    return { entry: x.entry, noches: x.n, precioTramo, base: Math.round(precioTramo / tramo.diasTramo * x.n * 100) / 100 }
  })

  // Un mes o más: por meses completos (porMesesCompletos). Cada parte (temporada)
  // se queda con lo que le toca, para que el reparto por meses siga cuadrando.
  if (tramo.tramo === '1mes') {
    const inicio = isoDia(entrada)
    const meses = porMesesCompletos(inicio, addDays(inicio, nochesReales), d => tablaDe(d) ?? null)
    if (meses) {
      const deParte = new Map<string, number>()
      const suma = (id: string, v: number) => deParte.set(id, (deParte.get(id) ?? 0) + v)
      for (const m of meses) {
        if (m.completo && m.entry) { suma(m.entry.id, m.importe); continue }
        for (let x = m.desde; x < m.hasta; x = addDays(x, 1)) {
          const e = tablaDe(x)
          if (e) suma(e.id, Number(e.price1month) / 30)
        }
      }
      // Las noches de cada parte, ahora con todas las reales (31 en un mes justo).
      const nochesDe = new Map<string, number>()
      for (let x = inicio; x < addDays(inicio, nochesReales); x = addDays(x, 1)) {
        const e = tablaDe(x)
        if (e) nochesDe.set(e.id, (nochesDe.get(e.id) ?? 0) + 1)
      }
      const total = Math.round(meses.reduce((t, m) => t + m.importe, 0) * 100) / 100
      const conMeses = partes.map(p => ({ ...p, noches: nochesDe.get(p.entry.id) ?? p.noches, base: Math.round((deParte.get(p.entry.id) ?? 0) * 100) / 100 }))
      // Que las partes sumen exactamente el total (el redondeo, a la última).
      const dif = Math.round((total - conMeses.reduce((t, p) => t + p.base, 0)) * 100) / 100
      if (conMeses.length && dif) conMeses[conMeses.length - 1].base = Math.round((conMeses[conMeses.length - 1].base + dif) * 100) / 100
      return { entry, ...tramo, partes: conMeses, mesJusto, meses, base: total }
    }
  }
  return {
    entry, ...tramo, partes, mesJusto,
    base: partes.length > 1 ? Math.round(partes.reduce((t, x) => t + x.base, 0) * 100) / 100 : tramo.base,
  }
}

/** La tabla general de ese tipo, temporada y año, sin más. */
export function tarifaDelAnio(prices: PriceEntry[], aptType: ApartmentType, season: Season, year: number) {
  return prices.find(p => p.apartmentType === aptType && p.season === season && p.year === year)
}

/**
 * Los precios que una oferta le pone a un apartamento concreto, o null si esa
 * oferta no va con él.
 *
 * Entiende los dos formatos: el de ahora —apartamentos marcados y un juego de
 * precios por tipo— y el de antes, una oferta por tipo de apartamento con los
 * precios sueltos. Las ofertas viejas no se migran al vuelo: se leen tal cual.
 */
export function tarifaDeOferta(o: OfferPrice, apartmentId: string): OfferTarifa | null {
  const tipo = getApartmentType(apartmentId)
  if (o.apartments) {
    if (!o.apartments.includes(apartmentId)) return null
    return o.byType?.[tipo] ?? null
  }
  // Formato antiguo: valía para todos los apartamentos de su tipo.
  if (o.apartmentType !== tipo) return null
  return {
    price1week: o.price1week ?? 0, price2weeks: o.price2weeks ?? 0,
    price3weeks: o.price3weeks ?? 0, price1month: o.price1month ?? 0,
    cleaningFee: o.cleaningFee ?? 0,
  }
}

/** Una oferta vista como tarifa, para que el resto del código no note nada. */
function comoTarifa(
  o: OfferPrice, t: OfferTarifa, season: Season, year: number, apartmentType: ApartmentType,
): PriceEntry {
  return { id: o.id, year, season, apartmentType, ...t }
}

export const TRAMO_LABEL: Record<Tramo, string> = {
  '1semana': '1 semana', '2semanas': '2 semanas', '3semanas': '3 semanas', '1mes': '1 mes',
}

/**
 * La cuenta del alojamiento, una línea por temporada: «970,00 € ÷ 30 días × 12
 * noches = 388,00 €». Con dos temporadas, cada línea dice cuál es.
 */
export function cuentaPorPartes(t: TarifaEstancia): string[] {
  if (t.meses) return cuentaPorMeses(t.meses)
  return t.partes.map(x =>
    (t.partes.length > 1 ? `${nombreTemporada(x.entry.season, x.entry.year)}: ` : '')
    + `${eur(x.precioTramo)} ÷ ${t.diasTramo} días × ${x.noches} noches = ${eur(x.base)}`
    + (t.mesJusto ? ' (un mes justo: 31 noches se cobran como 30)' : ''))
}

const eur = (n: number) =>
  `${num(Number.isFinite(n) ? n : 0, 2)} €`

/** «17/08 al 17/09: mes de Verano 2026 = 1.395,00 €», «17/12 al 21/12: 4 noches ÷ 30 = 239,33 €». */
export function cuentaPorMeses(meses: MesTarifa[]): string[] {
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
  return meses.map(m => `${dm(m.desde)} al ${dm(m.hasta)}: `
    + (m.completo && m.entry
      ? `mes de ${nombreTemporada(m.entry.season, m.entry.year)} = ${eur(m.importe)}`
      : `${m.noches} noches, cada una a su temporada ÷ 30 = ${eur(m.importe)}`))
}

/**
 * Explica en texto llano de dónde sale el total de una reserva, paso a paso.
 * Es solo informativo —no interviene en ningún cálculo—, pero deja por escrito
 * qué tarifa y qué cuentas se aplicaron, que es lo que hace falta el día que
 * los precios cambien y haya que entender una reserva antigua.
 */
export function lineasPrecio(p: {
  nights: number
  basePrice: number
  cleaningFee: number
  discountPct: number
  /** El precio base sale de la tarifa, no se ha puesto a mano. */
  deTarifa?: boolean
  pactado?: boolean
}): string[] {
  const base = Number.isFinite(p.basePrice) ? p.basePrice : 0
  const limpieza = Number.isFinite(p.cleaningFee) ? p.cleaningFee : 0
  const dto = Number.isFinite(p.discountPct) ? p.discountPct : 0
  const conDto = Math.round(base * (1 - dto / 100) * 100) / 100
  const lineas: string[] = []

  if (p.deTarifa) {
    // La cuenta de la tarifa ya va justo debajo del precio base, con su enlace.
    lineas.push(`Precio base, según la tarifa: ${eur(base)}`)
  } else if (p.pactado) {
    lineas.push(`Precio pactado a mano, sin aplicar la tarifa por tramos: ${eur(base)}`)
  } else {
    lineas.push(`Precio base: ${eur(base)}`)
  }

  if (dto > 0) lineas.push(`Descuento del ${dto} %: ${eur(base)} − ${eur(base - conDto)} = ${eur(conDto)}`)
  lineas.push(`Limpieza: ${eur(conDto)} + ${eur(limpieza)} = ${eur(conDto + limpieza)}`)

  return lineas
}

/**
 * Las cuentas de los canales.
 *
 * Con `pacto` (acuerdo con Real Estate, Luis 02/12/2026, en vigor con la
 * limpieza a 50 € desde el 18/11/2026): web = (base + limpieza) × 1,30 —las
 * dos comisiones del 15 % van sobre base + limpieza y la limpieza va dentro
 * de la web—, sin IGIC. Ejemplo: (595 + 50) × 1,30 = 838,50 €.
 *
 * Sin `pacto` (lo de antes): las comisiones solo sobre la base y la web sin la
 * limpieza, que se cobraba aparte.
 */
export function calcPrices(basePrice: number, cleaning = CLEANING_FEE, pacto = false): PriceCalculation {
  const totalOwner = basePrice + cleaning
  const sobre = pacto ? basePrice + cleaning : basePrice
  const commission = Math.round(sobre * CHANNEL_FEE * 100) / 100
  const webPrice = Math.round((sobre + commission * 2) * 100) / 100

  return {
    basePrice,
    cleaningFee: cleaning,
    totalOwner,
    realEstate: commission,
    booking: commission,
    webPrice,
    webConLimpieza: pacto,
    discount10: Math.round(basePrice * (1 - DISCOUNT_DIRECT) * 100) / 100,
  }
}

/** Descuento por pago en efectivo, sobre el precio sin la limpieza. Se aplica dure lo que dure la estancia. */
export const DTO_EFECTIVO = 10

export function calcTotal(basePrice: number, cleaningFee: number, discountPct: number): number {
  return Math.round((basePrice * (1 - discountPct / 100) + cleaningFee) * 100) / 100
}

export function calcIGIC(amount: number, rate = 0.07): number {
  return Math.round(amount * rate * 100) / 100
}

export const DEFAULT_PRICES_2026: Omit<PriceEntry, 'id'>[] = [
  // VERANO 2026 - 1BR (104, 105)
  {
    year: 2026, season: 'VERANO', apartmentType: '1BR',
    price1week: 330, price2weeks: 545, price3weeks: 685, price1month: 970, cleaningFee: 40,
  },
  // VERANO 2026 - 2BR (106, 203, 204)
  {
    year: 2026, season: 'VERANO', apartmentType: '2BR',
    price1week: 415, price2weeks: 540, price3weeks: 835, price1month: 995, cleaningFee: 40,
  },
  // VERANO 2026 - ÁTICO 402
  {
    year: 2026, season: 'VERANO', apartmentType: '2BR_ATICO',
    price1week: 595, price2weeks: 995, price3weeks: 1375, price1month: 1395, cleaningFee: 40,
  },
  // VERANO 2026 - PISO-3
  {
    year: 2026, season: 'VERANO', apartmentType: '3BR',
    price1week: 795, price2weeks: 995, price3weeks: 1200, price1month: 1400, cleaningFee: 40,
  },
  // INVIERNO 2026/27 - 1BR
  {
    year: 2027, season: 'INVIERNO', apartmentType: '1BR',
    price1week: 595, price2weeks: 795, price3weeks: 1200, price1month: 1485, cleaningFee: 40,
  },
  // INVIERNO 2026/27 - 2BR
  {
    year: 2027, season: 'INVIERNO', apartmentType: '2BR',
    price1week: 695, price2weeks: 895, price3weeks: 1350, price1month: 1650, cleaningFee: 40,
  },
  // INVIERNO 2026/27 - ÁTICO 402
  {
    year: 2027, season: 'INVIERNO', apartmentType: '2BR_ATICO',
    price1week: 850, price2weeks: 1265, price3weeks: 1675, price1month: 1795, cleaningFee: 40,
  },
  // INVIERNO 2026/27 - PISO-3
  {
    year: 2027, season: 'INVIERNO', apartmentType: '3BR',
    price1week: 995, price2weeks: 1210, price3weeks: 1375, price1month: 1980, cleaningFee: 40,
  },
  // VERANO 2025 - 1BR (historical)
  {
    year: 2025, season: 'VERANO', apartmentType: '1BR',
    price1week: 300, price2weeks: 495, price3weeks: 625, price1month: 885, cleaningFee: 40,
  },
  // VERANO 2025 - 2BR
  {
    year: 2025, season: 'VERANO', apartmentType: '2BR',
    price1week: 380, price2weeks: 495, price3weeks: 760, price1month: 950, cleaningFee: 40,
  },
  // VERANO 2025 - ÁTICO
  {
    year: 2025, season: 'VERANO', apartmentType: '2BR_ATICO',
    price1week: 550, price2weeks: 935, price3weeks: 1275, price1month: 1320, cleaningFee: 40,
  },
  // VERANO 2025 - PISO-3
  {
    year: 2025, season: 'VERANO', apartmentType: '3BR',
    price1week: 725, price2weeks: 910, price3weeks: 1100, price1month: 1335, cleaningFee: 40,
  },
  // INVIERNO 2024/25 - 1BR
  {
    year: 2025, season: 'INVIERNO', apartmentType: '1BR',
    price1week: 550, price2weeks: 760, price3weeks: 1100, price1month: 1350, cleaningFee: 40,
  },
  // INVIERNO 2024/25 - 2BR
  {
    year: 2025, season: 'INVIERNO', apartmentType: '2BR',
    price1week: 650, price2weeks: 830, price3weeks: 1235, price1month: 1500, cleaningFee: 40,
  },
  // INVIERNO 2024/25 - ÁTICO
  {
    year: 2025, season: 'INVIERNO', apartmentType: '2BR_ATICO',
    price1week: 785, price2weeks: 1150, price3weeks: 1525, price1month: 1635, cleaningFee: 40,
  },
  // INVIERNO 2024/25 - PISO-3
  {
    year: 2025, season: 'INVIERNO', apartmentType: '3BR',
    price1week: 915, price2weeks: 1100, price3weeks: 1250, price1month: 1800, cleaningFee: 40,
  },
]
