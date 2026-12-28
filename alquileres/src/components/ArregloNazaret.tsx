import { useMemo, useState } from 'react'
import { ClipboardCheck } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { planNazaret, type Cambio } from '../lib/arregloNazaret'
import { ajustaPendiente } from '../lib/pendiente'
import { formatDate } from '../lib/dateUtils'

/**
 * Lo que respondió Nazaret (Real Estate) a las reclamaciones y conformidades del
 * 17/12/2026 y en su correo del 24/12/2026, aplicado de una vez (Luis,
 * 28/12/2026: «lo correcto es aplicar todo», quedando pendientes el 203 y el
 * Arenal). Se enseña cada cambio antes y nada se toca sin «Aplicar»:
 *
 *  1. **Limpieza 40 €**: la agencia manda siempre los 40 € (los 50 € son solo de
 *     Booking). Las reservas que se subieron a 50 € vuelven a 40 y su importe baja
 *     lo mismo; las NOTAS con el «acuerdo de los 50 €» se cambian.
 *  2. **Meses completos** (regla nueva de lib/priceCalc.ts): el 402 del 17/08 y el
 *     106 del 30/11 pasan al importe por meses.
 *  3. **105 del 19/09**: la agencia cobró el primer mes completo y el resto ÷ 30.
 *     Luis lo deja como se cobró: precio pactado igual a lo cobrado.
 *  4. **402 → 204**: el 402 recibió dos veces la limpieza en octubre y al 204 del
 *     08/11 le faltaba la suya; Nazaret propone dejarlo saldado así. La segunda
 *     limpieza del pago de octubre del 402 pasa al 204.
 *
 * Se localiza todo por apartamento y fechas; los importes salen de lo guardado y
 * de la tarifa, no se escriben aquí (el repositorio es público). Desaparece
 * cuando no queda nada por hacer.
 */
export default function ArregloNazaret() {
  const { reservations, payments, prices, offerPrices, apartments, updateReservation, updatePayment, addPayment, anotaVolcado } = useData()
  const [aplicando, setAplicando] = useState(false)
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id

  const plan = useMemo(() => planNazaret(reservations, payments, prices, offerPrices, nombre),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reservations, payments, prices, offerPrices])

  if (!plan.cambios.length) return null

  const { despues, queda } = plan

  function aplicar() {
    const lista = plan.cambios.map((c: Cambio) => `· ${nombre(c.r.apartmentId)} ${formatDate(c.r.checkIn)}: ${c.texto} → ${queda(c)}`)
    if (!confirm(`¿Aplicar lo acordado con Nazaret?\n\n${lista.join('\n')}`)) return
    setAplicando(true)
    try {
      if (plan.mover && plan.r204) updatePayment(plan.mover.id, { reservationId: plan.r204.id, apartmentId: plan.r204.apartmentId, sinRevisar: false })
      for (const c of plan.cambios) {
        updateReservation(c.r.id, c.campos)
        ajustaPendiente(c.r.id, c.campos.total ?? c.r.total, despues, addPayment, updatePayment)
      }
      anotaVolcado({
        origen: 'correcciones', reservas: plan.cambios.length, year: 2026,
        resumen: 'Lo acordado con Nazaret (correos del 17 y 24/12/2026): ' + lista.map((l: string) => l.slice(2)).join(' · '),
      })
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <p className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          Lo acordado con Nazaret (correos del 17 y 24/12): {plan.cambios.length} reservas
        </p>
        {/* Colores escritos a mano, por si el navegador no pinta los de Tailwind. */}
        <button onClick={aplicar} disabled={aplicando} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap disabled:opacity-50">
          {aplicando ? 'Aplicando…' : 'Aplicar'}
        </button>
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {plan.cambios.map((c: Cambio) => (
          <li key={c.r.id}>
            · <b>{nombre(c.r.apartmentId)}</b> del {formatDate(c.r.checkIn)} al {formatDate(c.r.checkOut)}: {c.texto} → <b>{queda(c)}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
