import { AlertTriangle } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Aviso para revisar el Ático 402 con los papeles (Luis, 08/12/2026: «pásame
 * el aviso al dashboard del 402 para revisar… lo miro en los archivos y lo
 * vemos otro día»). No cambia nada: solo recuerda las dos cosas que quedaron
 * abiertas, con lo que se sabe de cada una.
 *
 *  1. El cobro de la limpieza del pago del 16/10/2026 («AL402 17/10-17/11 +
 *     Limpieza»), apartado sin reserva el 02/12. No es la limpieza del 402: el
 *     pago de agosto ya la trae (mensualidad + limpieza). Falta saber de qué
 *     piso es, o si es una limpieza extra.
 *  2. Lo que falta por cobrar en la estancia: la agencia paga de 17 a 17 y
 *     cobra cada tramo como un mes de 30 días; los dos tramos de 31 noches
 *     (17/08–17/09 y 17/10–17/11) dejan una noche sin pagar cada uno.
 *
 * Se quita con «Revisado» (queda en `revisado` de la reserva) o solo, cuando la
 * estancia queda cuadrada y el cobro deja de estar suelto. Sin importes
 * escritos: el repositorio es público.
 */
const APT = '402'
const ENTRADA = '2026-08-17'
const SALIDA = '2026-12-21'
const FECHA_COBRO = '2026-10-16'
const ASIENTO = 'AL402 17/10-17/11'
const MARCA = 'revisar-402-limpieza-y-noches'

export default function AvisoRevisar402() {
  const { reservations, payments, updateReservation } = useData()
  const r = reservations.find(x => x.apartmentId === APT && x.checkIn === ENTRADA && x.checkOut === SALIDA && x.status !== 'cancelada')
  if (!r || r.revisado?.includes(MARCA)) return null

  // Solo el suelto: la mensualidad de ese día lleva el mismo asiento y está en la reserva.
  const cobro = payments.find(p => p.received && p.paymentDate === FECHA_COBRO && !p.reservationId
    && (p.entryNumber ?? '').trim().toUpperCase().startsWith(ASIENTO.toUpperCase()))
  const suelto = !!cobro
  const unido = false
  const cobrado = payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0)
  const falta = Math.round((r.total - cobrado) * 100) / 100
  if (!suelto && !unido && Math.abs(falta) < 0.01) return null

  function revisado() {
    if (!r || !confirm('¿Dar por revisado el Ático 402? El aviso desaparece; no se cambia ningún importe.')) return
    updateReservation(r.id, { revisado: [...(r.revisado ?? []), MARCA] })
  }

  return (
    <div className="rounded-xl border-2 overflow-hidden mb-6" style={{ borderColor: '#d97706', background: '#fffbeb' }}>
      <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ borderBottom: '1px solid #fcd34d' }}>
        <p className="font-semibold text-sm flex items-center gap-2" style={{ color: '#78350f' }}>
          <AlertTriangle size={18} className="shrink-0" />
          Ático 402 ({formatDate(ENTRADA)} al {formatDate(SALIDA)}): pendiente de revisar con los archivos
        </p>
        {/* Colores escritos a mano: en el ordenador de Luis los de Tailwind no se pintan. */}
        <button type="button" onClick={revisado}
          style={{ background: '#ffffff', color: '#78350f', border: '2px solid #d97706' }}
          className="px-3 py-1.5 rounded-lg text-sm font-bold whitespace-nowrap">
          ✓ Revisado
        </button>
      </div>
      <ol className="px-4 py-3 text-sm space-y-2 list-decimal ml-5" style={{ color: '#451a03' }}>
        {cobro && (
          <li>
            <b>{eur(cobro.amount)} del {formatDate(FECHA_COBRO)}</b> («{cobro.entryNumber}»)
            {suelto ? ', sin reserva. ' : ', unidos a esta reserva. '}
            No son la limpieza del 402: el pago de agosto ya la trae (mensualidad + limpieza).
            {' '}¿De qué piso es esa limpieza, o es una limpieza extra?
          </li>
        )}
        {Math.abs(falta) >= 0.01 && (
          <li>
            Le faltan <b>{eur(falta)}</b>{unido ? ` (${eur(falta + (cobro?.amount ?? 0))} sin contar esos ${eur(cobro?.amount ?? 0)})` : ''}.
            {' '}La agencia paga de 17 a 17 y cobra cada tramo como un mes de 30 días: los tramos
            del 17/08 al 17/09 y del 17/10 al 17/11 tienen 31 noches y dejan <b>una noche sin pagar</b> cada uno.
            {' '}¿Reclamarlas o regularizarlas?
          </li>
        )}
      </ol>
    </div>
  )
}
