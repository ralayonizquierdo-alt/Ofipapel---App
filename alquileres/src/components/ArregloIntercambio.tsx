import { ClipboardCheck } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Payment } from '../types'

/**
 * Dos cobros con los importes cruzados: cada uno tiene la fecha y el asiento
 * del otro. Se arregla intercambiando fecha, asiento y mes contable entre los
 * dos; los importes no se tocan (y no se escriben aquí: el repositorio es
 * público).
 *
 * Piso 3 (Luis, 08/12/2026): el cobro del 04/05/2026 («040526P3») es el MAYOR
 * de los dos y el del 01/06/2026 («010626P3») el menor; en la app estaban al
 * revés. Mientras el de mayo sea el menor, hay algo que intercambiar.
 */
interface Intercambio {
  apt: string
  /** El asiento que tiene que llevar el cobro mayor… */
  mayor: string
  /** …y el que tiene que llevar el menor. */
  menor: string
}

const INTERCAMBIOS: Intercambio[] = [
  { apt: 'P3', mayor: '040526P3', menor: '010626P3' },
]

const eur = (n: number) => `${num(n, 2)} €`

export default function ArregloIntercambio() {
  const { reservations, payments, apartments, updatePayment, anotaVolcado } = useData()
  const aptDe = (p: Payment) => p.apartmentId ?? reservations.find(r => r.id === p.reservationId)?.apartmentId
  const busca = (apt: string, asiento: string) => {
    const l = payments.filter(x => x.received && (x.entryNumber ?? '').trim() === asiento && aptDe(x) === apt)
    return l.length === 1 ? l[0] : undefined
  }
  const pendientes = INTERCAMBIOS.flatMap(i => {
    const a = busca(i.apt, i.mayor)
    const b = busca(i.apt, i.menor)
    return a && b && a.amount < b.amount ? [{ i, a, b }] : []
  })
  if (!pendientes.length) return null
  const nombre = (id: string) => apartments.find(x => x.id === id)?.name || id
  const texto = ({ i, a, b }: (typeof pendientes)[number]) =>
    `${nombre(i.apt)} · el cobro del ${formatDate(a.paymentDate)} pasa a ser de ${eur(b.amount)} y el del ${formatDate(b.paymentDate)} de ${eur(a.amount)}`

  function aplicar() {
    if (!confirm(`¿Corregir?\n\n${pendientes.map(x => '· ' + texto(x)).join('\n')}`)) return
    for (const x of pendientes) {
      const { a, b } = x
      // Se intercambian fecha, asiento y mes: el importe se queda con su cobro.
      // El mes contable, si lo tiene, pasa a ser el de su nueva fecha.
      const mesDe = (p: Payment, fecha?: string) => (p.mes && fecha ? { mes: fecha.slice(0, 7) } : {})
      updatePayment(a.id, { paymentDate: b.paymentDate, entryNumber: b.entryNumber, ...mesDe(a, b.paymentDate) })
      updatePayment(b.id, { paymentDate: a.paymentDate, entryNumber: a.entryNumber, ...mesDe(b, a.paymentDate) })
      anotaVolcado({ origen: 'correcciones', year: Number((a.paymentDate ?? '2026').slice(0, 4)), resumen: texto(x) + ' (Luis: importes cruzados).' })
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <p className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          Cobros con los importes cruzados
        </p>
        {/* Colores escritos a mano, por si el navegador no pinta los de Tailwind. */}
        <button onClick={aplicar} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap">
          Aplicar
        </button>
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {pendientes.map(x => <li key={x.a.id}>· {texto(x)}</li>)}
      </ul>
    </div>
  )
}
