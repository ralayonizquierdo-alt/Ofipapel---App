import { useState } from 'react'
import { ClipboardCheck, AlertTriangle } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import {
  ESTANCIAS_PARTIDAS, motivoPartida, planPartida, type EstanciaPartida, type PreciosMes,
} from '../lib/arregloEstanciaPartida'
import { ajustaPendiente } from '../lib/pendiente'
import { usuarioActual } from '../lib/auth'
import { today } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Payment } from '../types'

const eur = (n: number) => `${num(n, 2)} €`
const dia = (iso: string) => iso.split('-').reverse().join('/')
/** «1.234», «1234» o «1234,50». Con coma, el punto es de miles. */
const aNumero = (t: string) => Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/\.(?=\d{3}$)/, '')) || 0

/**
 * Estancias largas metidas dos veces (ver lib/arregloEstanciaPartida.ts): se
 * enseña lo que va a cambiar y se aplica con un botón. Desaparece sola en
 * cuanto no queda nada pendiente.
 */
export default function ArregloEstanciaPartida() {
  const { reservations, payments, apartments } = useData()
  const pendientes = ESTANCIAS_PARTIDAS.filter(c => {
    const p = planPartida(c, reservations, payments, { invierno: 1, verano: 1 })
    return p.larga && p.cambios.length > 0
  })
  if (!pendientes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  return <>{pendientes.map(c => <Caso key={c.apt + c.entrada} caso={c} nombre={nombre(c.apt)} />)}</>
}

function Caso({ caso, nombre }: { caso: EstanciaPartida; nombre: string }) {
  const { reservations, payments, updateReservation, updatePayment, addPayment, anotaVolcado } = useData()
  const [aplicando, setAplicando] = useState(false)
  const [error, setError] = useState('')
  const [invierno, setInvierno] = useState('')
  const [verano, setVerano] = useState('')
  const porTemporada = caso.precio === 'porTemporada'
  const precios: PreciosMes | null = porTemporada ? { invierno: aNumero(invierno), verano: aNumero(verano) } : null
  const plan = planPartida(caso, reservations, payments, precios)
  const { larga, corta, aMover, total } = plan
  const listo = !!larga && total !== null

  function aplicar() {
    if (!larga || total === null) return
    if (!confirm(`¿Aplicar el arreglo del ${nombre}?\n\n${plan.cambios.map(c => '· ' + c).join('\n')}`)) return
    setAplicando(true)
    setError('')
    try {
      // 1. Los cobros, a la buena. Se ajustan los pendientes con la foto ya movida.
      const movidos = new Set(aMover.map(p => p.id))
      for (const p of aMover) updatePayment(p.id, { reservationId: larga.id, apartmentId: larga.apartmentId, sinRevisar: false })
      const despues: Payment[] = payments.map(p => movidos.has(p.id) ? { ...p, reservationId: larga.id } : p)
      // 2. El apunte corto, anulado; su «pendiente» provisional, a cero.
      if (corta && corta.status !== 'cancelada') {
        updateReservation(corta.id, { status: 'cancelada' })
        ajustaPendiente(corta.id, 0, despues, addPayment, updatePayment)
      }
      // 3. Precio pactado, con la limpieza que ya tenía dentro.
      const limpieza = Math.min(larga.cleaningFee || 0, total)
      updateReservation(larga.id, {
        basePrice: Math.round((total - limpieza) * 100) / 100,
        cleaningFee: limpieza, discountPct: 0, total,
        precioPactado: { motivo: motivoPartida(plan, precios), por: usuarioActual() ?? undefined, fecha: today() },
      })
      ajustaPendiente(larga.id, total, despues, addPayment, updatePayment)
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

  const casilla = 'w-28 border-2 rounded-lg px-2 py-1 text-right text-sm'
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
        <button onClick={aplicar} disabled={aplicando || !listo}
          style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50 whitespace-nowrap">
          {aplicando ? 'Aplicando…' : 'Aplicar'}
        </button>
      </div>
      {porTemporada && (
        <div className="px-4 pt-3 text-sm text-slate-800 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">Invierno, € al mes:
              <input value={invierno} onChange={e => setInvierno(e.target.value)} inputMode="decimal"
                className={casilla} style={{ borderColor: '#2563eb' }} />
            </label>
            <label className="flex items-center gap-2">Verano, € al mes:
              <input value={verano} onChange={e => setVerano(e.target.value)} inputMode="decimal"
                className={casilla} style={{ borderColor: '#ea580c' }} />
            </label>
          </div>
          {total !== null && (
            <ul className="text-slate-700">
              {plan.tramos.map(t => (
                <li key={t.desde}>
                  · {t.verano ? 'Verano' : 'Invierno'} del {dia(t.desde)} al {dia(t.hasta)}: {eur(t.verano ? precios!.verano : precios!.invierno)} ÷ 30
                  × {t.noches} noches = <b>{eur(t.importe)}</b>
                </li>
              ))}
              <li>· <b>Total pactado: {eur(total)}</b></li>
            </ul>
          )}
        </div>
      )}
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {plan.cambios.map((t, i) => <li key={i}>· {t}</li>)}
      </ul>
      {!larga && (
        <p className="px-4 py-2 text-sm text-amber-800 bg-amber-50 flex items-center gap-2">
          <AlertTriangle size={14} className="shrink-0" /> No encuentro la estancia entera: no toco nada.
        </p>
      )}
      {error && <p className="px-4 py-2 text-sm text-red-700 bg-red-50 border-t border-red-100">{error}</p>}
    </div>
  )
}
