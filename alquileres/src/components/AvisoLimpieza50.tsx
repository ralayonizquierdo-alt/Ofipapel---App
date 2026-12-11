import { useMemo, useState } from 'react'
import { useData } from '../contexts/DataContext'
import { LIMPIEZA_NUEVA, notaConAcuerdo, reservasConLimpiezaVieja } from '../lib/limpieza50'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Reservas de la agencia metidas desde el 18/11/2026 con la limpieza a 40 €
 * (Luis, 11/12/2026: «fecha de las reservas a partir del día 18/11, muéstrame en
 * avisos aquellas que no cumplan»). Ver lib/limpieza50.ts.
 *
 * Nada se corrige solo: se corrigen las marcadas. Al corregir, la limpieza pasa
 * a 50 €, el importe sube lo mismo y la diferencia queda pendiente de cobro, que
 * es lo que luego se reclama a la agencia, y en las NOTAS del cuadre se añade el
 * texto del acuerdo de Nazaret.
 */
export default function AvisoLimpieza50() {
  const { reservations, payments, apartments, updateReservation, addPayment, updatePayment, anotaVolcado } = useData()
  const lista = useMemo(() => reservasConLimpiezaVieja(reservations, payments), [reservations, payments])
  /** Las que NO se quieren corregir (por defecto, todas marcadas). */
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [ahoraNo, setAhoraNo] = useState(false)
  const [hecho, setHecho] = useState('')

  if (hecho && !lista.length) {
    return <p className="mb-6 rounded-xl border border-green-300 bg-green-50 px-4 py-3 text-sm font-medium text-green-900">✓ {hecho}. Quedan apuntadas en el Registro.</p>
  }
  if (!lista.length || ahoraNo) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name ?? id
  const marcadas = lista.filter(x => !fuera.has(x.r.id))

  function corregir() {
    for (const x of marcadas) {
      updateReservation(x.r.id, { cleaningFee: LIMPIEZA_NUEVA, total: x.correcto, notaCuadre: notaConAcuerdo(x.r.notaCuadre) })
      // El pendiente de cobro se ajusta como al editar la reserva a mano.
      const pendiente = Math.round((x.correcto - x.cobrado) * 100) / 100
      const sinCobrar = payments.filter(p => p.reservationId === x.r.id && !p.received)
      if (sinCobrar.length === 0) {
        if (pendiente > 0.005) addPayment({ reservationId: x.r.id, amount: pendiente, received: false })
      } else {
        updatePayment(sinCobrar[0].id, { amount: Math.max(0, pendiente) })
        sinCobrar.slice(1).forEach(p => updatePayment(p.id, { amount: 0 }))
      }
    }
    anotaVolcado({
      origen: 'correcciones', reservas: marcadas.length,
      resumen: `Limpieza a ${LIMPIEZA_NUEVA} € desde el 18/11/2026 (acuerdo con Nazaret): `
        + marcadas.map(x => `${nombre(x.r.apartmentId)} ${formatDate(x.r.checkIn)}: ${eur(x.actual)} → ${eur(x.correcto)}`).join(' · '),
    })
    setHecho(`${marcadas.length} ${marcadas.length === 1 ? 'reserva corregida' : 'reservas corregidas'} a ${LIMPIEZA_NUEVA} € de limpieza`)
    setFuera(new Set())
  }

  return (
    <div className="mb-6 rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3" translate="no">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-amber-900">
            🧹 Limpieza a {LIMPIEZA_NUEVA} € desde el 18/11/2026 (acuerdo con Nazaret)
          </p>
          <p className="text-sm text-amber-800">
            {lista.length === 1 ? '1 reserva metida' : `${lista.length} reservas metidas`} desde esa fecha {lista.length === 1 ? 'lleva' : 'llevan'} menos de {LIMPIEZA_NUEVA} €:
          </p>
          <ul className="mt-2 space-y-1">
            {lista.map(x => {
              const marcada = !fuera.has(x.r.id)
              return (
                <li key={x.r.id}>
                  <label className={`flex flex-wrap items-baseline gap-x-2 text-sm text-slate-800 ${marcada ? '' : 'opacity-50'}`}>
                    <input type="checkbox" checked={marcada} className="self-center"
                      onChange={() => setFuera(f => { const n = new Set(f); if (n.has(x.r.id)) n.delete(x.r.id); else n.add(x.r.id); return n })} />
                    <b>{nombre(x.r.apartmentId)}</b>
                    <span className="text-slate-600">{formatDate(x.r.checkIn)}–{formatDate(x.r.checkOut)} · limpieza {eur(x.limpieza)}</span>
                    <span className="tabular-nums">{eur(x.actual)} → <b className="text-green-700">{eur(x.correcto)}</b></span>
                  </label>
                </li>
              )
            })}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={corregir} disabled={!marcadas.length}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-40">
              Corregir las marcadas ({marcadas.length})
            </button>
            <button type="button" onClick={() => setAhoraNo(true)}
              className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-amber-100">
              Ahora no
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
