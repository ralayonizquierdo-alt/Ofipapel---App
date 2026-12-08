import { useState } from 'react'
import { ClipboardCheck, AlertTriangle } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { ESTANCIAS_PARTIDAS, motivoPartida, planPartida, type PlanPartida } from '../lib/arregloEstanciaPartida'
import { ajustaPendiente } from '../lib/pendiente'
import { usuarioActual } from '../lib/auth'
import { today } from '../lib/dateUtils'
import type { Payment } from '../types'

/**
 * Estancias largas metidas dos veces (ver lib/arregloEstanciaPartida.ts): se
 * enseña lo que va a cambiar y se aplica con un botón. Desaparece sola en
 * cuanto no queda nada pendiente.
 */
export default function ArregloEstanciaPartida() {
  const { reservations, payments, apartments } = useData()
  const planes = ESTANCIAS_PARTIDAS
    .map(c => planPartida(c, reservations, payments))
    .filter(p => p.larga && p.cambios.length > 0)
  if (!planes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  return <>{planes.map(p => <Caso key={p.caso.apt + p.caso.entrada} plan={p} nombre={nombre(p.caso.apt)} />)}</>
}

function Caso({ plan, nombre }: { plan: PlanPartida; nombre: string }) {
  const { payments, updateReservation, updatePayment, addPayment, anotaVolcado } = useData()
  const [aplicando, setAplicando] = useState(false)
  const [error, setError] = useState('')
  const { caso, larga, corta, cobro, problema } = plan
  const dia = (iso: string) => iso.split('-').reverse().join('/')

  function aplicar() {
    if (!larga || problema) return
    if (!confirm(`¿Aplicar el arreglo del ${nombre}?\n\n${plan.cambios.map(c => '· ' + c).join('\n')}`)) return
    setAplicando(true)
    setError('')
    try {
      // 1. El cobro, a la buena. Se ajustan los pendientes con la foto ya movida.
      let despues: Payment[] = payments
      if (cobro && cobro.reservationId !== larga.id) {
        updatePayment(cobro.id, { reservationId: larga.id, apartmentId: larga.apartmentId, sinRevisar: false })
        despues = payments.map(p => p.id === cobro.id ? { ...p, reservationId: larga.id } : p)
      }
      // 2. El apunte corto, anulado; su «pendiente» provisional, a cero.
      if (corta && corta.status !== 'cancelada') {
        updateReservation(corta.id, { status: 'cancelada' })
        ajustaPendiente(corta.id, 0, despues, addPayment, updatePayment)
      }
      // 3. Precio pactado = lo cobrado, con la limpieza que ya tenía dentro.
      const limpieza = Math.min(larga.cleaningFee || 0, plan.cobrado)
      updateReservation(larga.id, {
        basePrice: Math.round((plan.cobrado - limpieza) * 100) / 100,
        cleaningFee: limpieza, discountPct: 0, total: plan.cobrado,
        precioPactado: { motivo: motivoPartida(plan), por: usuarioActual() ?? undefined, fecha: today() },
      })
      ajustaPendiente(larga.id, plan.cobrado, despues, addPayment, updatePayment)
      anotaVolcado({
        origen: 'correcciones', reservas: 1, year: Number(caso.entrada.slice(0, 4)),
        resumen: `${nombre}: estancia del ${dia(caso.entrada)} al ${dia(caso.salida)} metida dos veces. `
          + plan.cambios.join('. ') + '.',
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se han podido guardar los cambios')
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          <p className="font-semibold text-slate-800 text-sm">
            {nombre} — estancia del {dia(caso.entrada)} al {dia(caso.salida)} metida dos veces
          </p>
        </div>
        {/* Colores escritos a mano: en el ordenador de Luis los de Tailwind no se
            pintan y el botón quedaba blanco sobre blanco (08/12/2026). */}
        <button onClick={aplicar} disabled={aplicando || !!problema}
          style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50 whitespace-nowrap">
          {aplicando ? 'Aplicando…' : 'Aplicar'}
        </button>
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {plan.cambios.map((t, i) => <li key={i}>· {t}</li>)}
      </ul>
      {problema && (
        <p className="px-4 py-2 text-sm text-amber-800 bg-amber-50 border-t border-amber-100 flex items-center gap-2">
          <AlertTriangle size={14} className="shrink-0" /> {problema}
        </p>
      )}
      {error && <p className="px-4 py-2 text-sm text-red-700 bg-red-50 border-t border-red-100">{error}</p>}
    </div>
  )
}
