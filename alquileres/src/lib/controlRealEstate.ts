import type { Payment, Reservation } from '../types'
import { COMISION } from './cuentas'
import { mesContable } from './mesContable'
import { nombreDe } from './huesped'
import { ordenDeApartamento } from './apartamentos'
import { ARENAL } from './controlArenal'
import { nochesEnMes } from './devengo'
import { hayPacto, limpiezaDe } from './limpieza'

/**
 * Control de Real Estate (Luis, 02/12/2026: «lo mismo con Reale State»): cada
 * estancia de los apartamentos que lleva la agencia, con lo que se queda por
 * el camino y lo que llega.
 *
 * La agencia no manda un informe como el de SOC: lo que llega es nuestra
 * tarifa (base + limpieza) y las comisiones van por encima. Por eso el precio
 * web y las comisiones son los de Precios (base + 15 % inmobiliaria + 15 %
 * reserva, `calcPrices`): orientativos, no lo que pagó de verdad el huésped.
 * Las reservas metidas desde el 18/11/2026 llevan el pacto con Real Estate:
 * las comisiones van sobre base + limpieza, web = (base + limpieza) × 1,30.
 *
 * El año es el **contable**, el de Cobros: cada cobro cuenta en su mes, así que
 * una estancia que cruza de año reparte su dinero entre los dos y ningún euro
 * cuenta dos veces. Lo que falta por cobrar cuenta en el año de la salida.
 */

export interface FilaRealEstate {
  id: string
  apartmentId: string
  huesped: string
  checkIn: string
  checkOut: string
  /** Las noches que caen en el año, no las de toda la estancia. */
  noches: number
  /** Orientativo: neto + las dos comisiones. */
  web: number
  comInmobiliaria: number
  comReserva: number
  transferencia: number
  efectivo: number
  pendiente: number
  /** Lo que llega ese año: transferencia + efectivo + pendiente. */
  neto: number
  /** Entró el año anterior o sale el siguiente: aquí va solo la parte de este. */
  cruza?: 'viene' | 'sigue'
  /** Lo que queda por cobrar y cuenta en el año siguiente. */
  pendienteOtroAnio: number
  /** Cobrado por encima del importe de la reserva: hay que revisarlo. */
  deMas: number
}

const redondea = (n: number) => Math.round(n * 100) / 100
const MESES = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']
const suma = (l: Payment[]) => redondea(l.reduce((s, p) => s + p.amount, 0))

export function filasRealEstate(
  reservations: Reservation[], payments: Payment[], anio: number,
): FilaRealEstate[] {
  const cobros = new Map<string, Payment[]>()
  for (const p of payments) {
    if (!p.received || !p.amount) continue
    cobros.set(p.reservationId, [...(cobros.get(p.reservationId) ?? []), p])
  }

  const filas: FilaRealEstate[] = []
  for (const r of reservations) {
    if (r.apartmentId === ARENAL || r.status === 'cancelada') continue
    if (r.channel !== 'inmobiliaria' && r.channel !== 'booking') continue
    const entra = Number(r.checkIn.slice(0, 4))
    const sale = Number(r.checkOut.slice(0, 4))

    const suyos = cobros.get(r.id) ?? []
    const delAnio = suyos.filter(p => Number(mesContable(p, r)?.slice(0, 4)) === anio)
    if (entra !== anio && sale !== anio && delAnio.length === 0) continue

    const cobrado = suma(suyos)
    const falta = redondea(Math.max(0, r.total - cobrado))
    const efectivo = suma(delAnio.filter(p => p.paymentMethod === 'efectivo'))
    const transferencia = suma(delAnio.filter(p => p.paymentMethod !== 'efectivo'))
    const pendiente = sale === anio ? falta : 0
    const neto = redondea(efectivo + transferencia + pendiente)
    // Estancia del año anterior que ya se cobró entera entonces: no es de este.
    if (neto === 0 && entra !== anio) continue

    // Antes del pacto, la comisión va sobre la base, nunca sobre la limpieza;
    // con el pacto (reservas desde el 18/11/2026), sobre base + limpieza. Y si
    // la estancia cruza de año, en la parte que toca a este.
    const base = hayPacto(r.createdAt ?? '')
      ? neto
      : r.total > 0 ? neto * Math.max(0, r.total - limpiezaDe(r.apartmentId, r.cleaningFee)) / r.total : 0
    const comision = redondea(base * COMISION)
    filas.push({
      id: r.id, apartmentId: r.apartmentId, huesped: nombreDe(r),
      checkIn: r.checkIn, checkOut: r.checkOut, noches: MESES.reduce((s, m) => s + nochesEnMes(r, `${anio}-${m}`), 0),
      web: redondea(neto + comision * 2), comInmobiliaria: comision, comReserva: comision,
      transferencia, efectivo, pendiente, neto,
      cruza: entra < anio ? 'viene' : sale > anio ? 'sigue' : undefined,
      pendienteOtroAnio: sale > anio ? falta : 0,
      deMas: redondea(Math.max(0, cobrado - r.total)),
    })
  }
  return filas.sort((a, b) =>
    ordenDeApartamento(a.apartmentId) - ordenDeApartamento(b.apartmentId) || a.checkIn.localeCompare(b.checkIn))
}

export function totalesRealEstate(filas: FilaRealEstate[]) {
  const s = (k: 'noches' | 'web' | 'comInmobiliaria' | 'comReserva' | 'transferencia' | 'efectivo' | 'pendiente' | 'neto') =>
    redondea(filas.reduce((t, f) => t + f[k], 0))
  return {
    estancias: filas.length, noches: s('noches'), web: s('web'),
    comInmobiliaria: s('comInmobiliaria'), comReserva: s('comReserva'),
    transferencia: s('transferencia'), efectivo: s('efectivo'), pendiente: s('pendiente'), neto: s('neto'),
  }
}
