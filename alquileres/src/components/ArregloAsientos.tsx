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
 * 6), que la revisión automática leía como 05/01/2029. Y el cobro de junio
 * (asiento «100626105») no es de esa estancia sino lo que le faltaba a la
 * siguiente, del 24/03 al 04/04/2026: pasa a ella.
 *
 * Piso 3 (Luis, 08/12/2026): dos cobros apuntados el 01/04/2026 cuyo asiento
 * está bien (los antiguos del Piso 3 llevan «ddmmaaP3»); la fecha buena es la
 * del asiento.
 */
interface Correccion {
  apt: string
  asiento: string
  nuevaFecha?: string
  nuevoAsiento?: string
  /** Pasarlo a la reserva del mismo piso con estas fechas. */
  aReserva?: { entrada: string; salida: string }
}

const CORRECCIONES: Correccion[] = [
  { apt: '105', asiento: '050129105', nuevaFecha: '2026-01-05', nuevoAsiento: '050126105' },
  { apt: '105', asiento: '100626105', aReserva: { entrada: '2026-03-24', salida: '2026-04-04' } },
  { apt: 'P3', asiento: '040526P3', nuevaFecha: '2026-05-04' },
  { apt: 'P3', asiento: '010626P3', nuevaFecha: '2026-06-01' },
]

const eur = (n: number) => `${num(n, 2)} €`

export default function ArregloAsientos() {
  const { reservations, payments, apartments, updatePayment, anotaVolcado } = useData()
  const aptDe = (p: Payment) => p.apartmentId ?? reservations.find(r => r.id === p.reservationId)?.apartmentId
  const destinoDe = (c: Correccion) => c.aReserva && reservations.find(r => r.apartmentId === c.apt
    && r.checkIn === c.aReserva!.entrada && r.checkOut === c.aReserva!.salida && r.status !== 'cancelada')
  const pendientes = CORRECCIONES.flatMap(c => {
    const p = payments.find(x => x.received && (x.entryNumber ?? '').trim() === c.asiento && aptDe(x) === c.apt)
    if (!p) return []
    const destino = destinoDe(c)
    // Sin la reserva de destino no se calla: se avisa (antes desaparecía sin decir nada).
    const falta = (c.nuevaFecha && p.paymentDate !== c.nuevaFecha) || (c.nuevoAsiento && p.entryNumber?.trim() !== c.nuevoAsiento)
      || (c.aReserva && (!destino || p.reservationId !== destino.id))
    return falta ? [{ c, p }] : []
  })
  /** Lo que se puede aplicar: todo menos un traslado cuya reserva no se encuentra. */
  const aplicables = pendientes.filter(({ c }) => !c.aReserva || destinoDe(c))
  if (!pendientes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  const texto = ({ c, p }: { c: Correccion; p: Payment }) => `${nombre(c.apt)} · cobro de ${eur(p.amount)} (${c.asiento}): ` + [
    c.nuevaFecha && `fecha ${formatDate(p.paymentDate)} → ${formatDate(c.nuevaFecha)}`,
    c.nuevoAsiento && `asiento → ${c.nuevoAsiento}`,
    c.aReserva && `pasa a la reserva del ${formatDate(c.aReserva.entrada)} al ${formatDate(c.aReserva.salida)}`
      + (destinoDe(c) ? '' : ' (⚠️ no la encuentro: no se toca)'),
  ].filter(Boolean).join(', ')

  function aplicar() {
    if (!confirm(`¿Corregir?\n\n${aplicables.map(x => '· ' + texto(x)).join('\n')}`)) return
    for (const { c, p } of aplicables) {
      const destino = destinoDe(c)
      if (c.aReserva && !destino) continue
      updatePayment(p.id, {
        ...(c.nuevaFecha ? { paymentDate: c.nuevaFecha } : {}),
        ...(c.nuevoAsiento ? { entryNumber: c.nuevoAsiento } : {}),
        ...(destino ? { reservationId: destino.id, apartmentId: destino.apartmentId, sinRevisar: false } : {}),
      })
      anotaVolcado({ origen: 'correcciones', year: Number((c.nuevaFecha ?? p.paymentDate ?? '2026').slice(0, 4)), resumen: texto({ c, p }) + ' (Luis, 08/12/2026).' })
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <p className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          Cobros por corregir
        </p>
        {/* Colores escritos a mano, por si el navegador no pinta los de Tailwind. */}
        {aplicables.length > 0 && <button onClick={aplicar} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap">
          Aplicar
        </button>}
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {pendientes.map(x => <li key={x.p.id}>· {texto(x)}</li>)}
      </ul>
    </div>
  )
}
