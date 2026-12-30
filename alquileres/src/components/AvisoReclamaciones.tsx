import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowRight, Printer } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import { porReclamar, reclamaciones, type Reclamacion } from '../lib/reclamaciones'
import { formatDate, formatDateShort, anioEstancia, today } from '../lib/dateUtils'
import { num } from '../lib/formato'
import { imprimePendientes, pendientesDeCobro, registroReclamaciones } from '../lib/registroReclamaciones'

const eur = (n: number) => `${num(n, 2)} €`

/** «13 noches · toca 1.062,86 € · cobrado 0,00 €». */
function explica(x: Reclamacion): string {
  return `${x.r.nights} ${x.r.nights === 1 ? 'noche' : 'noches'} · toca ${eur(x.toca)} · cobrado ${eur(x.cobrado)}`
    + (x.importeMal ? ` · en la reserva pone ${eur(x.r.total)}` : '')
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
    () => porReclamar(reclamaciones(reservations, payments, prices, offerPrices, today()))
      // Primero lo que falta por enviar; después, lo que espera el pago (Luis, 30/12/2026).
      .sort((a, b) => Number(a.esperando) - Number(b.esperando) || b.r.checkIn.localeCompare(a.r.checkIn)),
    [reservations, payments, prices, offerPrices])
  const total = -lista.reduce((suma, x) => suma + x.diferencia, 0)
  const esperan = lista.filter(x => x.esperando).length
  const faltan = lista.length - esperan
  /** Las ya enviadas y sin pagar: lo que se le recuerda a la agencia. */
  const pendientes = useMemo(
    () => pendientesDeCobro(registroReclamaciones(reservations, payments, prices, offerPrices)),
    [reservations, payments, prices, offerPrices])
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name ?? id

  const cerrar = () => {
    setCerrado(true); onCerrar?.()
    if (pedida) navigate(location.pathname, { replace: true })
  }
  /** Por dónde iba la lista, para que al volver salga a la misma altura. */
  const altura = useRef(0)
  /**
   * Abre el cuadre sin dar la ventana por cerrada (Luis, 02/12/2026: «debe de
   * quedar visto hasta que lo cierres»). Se apunta en este paso del historial,
   * y tanto al cerrar la ficha (pages/Dashboard.tsx) como con «← Volver» se
   * vuelve a él. Solo «Ahora no» la cierra.
   */
  const ir = (id: string) => {
    setCerrado(true)
    const usr = (window.history.state as { usr?: Record<string, unknown> | null } | null)?.usr
    navigate(location.pathname + location.search, { replace: true, state: { ...usr, verReclamaciones: true } })
    navigate('/dashboard', { state: { abrirCuadre: id } })
  }
  const saltaSola = !cerrado && !esperar && lista.some(x => !x.esperando)
  if (lista.length === 0 || !(pedida || saltaSola)) return null

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 print:hidden">
      <div role="dialog" aria-label="Reclamaciones"
        className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        {/* Siempre en rojo, aunque estén todas enviadas: en azul van solo las líneas (Luis, 29/12/2026). */}
        <div className="bg-red-700 text-white px-5 py-4 flex items-center gap-3 shrink-0">
          <AlertTriangle size={24} className="shrink-0" />
          <div>
            <h2 className="font-bold">Reclamaciones: {[
              faltan ? (faltan === 1 ? '1 reserva por reclamar' : `${faltan} reservas por reclamar`) : '',
              esperan ? `${esperan} esperando el pago` : '',
            ].filter(Boolean).join(' · ')} · {eur(total)}</h2>
            <p className="text-sm text-white/80">Se ha cobrado menos de lo que toca por la tarifa (ofertas incluidas) o el precio pactado.</p>
          </div>
        </div>

        <div className="overflow-auto min-h-0"
          ref={el => { if (el) el.scrollTop = altura.current }}
          onScroll={e => { altura.current = e.currentTarget.scrollTop }}>
          <div className="divide-y divide-slate-100">
            {lista.map(x => (
              <div key={x.r.id} className="px-5 py-3 flex items-center gap-3 flex-wrap">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-semibold text-slate-800">
                    {nombre(x.r.apartmentId)} — {formatDateShort(x.r.checkIn)} al {formatDateShort(x.r.checkOut)} {anioEstancia(x.r.checkIn, x.r.checkOut)}
                  </p>
                  <p className="text-xs text-slate-500">{explica(x)}</p>
                  {x.r.reclamada && (
                    <p className={`text-xs font-medium ${x.esperando ? 'text-sky-700' : 'text-red-700'}`}>
                      Reclamada el {formatDate(x.r.reclamada.fecha.slice(0, 10))}
                      {x.esperando ? ': esperando el pago' : ' y sigue sin cuadrar'}
                    </p>
                  )}
                </div>
                {/* Ya reclamada y en plazo: en azul pastel (antes gris), que no hay nada que hacer
                    hasta que paguen (Luis, 17/12/2026). */}
                <span className={`text-sm font-bold tabular-nums whitespace-nowrap ${x.esperando ? 'text-sky-700' : 'text-red-700'}`}>
                  −{eur(-x.diferencia)}
                </span>
                <button type="button" onClick={() => ir(x.r.id)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap ${x.esperando
                    ? 'bg-sky-100 text-sky-900 hover:bg-sky-200'
                    : 'bg-red-600 text-white hover:bg-red-700'}`}>
                  {x.esperando ? 'Ver cuadre' : 'Ir a reclamar'} <ArrowRight size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <p className="text-xs text-slate-500 w-full">Vuelve a salir cada vez que entres. Cada una se quita sola cuando cuadra. Los errores por corregir están en el Dashboard.</p>
          <button type="button" onClick={() => { cerrar(); navigate('/reclamaciones') }}
            className="px-3 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg">
            Ver registro
          </button>
          {pendientes.length > 0 && (
            <button type="button" onClick={() => imprimePendientes(pendientes, nombre)}
              title="Las ya reclamadas que siguen sin pagar"
              className="flex items-center gap-2 px-3 py-2 text-sm font-medium bg-red-600 text-white hover:bg-red-700 rounded-lg">
              <Printer size={15} /> Imprimir pendientes de cobro ({pendientes.length})
            </button>
          )}
          <button onClick={cerrar}
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg">
            Ahora no
          </button>
        </div>
      </div>
    </div>
  )
}
