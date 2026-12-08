import { useMemo } from 'react'
import { AlertTriangle, CheckCircle } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import { revision, type Hallazgo } from '../lib/revision'
import { today } from '../lib/dateUtils'
import type { Reservation } from '../types'

/**
 * La tarjeta de la revisión automática (Luis, 02/12/2026): verde si no hay
 * errores de apunte; roja con la lista de lo que hay que mirar. Las reglas, en
 * lib/revision.ts.
 */
export default function RevisionAutomatica({ nombreApt, onAbrir }: {
  nombreApt: (id: string) => string
  onAbrir: (r: Reservation) => void
}) {
  const { reservations, payments, updateReservation, updatePayment, anotaVolcado } = useData()
  const navigate = useNavigate()
  const hoy = today()
  const lista = useMemo(() => revision(reservations, payments, hoy), [reservations, payments, hoy])

  function estaBien(h: Hallazgo) {
    if (!confirm(`${nombreApt(h.apartmentId)}, ${h.texto}\n\n¿Está bien así? Deja de avisar. No cambia nada más.`)) return
    if (h.cobro) updatePayment(h.cobro.id, { revisado: [...(h.cobro.revisado ?? []), h.clave] })
    else if (h.reserva) updateReservation(h.reserva.id, { revisado: [...(h.reserva.revisado ?? []), h.clave] })
    anotaVolcado({
      origen: 'edicion', year: Number(hoy.slice(0, 4)),
      resumen: `Revisión automática, dado por bueno: ${nombreApt(h.apartmentId)}, ${h.texto}`,
    })
  }

  if (lista.length === 0) {
    return (
      <p className="mb-4 flex items-center gap-3 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900">
        <CheckCircle size={18} className="shrink-0 text-green-700" />
        <span><b>Revisión automática:</b> sin errores en {reservations.length} reservas y {payments.filter(p => p.received).length} cobros</span>
      </p>
    )
  }
  return (
    <details className="mb-4 rounded-lg border border-red-300 bg-white overflow-hidden">
      <summary className="cursor-pointer flex items-center gap-3 bg-red-50 px-4 py-3 text-sm text-red-900">
        <AlertTriangle size={18} className="shrink-0 text-red-600" />
        <span className="flex-1"><b>Revisión automática:</b> {lista.length === 1 ? '1 cosa por mirar' : `${lista.length} cosas por mirar`}</span>
        <span className="underline">Ver</span>
      </summary>
      <div className="divide-y divide-slate-100">
        {lista.map(h => (
          <div key={`${(h.cobro ?? h.reserva)?.id}-${h.clave}`} className="px-4 py-2.5 flex items-center gap-2 flex-wrap text-sm">
            <p className="min-w-0 flex-1 basis-60 text-slate-700">
              <b className="text-slate-800">{nombreApt(h.apartmentId)}</b> · {h.texto}
            </p>
            {/* Primero mirarlo, luego decidir (Luis, 08/12/2026: «que pueda ir al cuadre para
                revisar antes de dar una opinión de "Está bien"»). Colores escritos a mano:
                en navegadores antiguos los de Tailwind no se pintaban y el botón no se veía. */}
            <button type="button" onClick={() => (h.abrir ? onAbrir(h.abrir) : navigate('/cobros'))}
              style={{ background: '#dc2626', color: '#ffffff', border: '2px solid #991b1b' }}
              className="px-3 py-1.5 rounded-lg font-bold whitespace-nowrap">
              {h.abrir ? 'Ver el cuadre' : 'Ver en Cobros'}
            </button>
            <button type="button" onClick={() => estaBien(h)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap">
              Está bien
            </button>
          </div>
        ))}
      </div>
    </details>
  )
}
