import { useState } from 'react'
import { useData } from '../contexts/DataContext'
import { estanciasDeLaAgencia } from '../lib/cobrosSinReserva'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Payment, Reservation } from '../types'

const eur = (n: number) => `${num(n, 2)} €`
/** «1.795,00», «40,5» o «40.5». Con coma, el punto es de miles. */
const aNumero = (t: string) => Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t) || 0

/**
 * Pasar un cobro, o una parte, a otra reserva (Luis, 02/12/2026): en un pago
 * de la agencia puede venir dinero de otra estancia, de cualquier apartamento
 * (una limpieza atrasada), y un cobro puede estar unido a la que no es. La
 * parte que se aparta conserva su fecha y su asiento, así que lo que entró en
 * el banco no cambia. Si aún no se sabe de cuál es, queda sin reserva y avisa
 * en el Dashboard (lib/cobrosSinReserva.ts).
 */
export default function CobroDeOtraReserva({ reserva: r, cobros }: { reserva: Reservation; cobros: Payment[] }) {
  const { reservations, updatePayment, addPayment, anotaVolcado } = useData()
  const [id, setId] = useState('')
  const [importe, setImporte] = useState('')
  const [destino, setDestino] = useState('')
  const p = cobros.find(x => x.id === id)
  const n = Math.round(aNumero(importe) * 100) / 100
  const vale = !!p && n > 0 && n <= p.amount + 0.005
  const etiqueta = (x: Reservation) => `${x.apartmentId} · ${formatDate(x.checkIn)} al ${formatDate(x.checkOut)}`

  function pasar() {
    if (!p || !vale) return
    const otra = reservations.find(x => x.id === destino)
    const donde = otra ? `la reserva ${etiqueta(otra)}` : '«sin reserva» (avisará en el Dashboard)'
    if (!confirm(`¿Pasar ${eur(n)} del cobro de ${eur(p.amount)} a ${donde}?`)) return
    const suyo = { reservationId: otra?.id ?? '', apartmentId: otra?.apartmentId ?? r.apartmentId, sinRevisar: !otra }
    if (Math.abs(n - p.amount) < 0.005) updatePayment(p.id, suyo)
    else {
      updatePayment(p.id, { amount: Math.round((p.amount - n) * 100) / 100 })
      addPayment({
        amount: n, received: true, paymentDate: p.paymentDate, entryNumber: p.entryNumber,
        paymentMethod: p.paymentMethod, mes: p.mes,
        justificanteUrl: p.justificanteUrl, justificanteNombre: p.justificanteNombre, ...suyo,
      })
    }
    anotaVolcado({
      origen: 'edicion', year: Number(r.checkIn.slice(0, 4)),
      resumen: `${eur(n)} del cobro de ${eur(p.amount)} (${p.entryNumber || 'sin asiento'}) pasan de ${etiqueta(r)} a ${donde}`,
    })
    setId(''); setImporte(''); setDestino('')
  }

  const campo = 'w-full border border-slate-300 rounded-lg px-2 py-2 text-sm bg-white'
  return (
    <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm print:hidden">
      <summary className="cursor-pointer text-slate-700">Un cobro, o una parte, no es de esta reserva</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_7rem]">
        <label className="text-xs text-slate-600">Cobro
          <select className={campo} value={id} onChange={e => {
            setId(e.target.value)
            const x = cobros.find(c => c.id === e.target.value)
            setImporte(x ? num(x.amount, 2) : '')
          }}>
            <option value="">— elegir cobro —</option>
            {cobros.map(x => (
              <option key={x.id} value={x.id}>{eur(x.amount)} · {formatDate(x.paymentDate)} · {x.entryNumber || 'sin asiento'}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600">Importe que se pasa
          <input className={`${campo} text-right`} inputMode="decimal" value={importe} onChange={e => setImporte(e.target.value)} />
        </label>
        <label className="text-xs text-slate-600 sm:col-span-2">A qué reserva
          <select className={campo} value={destino} onChange={e => setDestino(e.target.value)}>
            <option value="">Aún no lo sé: dejarlo sin reserva y avisar en el Dashboard</option>
            {estanciasDeLaAgencia(reservations).filter(x => x.id !== r.id).map(x => (
              <option key={x.id} value={x.id}>{etiqueta(x)} · {eur(x.total)}</option>
            ))}
          </select>
        </label>
      </div>
      <button type="button" disabled={!vale} onClick={pasar}
        className="mt-2 px-3 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
        {destino ? 'Pasar a esa reserva' : 'Dejar sin reserva'}
      </button>
    </details>
  )
}
