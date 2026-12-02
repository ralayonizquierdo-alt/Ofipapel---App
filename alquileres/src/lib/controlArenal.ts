import type { EstanciaAirbnb } from './importarAirbnb'
import type { Payment, Reservation } from '../types'

/**
 * Control del Arenal 2B (Luis, 01/12/2026): cada estancia del año con su
 * desglose —bruto, habitación, limpieza, ajuste, comisión de Airbnb, comisión
 * de SOC + limpieza y neto— para ver cuánto se queda por el camino.
 *
 * El desglose sale del informe anual de SOC guardado en Asesoría. Lo que no
 * está en el informe (estancias que entraron después, como Steffen o Lele)
 * sale de la reserva de la app, solo con su neto. Lo que está en el informe
 * pero no cuenta —anulado en la app o que no existe en ella, como Erna, que
 * canceló y cuyo hueco ocuparon otras dos reservas— se enseña tachado y no
 * suma.
 */

export const ARENAL = 'AP2B'

export interface FilaArenal {
  huesped: string
  checkIn: string
  checkOut: string
  noches: number
  efectivo: boolean
  bruto?: number
  habitacion?: number
  limpieza?: number
  ajuste?: number
  comisionAirbnb?: number
  comisionSoc?: number
  neto: number
  /** De dónde sale: el informe de SOC o solo la reserva de la app. */
  origen: 'informe' | 'app'
  /** Si no suma, por qué. */
  fuera?: string
}

const redondea = (n: number) => Math.round(n * 100) / 100

export function filasArenal(
  estancias: EstanciaAirbnb[], reservations: Reservation[], anio: number, payments: Payment[],
): FilaArenal[] {
  // Cómo llegó el dinero: si ya hay cobro en la app, manda el cobro; si no, lo
  // que diga el informe de SOC.
  const enEfectivo = (r: Reservation | undefined, segunInforme: boolean) => {
    const cobros = r ? payments.filter(p => p.reservationId === r.id && p.received && p.amount) : []
    return cobros.length ? cobros.every(p => p.paymentMethod === 'efectivo') : segunInforme
  }
  const delArenal = reservations.filter(r => r.apartmentId === ARENAL)
  const mismas = (r: Reservation, e: { checkIn: string; checkOut: string }) =>
    r.checkIn === e.checkIn && r.checkOut === e.checkOut
  const usadas = new Set<string>()

  const filas: FilaArenal[] = estancias.map(e => {
    const r = delArenal.find(x => mismas(x, e))
    if (r) usadas.add(r.id)
    const fuera = !r ? 'no está en la app (¿anulada?)'
      : r.status === 'cancelada' ? 'anulada en la app' : undefined
    return {
      huesped: e.huesped, checkIn: e.checkIn, checkOut: e.checkOut, noches: e.noches,
      efectivo: enEfectivo(r, e.enEfectivo),
      bruto: e.bruto,
      limpieza: e.limpiezaHuesped,
      habitacion: e.bruto !== undefined && e.limpiezaHuesped !== undefined
        ? redondea(e.bruto - e.limpiezaHuesped) : undefined,
      ajuste: e.ajuste,
      comisionAirbnb: e.comisionAirbnb,
      comisionSoc: e.comisionGestor,
      neto: e.neto,
      origen: 'informe',
      fuera,
    }
  })

  // Lo de la app que el informe no trae: estancias del Arenal que empiezan ese
  // año, no anuladas y sin pareja en el informe.
  for (const r of delArenal) {
    if (usadas.has(r.id) || r.status === 'cancelada' || Number(r.checkIn.slice(0, 4)) !== anio) continue
    if (estancias.some(e => mismas(r, e))) continue
    filas.push({
      huesped: (r.guestName ?? '').replace(/\s*\(\d+\s*personas?\)\s*$/i, '') || '—',
      checkIn: r.checkIn, checkOut: r.checkOut, noches: r.nights, efectivo: enEfectivo(r, false),
      neto: r.total, origen: 'app',
    })
  }
  return filas.sort((a, b) => a.checkIn.localeCompare(b.checkIn))
}

export interface TotalesArenal {
  estancias: number
  noches: number
  bruto: number
  habitacion: number
  limpieza: number
  ajuste: number
  comisionAirbnb: number
  comisionSoc: number
  neto: number
  /** Neto de las estancias que tienen desglose: con él se comparan los %. */
  netoConDesglose: number
  /** Neto de las que solo tienen el neto (fuera del informe). */
  netoSinDesglose: number
  /** Parte del neto que llega en efectivo; el resto, por transferencia. */
  netoEfectivo: number
}

export function totalesArenal(filas: FilaArenal[]): TotalesArenal {
  const cuentan = filas.filter(f => !f.fuera)
  const s = (k: keyof FilaArenal) => redondea(cuentan.reduce((t, f) => t + (Number(f[k]) || 0), 0))
  const conDesglose = cuentan.filter(f => f.bruto !== undefined)
  return {
    estancias: cuentan.length,
    noches: cuentan.reduce((t, f) => t + f.noches, 0),
    bruto: s('bruto'), habitacion: s('habitacion'), limpieza: s('limpieza'), ajuste: s('ajuste'),
    comisionAirbnb: s('comisionAirbnb'), comisionSoc: s('comisionSoc'), neto: s('neto'),
    netoConDesglose: redondea(conDesglose.reduce((t, f) => t + f.neto, 0)),
    netoSinDesglose: redondea(cuentan.filter(f => f.bruto === undefined).reduce((t, f) => t + f.neto, 0)),
    netoEfectivo: redondea(cuentan.filter(f => f.efectivo).reduce((t, f) => t + f.neto, 0)),
  }
}

/** El IRPF se pone en porcentaje o directamente en importe (Luis, 02/12/2026). */
export type ModoIrpf = '%' | '€'

export interface ImpuestosGestora {
  neto: number
  igic: number
  gastos: number
  baseIrpf: number
  irpf: number
  ganancia: number
}

/**
 * Lo que de verdad queda. IGIC al 7 % sobre lo cobrado, como el resto de la
 * app (lib/cuentas.ts); los gastos, lo deducible de la pantalla de Gastos; y el
 * IRPF, al tipo que ponga Luis sobre lo que queda o el importe que escriba.
 */
export function impuestosGestora(
  netoSinRedondear: number, gastosDeducibles: number, modo: ModoIrpf, valorIrpf: number,
): ImpuestosGestora {
  const neto = redondea(netoSinRedondear)
  const igic = redondea(neto * 0.07)
  const baseIrpf = redondea(Math.max(0, neto - igic - gastosDeducibles))
  const irpf = redondea(modo === '%' ? baseIrpf * (valorIrpf || 0) / 100 : valorIrpf || 0)
  return {
    neto, igic, gastos: redondea(gastosDeducibles), baseIrpf, irpf,
    ganancia: redondea(neto - igic - gastosDeducibles - irpf),
  }
}
