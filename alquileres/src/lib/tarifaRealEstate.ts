import type { ApartmentType, OfferPrice, PriceEntry, Season } from '../types'
import { calcPrices, getApartmentType, tarifaDeOferta } from './priceCalc'
import { MONTH_NAMES_ES } from './dateUtils'
import { limpiezaDeTabla, pactoEnTarifa } from './limpieza'

/**
 * La lista de precios para Real Estate (Luis, 04/12/2026: «a ser posible igual
 * que el Excel, 2 listas por cara, y las de oferta de igual manera»).
 *
 * Es solo un espejo de la tabla de Precios: no guarda nada, sale de `prices` y
 * `offerPrices`, así que lo que se cambie allí sale aquí. Las cuentas son las de
 * `calcPrices()` —las mismas que la tabla de Precios—, más la última columna del
 * Excel de Luis, «Total € por día incl. limpieza» = (precio + 15 % Real Estate +
 * limpieza) ÷ días. En el Excel, en verano, esa columna sumaba 40 € de más
 * (99,9 en vez de 59,9): aquí va la cuenta buena en las dos temporadas.
 */

export const TIPOS: { tipo: ApartmentType; nombre: string; aptos: string }[] = [
  { tipo: '1BR', nombre: '1 DORMITORIO', aptos: '104 · 105' },
  { tipo: '2BR', nombre: '2 DORMITORIOS', aptos: '106 · 203 · 204' },
  { tipo: '2BR_ATICO', nombre: 'ÁTICO 2 DORMITORIOS', aptos: '402' },
  { tipo: '3BR', nombre: '3 DORMITORIOS', aptos: 'Piso 3' },
]

export interface FilaLista {
  etiqueta: string
  dias: number
  anterior?: number
  actual: number
  limpieza: number
  directo?: boolean
  /** Pacto con Real Estate (desde el 18/11/2026): web = (precio + limpieza) × 1,30. */
  pacto?: boolean
}

export interface TablaTipo {
  tipo: ApartmentType
  nombre: string
  aptos: string
  filas: FilaLista[]
}

export interface BloqueLista {
  clave: string
  /** «PRECIOS DE VERANO 2026», «OFERTA OCTUBRE 2026». */
  titulo: string
  /** La franja de colores del Excel: verde, rosa o naranja. */
  tono: 'verano' | 'invierno' | 'oferta'
  /** «Temporada BAJA (de mayo a septiembre)». */
  subtitulo: string
  /** Cabecera de las dos columnas de precio: «2025» y «2026». */
  colAnterior: string
  colActual: string
  tablas: TablaTipo[]
  /** La tabla lleva el pacto con Real Estate: la limpieza va dentro de la web. */
  pacto: boolean
}

/** «Invierno 2026/27» para la tarifa de invierno del año 2027. */
const inv = (year: number) => `${year - 1}/${String(year).slice(2)}`

function filasDe(actual: PriceEntry | OfferLike, anterior: PriceEntry | OfferLike | undefined, pacto: boolean): FilaLista[] {
  const l = limpiezaDeTabla(actual.cleaningFee, pacto)
  return ([
    { etiqueta: '1 semana', dias: 7, actual: actual.price1week, anterior: anterior?.price1week, limpieza: l },
    { etiqueta: '2 semanas', dias: 14, actual: actual.price2weeks, anterior: anterior?.price2weeks, limpieza: l },
    { etiqueta: '3 semanas', dias: 21, actual: actual.price3weeks, anterior: anterior?.price3weeks, limpieza: l },
    { etiqueta: '1 mes', dias: 30, actual: actual.price1month, anterior: anterior?.price1month, limpieza: l },
    {
      etiqueta: 'Directo +1 mes −10 %', dias: 30, directo: true, limpieza: l,
      actual: actual.price1month * 0.9,
      anterior: anterior ? anterior.price1month * 0.9 : undefined,
    },
  ] as FilaLista[]).map(f => ({ ...f, pacto }))
}

type OfferLike = Pick<PriceEntry, 'price1week' | 'price2weeks' | 'price3weeks' | 'price1month' | 'cleaningFee'>

const busca = (prices: PriceEntry[], year: number, season: Season, tipo: ApartmentType) =>
  prices.find(p => p.year === year && p.season === season && p.apartmentType === tipo)

/** La tarifa general de una temporada, con la del año anterior al lado. */
function bloqueGeneral(prices: PriceEntry[], season: Season, year: number): BloqueLista {
  const tablas: TablaTipo[] = []
  const pacto = pactoEnTarifa(season, year)
  for (const t of TIPOS) {
    const actual = busca(prices, year, season, t.tipo)
    if (!actual) continue
    tablas.push({ ...t, filas: filasDe(actual, busca(prices, year - 1, season, t.tipo), pacto) })
  }
  return season === 'VERANO'
    ? {
      pacto,
      clave: `V${year}`, titulo: `PRECIOS DE VERANO ${year}`, tono: 'verano',
      subtitulo: 'Temporada BAJA (de mayo a septiembre)',
      colAnterior: String(year - 1), colActual: String(year), tablas,
    }
    : {
      pacto,
      clave: `I${year}`, titulo: `PRECIOS DE INVIERNO ${inv(year)}`, tono: 'invierno',
      subtitulo: 'Temporada ALTA (de octubre a abril)',
      colAnterior: inv(year - 1), colActual: inv(year), tablas,
    }
}

/**
 * La tarifa general que la oferta sustituye ese mes, para ponerla al lado: es
 * lo que la agencia tiene que ver, cuánto baja (o sube) respecto de lo normal.
 * Octubre, noviembre y diciembre van con el invierno del año siguiente.
 */
function generalDelMes(prices: PriceEntry[], year: number, month: number, tipo: ApartmentType) {
  const season: Season = month >= 5 && month <= 9 ? 'VERANO' : 'INVIERNO'
  const y = season === 'INVIERNO' && month >= 10 ? year + 1 : year
  return busca(prices, y, season, tipo)
    ?? prices.filter(p => p.season === season && p.apartmentType === tipo && p.year <= y)
      .sort((a, b) => b.year - a.year)[0]
}

function bloqueOferta(o: OfferPrice, prices: PriceEntry[], apartments: { id: string; name: string }[]): BloqueLista {
  const tablas: TablaTipo[] = []
  const pacto = pactoEnTarifa(o.month >= 5 && o.month <= 9 ? 'VERANO' : 'INVIERNO', o.year, o.month)
  for (const t of TIPOS) {
    const suyos = apartments.filter(a => getApartmentType(a.id) === t.tipo && tarifaDeOferta(o, a.id))
    if (suyos.length === 0) continue
    const precios = tarifaDeOferta(o, suyos[0].id)!
    tablas.push({
      ...t,
      aptos: suyos.map(a => a.name.replace(/^(Apartamento|Ático) /, '')).join(' · '),
      filas: filasDe(precios, generalDelMes(prices, o.year, o.month, t.tipo), pacto),
    })
  }
  const mes = MONTH_NAMES_ES[o.month - 1]
  return {
    pacto,
    clave: o.id, titulo: `OFERTA ${mes.toUpperCase()} ${o.year}`, tono: 'oferta',
    subtitulo: `Del 1 al ${new Date(o.year, o.month, 0).getDate()} de ${mes.toLowerCase()} de ${o.year}`
      + (o.label ? ` · ${o.label}` : ''),
    colAnterior: 'General', colActual: 'Oferta', tablas,
  }
}

/** Las ofertas que caen en el verano de N o en el invierno N/N+1, por fecha. */
export function ofertasDelAnio(offerPrices: OfferPrice[], year: number): OfferPrice[] {
  return offerPrices
    .filter(o => (o.year === year && o.month >= 5) || (o.year === year + 1 && o.month <= 4))
    .sort((a, b) => a.year - b.year || a.month - b.month)
}

/** Los años que se pueden sacar: los que tienen tarifa de verano. */
export function aniosLista(prices: PriceEntry[]): number[] {
  return [...new Set(prices.filter(p => p.season === 'VERANO').map(p => p.year))].sort((a, b) => b - a)
}

/**
 * Las hojas, de dos en dos como en el Excel: la primera, verano N e invierno
 * N/N+1; después las ofertas de esos meses, dos por hoja.
 */
export function hojasLista(
  prices: PriceEntry[], offerPrices: OfferPrice[], apartments: { id: string; name: string }[], year: number,
): BloqueLista[][] {
  const bloques = [
    bloqueGeneral(prices, 'VERANO', year),
    bloqueGeneral(prices, 'INVIERNO', year + 1),
    ...ofertasDelAnio(offerPrices, year).map(o => bloqueOferta(o, prices, apartments)),
  ].filter(b => b.tablas.length > 0)
  const hojas: BloqueLista[][] = []
  for (let i = 0; i < bloques.length; i += 2) hojas.push(bloques.slice(i, i + 2))
  return hojas
}

/** Las cuentas de una fila, todas de `calcPrices()` salvo las dos «por día». */
export function cuentasFila(f: FilaLista) {
  const c = calcPrices(f.actual, f.limpieza, !!f.pacto)
  return {
    netoDia: f.actual / f.dias,
    totalPropiedad: c.totalOwner,
    realEstate: c.realEstate,
    booking: c.booking,
    web: c.webPrice,
    totalDia: (f.actual + c.realEstate + f.limpieza) / f.dias,
  }
}
