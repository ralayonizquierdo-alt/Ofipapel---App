import { ClipboardCheck } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDate, today } from '../lib/dateUtils'
import { usuarioActual } from '../lib/auth'
import { ajustaPendiente } from '../lib/pendiente'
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
 * 6), que la revisión automática leía como 05/01/2029. Y el cobro del
 * 10/06/2026 no es de esa estancia sino lo que le faltaba a la siguiente, del
 * 24/03 al 04/04/2026: pasa a ella. Ese cobro está sin concepto, así que se
 * busca por su fecha y por la reserva de la que cuelga, no por el asiento.
 * Esa reserva del 24/03 tiene precio pactado (Luis: sus noches de marzo y de
 * abril más la limpieza), que es justo lo cobrado con este cobro: se anota así.
 *
 * Piso 3 (Luis, 08/12/2026): dos cobros apuntados el 01/04/2026 cuyo asiento
 * está bien (los antiguos del Piso 3 llevan «ddmmaaP3»); la fecha buena es la
 * del asiento.
 */
interface Correccion {
  apt: string
  /** El cobro, por su asiento actual… */
  asiento?: string
  /** …o, si no tiene asiento, por su fecha y la reserva de la que cuelga ahora. */
  fecha?: string
  deReserva?: { entrada: string; salida: string }
  nuevaFecha?: string
  nuevoAsiento?: string
  /** Pasarlo a la reserva del mismo piso con estas fechas. */
  aReserva?: { entrada: string; salida: string }
  /** Y dejar esa reserva con precio pactado igual a lo cobrado, con este motivo. */
  pactarConLoCobrado?: string
}

const CORRECCIONES: Correccion[] = [
  { apt: '105', asiento: '050129105', nuevaFecha: '2026-01-05', nuevoAsiento: '050126105' },
  { apt: '105', fecha: '2026-06-10', deReserva: { entrada: '2026-01-03', salida: '2026-03-23' },
    aReserva: { entrada: '2026-03-24', salida: '2026-04-04' },
    pactarConLoCobrado: 'Pactado por Luis: las 8 noches de marzo a precio de invierno, las 3 de abril a precio de verano y la limpieza; es lo cobrado' },
  { apt: 'P3', asiento: '040526P3', nuevaFecha: '2026-05-04' },
  { apt: 'P3', asiento: '010626P3', nuevaFecha: '2026-06-01' },
]

const eur = (n: number) => `${num(n, 2)} €`

export default function ArregloAsientos() {
  const { reservations, payments, apartments, updatePayment, updateReservation, addPayment, anotaVolcado } = useData()
  const aptDe = (p: Payment) => p.apartmentId ?? reservations.find(r => r.id === p.reservationId)?.apartmentId
  const reservaDe = (apt: string, f?: { entrada: string; salida: string }) => f && reservations.find(r => r.apartmentId === apt
    && r.checkIn === f.entrada && r.checkOut === f.salida && r.status !== 'cancelada')
  const destinoDe = (c: Correccion) => reservaDe(c.apt, c.aReserva)
  const cobroDe = (c: Correccion) => {
    if (c.asiento) return payments.find(x => x.received && (x.entryNumber ?? '').trim() === c.asiento && aptDe(x) === c.apt)
    const origen = reservaDe(c.apt, c.deReserva)
    const destino = destinoDe(c)
    // Una sola coincidencia, o no se toca; ya trasladado, se sigue encontrando en el destino.
    const de = (id?: string) => id ? payments.filter(x => x.received && x.reservationId === id && x.paymentDate === c.fecha) : []
    const enOrigen = de(origen?.id)
    if (enOrigen.length === 1) return enOrigen[0]
    const enDestino = de(destino?.id)
    return enOrigen.length === 0 && enDestino.length === 1 ? enDestino[0] : undefined
  }
  /** Lo cobrado de una reserva contando ya el cobro que se le pasa. */
  const cobradoCon = (id: string, p: Payment) => Math.round(payments
    .filter(x => x.received && (x.reservationId === id || x.id === p.id)).reduce((s, x) => s + x.amount, 0) * 100) / 100
  const pendientes = CORRECCIONES.flatMap(c => {
    const p = cobroDe(c)
    if (!p) return []
    const destino = destinoDe(c)
    // Sin la reserva de destino no se calla: se avisa (antes desaparecía sin decir nada).
    const falta = (c.nuevaFecha && p.paymentDate !== c.nuevaFecha) || (c.nuevoAsiento && p.entryNumber?.trim() !== c.nuevoAsiento)
      || (c.aReserva && (!destino || p.reservationId !== destino.id))
      || (c.pactarConLoCobrado && destino && !destino.precioPactado)
    return falta ? [{ c, p }] : []
  })
  /** Lo que se puede aplicar: todo menos un traslado cuya reserva no se encuentra. */
  const aplicables = pendientes.filter(({ c }) => !c.aReserva || destinoDe(c))
  if (!pendientes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  const texto = ({ c, p }: { c: Correccion; p: Payment }) => `${nombre(c.apt)} · cobro de ${eur(p.amount)} (${c.asiento ?? `del ${formatDate(c.fecha)}`}): ` + [
    c.nuevaFecha && `fecha ${formatDate(p.paymentDate)} → ${formatDate(c.nuevaFecha)}`,
    c.nuevoAsiento && `asiento → ${c.nuevoAsiento}`,
    c.aReserva && `pasa a la reserva del ${formatDate(c.aReserva.entrada)} al ${formatDate(c.aReserva.salida)}`
      + (destinoDe(c) ? '' : ' (⚠️ no la encuentro: no se toca)'),
    c.pactarConLoCobrado && destinoDe(c) && `y esa reserva queda con precio pactado = lo cobrado (${eur(cobradoCon(destinoDe(c)!.id, p))})`,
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
      if (c.pactarConLoCobrado && destino && !destino.precioPactado) {
        const total = cobradoCon(destino.id, p)
        const limpieza = Math.min(destino.cleaningFee || 0, total)
        updateReservation(destino.id, {
          basePrice: Math.round((total - limpieza) * 100) / 100, cleaningFee: limpieza, discountPct: 0, total,
          precioPactado: { motivo: c.pactarConLoCobrado, por: usuarioActual() ?? undefined, fecha: today() },
        })
        const despues = payments.map(x => x.id === p.id ? { ...x, reservationId: destino.id } : x)
        ajustaPendiente(destino.id, total, despues, addPayment, updatePayment)
      }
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
