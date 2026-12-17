import type { Payment, Reservation } from '../types'
import { EJERCICIO_APP } from './cuentas'
import { formatDate, getNights } from './dateUtils'
import { num } from './formato'

/**
 * La revisión automática (Luis, 02/12/2026: «¿habrá más errores? ¿tengo que
 * estar revisando continuamente?»): repasa todas las reservas y cobros cada
 * vez que se entra y dice solo lo que no puede ser.
 *
 * Son errores de apunte, no de dinero: lo que falta por cobrar está en
 * Reclamaciones y lo que no sale de la tarifa, en los avisos del Dashboard.
 * Avisa de lo que toca {EJERCICIO_APP} en adelante: lo anterior vino del Excel
 * con importes estimados y no acabaría nunca.
 */
export interface Hallazgo {
  /** Qué se miró: es lo que se apunta en `revisado` al darlo por bueno. */
  clave: string
  apartmentId: string
  texto: string
  /** Dónde se apunta el «Está bien»: en la reserva o en el cobro. */
  reserva?: Reservation
  cobro?: Payment
  /** La reserva que se abre con «Ver», si hay. */
  abrir?: Reservation
}

/** Margen entre la fecha que lleva el asiento y la del cobro. */
const DIAS_ASIENTO = 20
const eur = (n: number) => `${num(n, 2)} €`
const tramo = (r: Reservation) => `${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`
/** «070425104» → 2025-04-07, la fecha que lleva delante. Los «AL106 05/11-21/11» no la llevan. */
function fechaDeAsiento(asiento: string | undefined): string | null {
  const m = /^(\d{2})\/?(\d{2})\/?(\d{2})(?!\d{0,1}$)/.exec(asiento?.trim() ?? '')
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 31 || Number(m[2]) < 1 || Number(m[2]) > 12) return null
  return `20${m[3]}-${m[2]}-${m[1]}`
}

export function revision(reservations: Reservation[], payments: Payment[], hoy: string): Hallazgo[] {
  const desde = `${EJERCICIO_APP}-01-01`
  const lista: Hallazgo[] = []
  const porId = new Map(reservations.map(r => [r.id, r]))
  const vivas = reservations.filter(r => r.status !== 'cancelada' && r.checkOut.slice(0, 10) > desde)

  for (const r of vivas) {
    const pon = (clave: string, texto: string) =>
      lista.push({ clave, apartmentId: r.apartmentId, texto: `${tramo(r)}: ${texto}`, reserva: r, abrir: r })
    const noches = getNights(r.checkIn, r.checkOut)
    if (noches !== r.nights) pon('noches', `tiene ${r.nights} noches y por las fechas son ${noches}.`)
    // Con el pago en efectivo se descuenta el 10 % de la estancia (descuentoEfectivo): no es un error.
    const suma = (r.basePrice || 0) * (1 - (Number(r.discountPct) || 0) / 100) + (Number(r.cleaningFee) || 0)
      - (Number(r.descuentoEfectivo) || 0)
    if (Math.abs(suma - r.total) > 1) pon('suma', `precio base y limpieza dan ${eur(suma)} y el importe es ${eur(r.total)}.`)
  }

  // Estancias que se pisan: las de hoy en adelante ya avisan en rojo (lib/solapes.ts).
  for (const a of vivas) {
    for (const b of vivas) {
      if (a === b || a.apartmentId !== b.apartmentId) continue
      if (a.checkIn >= b.checkOut || b.checkIn >= a.checkOut) continue
      if (a.checkOut > hoy && b.checkOut > hoy) continue
      if (a.nights < b.nights || (a.nights === b.nights && a.id > b.id)) continue
      lista.push({
        clave: `pisa:${a.id}`, apartmentId: a.apartmentId, reserva: b, abrir: b,
        texto: `${tramo(b)} se pisa con la del ${tramo(a)}: ¿es la misma estancia?`,
      })
    }
  }
  // La copia cortada el 31 de diciembre acaba justo antes: también cuenta.
  for (const b of reservations) {
    if (b.status === 'cancelada' || b.checkOut.slice(0, 10) !== `${EJERCICIO_APP - 1}-12-31`) continue
    const a = vivas.find(x => x.apartmentId === b.apartmentId && x.checkIn < b.checkOut && x.checkOut > b.checkIn)
    if (a) {
      lista.push({
        clave: `pisa:${a.id}`, apartmentId: b.apartmentId, reserva: b, abrir: b,
        texto: `${tramo(b)} se pisa con la del ${tramo(a)}: parece la misma, cortada el 31 de diciembre.`,
      })
    }
  }

  const cobrados = payments.filter(p => p.received)
  const porAsiento = new Map<string, Payment[]>()
  for (const p of cobrados) {
    const asiento = p.entryNumber?.trim()
    if (!asiento) continue
    const k = `${p.apartmentId ?? porId.get(p.reservationId)?.apartmentId}|${asiento}|${p.amount.toFixed(2)}`
    porAsiento.set(k, [...(porAsiento.get(k) ?? []), p])
  }
  for (const p of cobrados) {
    const r = p.reservationId ? porId.get(p.reservationId) : undefined
    const fecha = p.paymentDate?.slice(0, 10) ?? ''
    if ((p.mes ?? fecha) < String(EJERCICIO_APP) && fecha < desde) continue
    const apartmentId = p.apartmentId ?? r?.apartmentId ?? ''
    const pon = (clave: string, texto: string) => lista.push({
      clave, apartmentId, cobro: p, abrir: r,
      texto: `cobro de ${eur(p.amount)}${fecha ? ` del ${formatDate(fecha)}` : ''}: ${texto}`,
    })
    if (p.reservationId && !r) pon('huerfano', 'su reserva ya no existe.')
    if (r && p.apartmentId && p.apartmentId !== r.apartmentId) pon('otro-apto', `está en una reserva del ${r.apartmentId}.`)
    if (!fecha) pon('sin-fecha', 'no tiene fecha de ingreso.')
    else if (fecha > hoy) pon('futuro', 'la fecha aún no ha llegado.')
    const gemelo = p.noRepetido ? undefined : porAsiento
      .get(`${p.apartmentId ?? r?.apartmentId}|${p.entryNumber?.trim()}|${p.amount.toFixed(2)}`)
      ?.find(q => q !== p && (q.paymentDate ?? '') <= fecha && (q.paymentDate !== p.paymentDate || q.id < p.id))
    if (gemelo) {
      // Dónde está el otro (Luis, 08/12/2026: «solo veo uno, ¿dónde está el otro?»): si
      // cuelga de una reserva anulada, borrada o de ninguna, no sale en Cobros ni en el cuadre.
      const suReserva = gemelo.reservationId ? porId.get(gemelo.reservationId) : undefined
      const donde = !gemelo.reservationId ? 'sin reserva'
        : !suReserva ? 'de una reserva que ya no existe'
        : `de la reserva del ${formatDate(suReserva.checkIn)} al ${formatDate(suReserva.checkOut)}`
          + (suReserva.status === 'cancelada' ? ', anulada' : '')
      pon('mismo-asiento', `mismo asiento (${p.entryNumber}) e importe que otro`
        + `${gemelo.paymentDate ? ` del ${formatDate(gemelo.paymentDate)}` : ''} (${donde}): ¿repetido?`)
      continue
    }
    const suya = fechaDeAsiento(p.entryNumber)
    if (suya && fecha && fecha <= hoy && Math.abs(getNights(suya, fecha)) > DIAS_ASIENTO) {
      pon('fecha-asiento', `el asiento (${p.entryNumber}) dice ${formatDate(suya)}.`)
    }
  }

  const visto = (h: Hallazgo) => (h.cobro ?? h.reserva)?.revisado?.includes(h.clave)
  return lista.filter(h => !visto(h)).sort((a, b) => a.apartmentId.localeCompare(b.apartmentId))
}
