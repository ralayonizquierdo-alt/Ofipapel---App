import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import { reclamaciones, type QueHacer, type Reclamacion } from '../lib/reclamaciones'
import { formatDate, formatDateShort, today } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

const GRUPOS: { que: QueHacer; titulo: string; boton: string }[] = [
  { que: 'reclamar', titulo: 'Te han pagado de menos', boton: 'Ir a reclamar' },
  { que: 'corregir', titulo: 'Lo cobrado está bien: hay que corregir el importe de la reserva', boton: 'Ir a corregir' },
  { que: 'de-mas', titulo: 'Te han pagado de más', boton: 'Ir a revisar' },
  { que: 'pactado', titulo: 'Cobrado como dice la reserva, pero no es la tarifa: ¿precio pactado?', boton: 'Ir a revisar' },
]

/** «Toca 762,29 € · cobrado 762,28 € · en la reserva pone 948,57 €». */
function explica(x: Reclamacion): string {
  return `${x.r.nights} ${x.r.nights === 1 ? 'noche' : 'noches'} · ${x.que === 'pactado' ? 'por tarifa' : 'toca'} ${eur(x.toca)} · cobrado ${eur(x.cobrado)}`
    + (x.importeMal && x.que !== 'pactado' ? ` · en la reserva pone ${eur(x.r.total)}` : '')
}

/**
 * La ventana roja de «Reclamaciones» (Luis, 02/12/2026), con la misma operativa
 * que la de conformidades: salta al entrar, cada línea lleva al cuadre de su
 * reserva, «Ahora no» la calla hasta la próxima vez que se abra la app y cada
 * reserva se va sola cuando cuadra. Las ya reclamadas siguen a la vista, pero
 * no la hacen saltar mientras están en plazo. Ver lib/reclamaciones.ts.
 */
export default function AvisoReclamaciones({ esperar = false, onCerrar }: {
  esperar?: boolean
  onCerrar?: () => void
}) {
  const { reservations, payments, prices, offerPrices, apartments } = useData()
  const navigate = useNavigate()
  const location = useLocation()
  const [cerrado, setCerrado] = useState(false)
  // Desde el botón del Dashboard se vuelve a abrir a mano.
  const pedida = !!(location.state as { verReclamaciones?: boolean } | null)?.verReclamaciones

  const lista = useMemo(
    () => reclamaciones(reservations, payments, prices, offerPrices, today())
      .sort((a, b) => b.r.checkIn.localeCompare(a.r.checkIn)),
    [reservations, payments, prices, offerPrices])
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name ?? id

  const cerrar = () => {
    setCerrado(true); onCerrar?.()
    if (pedida) navigate(location.pathname, { replace: true })
  }
  const ir = (id: string) => {
    setCerrado(true); onCerrar?.()
    navigate('/dashboard', { state: { abrirCuadre: id } })
  }
  const saltaSola = !cerrado && !esperar && lista.some(x => !x.esperando)
  if (lista.length === 0 || !(pedida || saltaSola)) return null

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 print:hidden">
      <div role="dialog" aria-label="Reclamaciones"
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="bg-red-700 text-white px-5 py-4 flex items-center gap-3 shrink-0">
          <AlertTriangle size={24} className="shrink-0" />
          <div>
            <h2 className="font-bold">Reclamaciones: {lista.length === 1 ? '1 reserva no cuadra' : `${lista.length} reservas no cuadran`}</h2>
            <p className="text-sm text-red-100">Lo cobrado, comparado con la tarifa (ofertas incluidas) o con el precio pactado.</p>
          </div>
        </div>

        <div className="overflow-auto min-h-0">
          {GRUPOS.map(g => {
            const suyas = lista.filter(x => x.que === g.que)
            if (suyas.length === 0) return null
            const total = suyas.reduce((s, x) => s + Math.abs(x.diferencia), 0)
            return (
              <section key={g.que}>
                <h3 className="sticky top-0 bg-red-50 text-red-900 text-sm font-semibold px-5 py-2 border-y border-red-100 flex justify-between gap-3">
                  <span>{g.titulo} ({suyas.length})</span>
                  {(g.que === 'reclamar' || g.que === 'de-mas') && <span className="whitespace-nowrap tabular-nums">{eur(total)}</span>}
                </h3>
                <div className="divide-y divide-slate-100">
                  {suyas.map(x => (
                    <div key={x.r.id} className="px-5 py-3 flex items-center gap-3 flex-wrap">
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="text-sm font-semibold text-slate-800">
                          {nombre(x.r.apartmentId)} — {formatDateShort(x.r.checkIn)} al {formatDateShort(x.r.checkOut)}
                        </p>
                        <p className="text-xs text-slate-500">{explica(x)}</p>
                        {x.r.reclamada && (
                          <p className={`text-xs font-medium ${x.esperando ? 'text-slate-600' : 'text-red-700'}`}>
                            Reclamada el {formatDate(x.r.reclamada.fecha.slice(0, 10))}
                            {x.esperando ? ': esperando el pago' : ' y sigue sin cuadrar'}
                          </p>
                        )}
                      </div>
                      {x.que !== 'corregir' && (
                        <span className="text-sm font-bold text-red-700 tabular-nums whitespace-nowrap">
                          {x.diferencia < 0 ? '−' : '+'}{eur(Math.abs(x.diferencia))}
                        </span>
                      )}
                      <button type="button" onClick={() => ir(x.r.id)}
                        className="flex items-center gap-1.5 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 whitespace-nowrap">
                        {g.boton} <ArrowRight size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>

        <div className="px-5 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">Vuelve a salir cada vez que entres. Cada reserva se quita sola cuando cuadra.</p>
          <button onClick={cerrar}
            className="ml-auto px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg">
            Ahora no
          </button>
        </div>
      </div>
    </div>
  )
}
