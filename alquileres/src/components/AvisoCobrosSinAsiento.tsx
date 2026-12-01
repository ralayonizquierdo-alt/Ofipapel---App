import { useState } from 'react'
import { Hash } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDateShort } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Payment } from '../types'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Los cobros sin nº de asiento, todos en un solo aviso del Dashboard, cada uno
 * con su casilla para escribirlo (el concepto del recibo). Se quita del aviso
 * en cuanto tiene asiento. Ver lib/cobrosSinAsiento.ts.
 */
export default function AvisoCobrosSinAsiento({ cobros, nombreApt }: {
  cobros: Payment[]
  nombreApt: (id: string) => string
}) {
  const { reservations, updatePayment } = useData()
  const [escrito, setEscrito] = useState<Record<string, string>>({})

  const aptDe = (p: Payment) => p.apartmentId ?? reservations.find(r => r.id === p.reservationId)?.apartmentId ?? ''
  const guarda = (p: Payment) => {
    const v = (escrito[p.id] ?? '').trim()
    if (v) updatePayment(p.id, { entryNumber: v })
  }

  return (
    <div className="rounded-lg p-3 border bg-red-50 border-red-200">
      <div className="flex items-center gap-3">
        <Hash size={16} className="shrink-0 text-red-600" />
        <p className="text-sm font-medium text-red-800">
          {cobros.length === 1 ? '1 cobro' : `${cobros.length} cobros`} sin nº de asiento
        </p>
      </div>
      <p className="text-xs text-red-700 mt-0.5 sm:pl-7">
        Escribe el <strong>concepto del recibo</strong> (p. ej. «AL106 30/11-31/12»).
      </p>
      <ul className="mt-2 space-y-1.5 sm:pl-7">
        {cobros.map(p => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-xs text-red-800 w-full sm:w-64 shrink-0">
              <strong>{nombreApt(aptDe(p))}</strong> · {eur(p.amount)}
              {' · '}{p.paymentDate ? formatDateShort(p.paymentDate) : 'sin fecha'}
              {p.justificanteNombre && <span className="text-red-600"> · {p.justificanteNombre}</span>}
            </span>
            <form className="flex items-center gap-2 flex-1 min-w-0"
              onSubmit={e => { e.preventDefault(); guarda(p) }}>
              <input value={escrito[p.id] ?? ''} placeholder="Nº asiento"
                onChange={e => setEscrito(s => ({ ...s, [p.id]: e.target.value }))}
                className="flex-1 min-w-0 sm:max-w-56 px-2 py-1 text-xs border border-red-200 rounded-lg bg-white" />
              <button type="submit" disabled={!(escrito[p.id] ?? '').trim()}
                className="px-3 py-1 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                Guardar
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  )
}
