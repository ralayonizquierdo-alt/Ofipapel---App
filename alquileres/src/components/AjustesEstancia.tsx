import { useState } from 'react'
import { useData } from '../contexts/DataContext'
import { ajustaPendiente } from '../lib/pendiente'
import { importeSegunTarifa } from '../lib/precioReserva'
import { calculaProlongacion, cambiosDeSalida } from '../lib/prolongacion'
import { usuarioActual } from '../lib/auth'
import DesgloseProlongacion from './DesgloseProlongacion'
import { formatDate, getNights, today } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Reservation } from '../types'

const dec = (n: number) => num(n, 2)
const aNumero = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))

/**
 * Dos cosas que la agencia manda por WhatsApp y cambian el cuadre de una
 * estancia (Luis, 03/12/2026):
 *
 *  · **Gasto descontado**: «un recibo de una reparación urgente que me descuenta
 *    del pago de un apartamento». Lo descontado cuenta como cobrado de la reserva
 *    (la agencia lo pagó con nuestro dinero) y va a Gastos con su motivo.
 *  · **Prolongar la estancia**: «el cliente del 105 prolonga estancia hasta el
 *    15/12/26». Cambia la salida, las noches y el importe, que se propone por la
 *    tarifa y se puede cambiar.
 */
export default function AjustesEstancia({ r, nombre }: { r: Reservation; nombre: string }) {
  const {
    reservations, payments, expenses, addPayment, updatePayment, deletePayment, addExpense, deleteExpense,
    updateReservation, anotaVolcado, prices, offerPrices,
  } = useData()
  const year = Number(r.checkIn.slice(0, 4))
  const estancia = `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`

  // ── Gasto descontado por la agencia ──
  const [importe, setImporte] = useState('')
  const [fecha, setFecha] = useState(today())
  const [motivo, setMotivo] = useState('')
  const descuentos = payments.filter(p => p.reservationId === r.id && p.descuento)
  const cantidad = aNumero(importe)
  const valeDescuento = cantidad > 0 && !!motivo.trim()

  function descontar() {
    if (!valeDescuento) return
    const gasto = addExpense({
      apartmentId: r.apartmentId, expenseDate: fecha, expenseType: 'otro', amount: cantidad,
      description: `Descontado por la agencia del pago de la reserva ${estancia}: ${motivo.trim()}`,
      supplier: 'Agencia (descontado del cobro)',
    })
    const cobro = addPayment({
      reservationId: r.id, apartmentId: r.apartmentId, amount: cantidad, received: true, paymentDate: fecha,
      paymentMethod: 'otro', descuento: { gastoId: gasto.id, motivo: motivo.trim() },
    })
    ajustaPendiente(r.id, r.total, [...payments, cobro], addPayment, updatePayment)
    anotaVolcado({
      origen: 'correcciones', reservas: 1, year,
      resumen: `${estancia}: la agencia descuenta ${dec(cantidad)} € del pago — ${motivo.trim()}. Va a Gastos.`,
    })
    setImporte('')
    setMotivo('')
  }
  function quitarDescuento(id: string) {
    const p = payments.find(x => x.id === id)
    if (!p?.descuento || !confirm(`¿Quitar el descuento de ${dec(p.amount)} € y su gasto?`)) return
    if (expenses.some(e => e.id === p.descuento!.gastoId)) deleteExpense(p.descuento.gastoId)
    deletePayment(p.id)
    ajustaPendiente(r.id, r.total, payments.filter(x => x.id !== p.id), addPayment, updatePayment)
    anotaVolcado({
      origen: 'correcciones', reservas: 1, year,
      resumen: `${estancia}: se quita el descuento de ${dec(p.amount)} € (${p.descuento.motivo}) y su gasto`,
    })
  }

  // ── Prolongar o acortar la estancia ──
  // Prolongar: la regla de Luis (lib/prolongacion.ts). Acortar: por tarifa, como antes.
  const [salida, setSalida] = useState('')
  const [nuevoImporte, setNuevoImporte] = useState('')
  const noches = salida > r.checkIn ? getNights(r.checkIn, salida) : 0
  const alarga = !!salida && salida > r.checkOut
  const calculo = alarga ? calculaProlongacion(r, salida, prices, offerPrices) : null
  const porTarifa = alarga ? calculo?.total ?? null
    : noches > 0 ? importeSegunTarifa({ ...r, nights: noches }, prices, offerPrices) : null
  const pisa = noches > 0 ? reservations.find(x => x.id !== r.id && x.apartmentId === r.apartmentId
    && x.status !== 'cancelada' && x.checkIn < salida && x.checkOut > r.checkIn) : undefined
  const importeFinal = nuevoImporte.trim() ? aNumero(nuevoImporte) : porTarifa
  const valeSalida = noches > 0 && salida !== r.checkOut && !!importeFinal && importeFinal > 0 && !pisa

  function elegirSalida(v: string) {
    setSalida(v)
    setNuevoImporte('')
  }
  function prolongar() {
    if (!valeSalida || !importeFinal) return
    const antes = { salida: r.checkOut, total: r.total }
    updateReservation(r.id, cambiosDeSalida(r, salida, importeFinal, usuarioActual() ?? undefined))
    ajustaPendiente(r.id, importeFinal, payments, addPayment, updatePayment)
    anotaVolcado({
      origen: alarga ? 'prolongacion' : 'edicion', reservas: 1, year,
      resumen: `${nombre} del ${formatDate(r.checkIn)}: ${alarga ? 'prolonga' : 'acorta'} la estancia, salida `
        + `${formatDate(antes.salida)} → ${formatDate(salida)} (${noches} noches), importe ${dec(antes.total)} € → ${dec(importeFinal)} €`,
    })
    setSalida('')
    setNuevoImporte('')
  }

  const caja = 'rounded-lg border border-slate-200 bg-white print:hidden'
  const campo = 'border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white'
  return (
    <div className="space-y-2">
      <details className={caja} open={descuentos.length > 0 || undefined}>
        <summary className="cursor-pointer px-3 py-2 text-sm text-slate-700">
          🔧 La agencia descuenta un gasto del pago (reparación urgente…)
          {descuentos.length > 0 && <b> · {dec(descuentos.reduce((s, p) => s + p.amount, 0))} € descontados</b>}
        </summary>
        <div className="px-3 pb-3 space-y-2">
          {descuentos.map(p => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 text-sm rounded border border-slate-200 bg-slate-50 px-2 py-1.5">
              <b>{dec(p.amount)} €</b>
              <span className="text-slate-500">{formatDate(p.paymentDate)}</span>
              <span className="flex-1 min-w-[10rem]">«{p.descuento!.motivo}» · en Gastos</span>
              <button type="button" onClick={() => quitarDescuento(p.id)} className="text-xs text-red-700 hover:underline">Quitar</button>
            </div>
          ))}
          <form className="space-y-2" onSubmit={e => { e.preventDefault(); descontar() }}>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="desc-importe" className="text-sm text-slate-700">Importe:</label>
              <input id="desc-importe" inputMode="decimal" value={importe} onChange={e => setImporte(e.target.value)}
                placeholder="0,00" className={`${campo} w-28 text-right`} />
              <span className="text-sm">€</span>
              <label htmlFor="desc-fecha" className="text-sm text-slate-700 ml-2">Fecha:</label>
              <input id="desc-fecha" type="date" value={fecha} onChange={e => setFecha(e.target.value)} className={campo} />
            </div>
            <label htmlFor="desc-motivo" className="block text-sm text-slate-700">Motivo:</label>
            <textarea id="desc-motivo" value={motivo} onChange={e => setMotivo(e.target.value)} rows={2}
              placeholder="Reparación urgente del calentador; recibo de la agencia del 02/12/2026"
              className={`${campo} w-full`} />
            <button type="submit" disabled={!valeDescuento}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-slate-700 text-white hover:bg-slate-800 disabled:opacity-40">
              Descontar del cobro y pasar a Gastos
            </button>
          </form>
        </div>
      </details>

      {r.status !== 'cancelada' && (
        <details className={caja}>
          <summary className="cursor-pointer px-3 py-2 text-sm text-slate-700">
            📅 Prolongar o acortar la estancia (sale el {formatDate(r.checkOut)})
          </summary>
          <form className="px-3 pb-3 space-y-2" onSubmit={e => { e.preventDefault(); prolongar() }}>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="nueva-salida" className="text-sm text-slate-700">Nueva salida:</label>
              <input id="nueva-salida" type="date" value={salida} min={r.checkIn} onChange={e => elegirSalida(e.target.value)} className={campo} />
              {noches > 0 && <span className="text-sm text-slate-600">{noches} noches (antes {r.nights})</span>}
            </div>
            {calculo && <DesgloseProlongacion c={calculo} antes={r.total} />}
            {noches > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-700">
                  {alarga ? 'Con la prolongación' : 'Por tarifa'}: <b>{porTarifa ? `${dec(porTarifa)} €` : 'no hay tarifa'}</b> (antes {dec(r.total)} €).
                </span>
                <label htmlFor="nuevo-importe" className="text-slate-700">Importe:</label>
                <input id="nuevo-importe" inputMode="decimal" value={nuevoImporte} onChange={e => setNuevoImporte(e.target.value)}
                  placeholder={porTarifa ? dec(porTarifa) : '0,00'} className={`${campo} w-28 text-right`} />
                <span>€</span>
              </div>
            )}
            {pisa && (
              <p className="text-sm text-red-700">
                ⛔ Se pisa con la reserva del {formatDate(pisa.checkIn)} al {formatDate(pisa.checkOut)} en este apartamento.
              </p>
            )}
            <button type="submit" disabled={!valeSalida}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
              Guardar la nueva salida{importeFinal && noches > 0 ? ` · ${dec(importeFinal)} €` : ''}
            </button>
          </form>
        </details>
      )}
    </div>
  )
}
