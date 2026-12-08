import { ClipboardCheck } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Payment } from '../types'

/**
 * Cobros con la fecha o el asiento mal tecleados, según Luis, para corregirlos
 * con un botón. Se localizan por su asiento actual; en cuanto está corregido,
 * ya no se encuentra y el aviso desaparece solo. Sin importes escritos: el
 * repositorio es público.
 *
 * 105 (Luis, 08/12/2026): el cobro de la estancia del 03/01/2026 se pagó el
 * 05/01/26, pero está con fecha 31/01/2026 y asiento «050129105» (un 9 por un
 * 6), que la revisión automática leía como 05/01/2029.
 */
interface Correccion { apt: string; asiento: string; nuevaFecha: string; nuevoAsiento: string }

const CORRECCIONES: Correccion[] = [
  { apt: '105', asiento: '050129105', nuevaFecha: '2026-01-05', nuevoAsiento: '050126105' },
]

const eur = (n: number) => `${num(n, 2)} €`

export default function ArregloAsientos() {
  const { reservations, payments, apartments, updatePayment, anotaVolcado } = useData()
  const aptDe = (p: Payment) => p.apartmentId ?? reservations.find(r => r.id === p.reservationId)?.apartmentId
  const pendientes = CORRECCIONES.flatMap(c => {
    const p = payments.find(x => x.received && (x.entryNumber ?? '').trim() === c.asiento && aptDe(x) === c.apt)
    return p ? [{ c, p }] : []
  })
  if (!pendientes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  const texto = ({ c, p }: { c: Correccion; p: Payment }) =>
    `${nombre(c.apt)} · cobro de ${eur(p.amount)}: fecha ${formatDate(p.paymentDate)} → ${formatDate(c.nuevaFecha)}, asiento ${c.asiento} → ${c.nuevoAsiento}`

  function aplicar() {
    if (!confirm(`¿Corregir?\n\n${pendientes.map(x => '· ' + texto(x)).join('\n')}`)) return
    for (const { c, p } of pendientes) {
      updatePayment(p.id, { paymentDate: c.nuevaFecha, entryNumber: c.nuevoAsiento })
      anotaVolcado({ origen: 'correcciones', year: Number(c.nuevaFecha.slice(0, 4)), resumen: texto({ c, p }) + ' (Luis: fecha y asiento mal tecleados).' })
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <p className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          Cobros con la fecha o el asiento mal tecleados
        </p>
        {/* Colores escritos a mano, por si el navegador no pinta los de Tailwind. */}
        <button onClick={aplicar} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap">
          Aplicar
        </button>
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {pendientes.map(x => <li key={x.p.id}>· {texto(x)}</li>)}
      </ul>
    </div>
  )
}
