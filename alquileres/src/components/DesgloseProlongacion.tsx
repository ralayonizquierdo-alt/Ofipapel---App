import type { CalculoProlongacion } from '../lib/prolongacion'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const dec = (n: number) => num(n, 2)

/**
 * La cuenta de una prolongación, para que se vea de dónde sale el importe antes
 * de guardarla: cada tramo con sus noches, su precio por noche y por qué ese
 * precio (el de la estancia o la tarifa de otra temporada). La usan la ficha del
 * cuadre y el pegado de WhatsApp.
 */
export default function DesgloseProlongacion({ c, antes }: { c: CalculoProlongacion; antes: number }) {
  return (
    <div className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-sm space-y-0.5">
      <div className="font-semibold text-sky-900">
        ➕ Prolongación del {formatDate(c.desde)} al {formatDate(c.hasta)} · {c.noches} noche{c.noches === 1 ? '' : 's'}
      </div>
      {c.partes.map((p, i) => (
        <div key={i} className="flex flex-wrap gap-x-2 text-slate-700">
          <span>{p.noches} × {dec(p.porNoche)} € = <b>{dec(p.importe)} €</b></span>
          <span className="text-slate-500">
            {p.origen === 'misma' ? `${p.temporada}: al precio por noche de la estancia` : `${p.temporada}: tarifa de esa temporada`}
          </span>
        </div>
      ))}
      {c.importe === null
        ? <div className="text-red-700">⛔ Alguna noche cae en una temporada sin tarifa: pon el importe a mano.</div>
        : <div className="text-slate-700">Reserva: {dec(antes)} € + {dec(c.importe)} € = <b>{dec(c.total ?? 0)} €</b> (la limpieza no se cobra otra vez)</div>}
    </div>
  )
}
