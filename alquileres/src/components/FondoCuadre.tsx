import { ChevronRight, Scale } from 'lucide-react'
import { alFondo, LIMITE_FONDO, saldoFondo, type Reclamacion } from '../lib/reclamaciones'
import { formatDateShort } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { Reservation } from '../types'

const conSigno = (n: number) => `${n < 0 ? '−' : '+'}${num(Math.abs(n), 2)} €`

/**
 * El fondo de cuadre (Luis, 02/12/2026): las diferencias pequeñas con la
 * agencia, de más y de menos, en un solo saldo en vez de un aviso por cada una.
 * Y las regularizadas (03/12/2026), de cualquier importe, que no se reclaman.
 * No guarda nada ni cambia ningún importe: sale de lib/reclamaciones.ts.
 */
export default function FondoCuadre({ lista, nombreApt, onAbrir }: {
  lista: Reclamacion[]
  nombreApt: (id: string) => string
  onAbrir: (r: Reservation) => void
}) {
  const suyas = alFondo(lista).sort((a, b) => b.r.checkIn.localeCompare(a.r.checkIn))
  if (suyas.length === 0) return null
  const saldo = saldoFondo(lista)
  const regularizadas = suyas.filter(x => x.regularizada).length
  const pequenas = suyas.length - regularizadas
  return (
    <details className="mb-6 bg-white rounded-xl border border-slate-200">
      <summary className="cursor-pointer px-4 py-3 flex items-center gap-2 flex-wrap text-sm text-slate-700">
        <Scale size={16} className="text-slate-500 shrink-0" />
        <b>Fondo de cuadre</b>
        <span className="text-slate-500">
          {pequenas > 0 && <>{pequenas} {pequenas === 1 ? 'diferencia' : 'diferencias'} de {LIMITE_FONDO} € o menos</>}
          {pequenas > 0 && regularizadas > 0 && ' · '}
          {regularizadas > 0 && <>{regularizadas} {regularizadas === 1 ? 'regularizada' : 'regularizadas'}</>}
        </span>
        <span className={`ml-auto font-bold tabular-nums ${saldo < 0 ? 'text-red-700' : 'text-green-700'}`}>
          {conSigno(saldo)} {saldo < 0 ? 'en contra' : 'a tu favor'}
        </span>
      </summary>
      <div className="divide-y divide-slate-100 border-t border-slate-100">
        {suyas.map(x => (
          <button key={x.r.id} type="button" onClick={() => onAbrir(x.r)} title="Abrir el cuadre de esta estancia"
            className="w-full px-4 py-2.5 flex items-center gap-3 text-left text-sm hover:bg-slate-50">
            <span className="flex-1 min-w-0">
              <span className="font-medium text-slate-800">
                {nombreApt(x.r.apartmentId)} — {formatDateShort(x.r.checkIn)} al {formatDateShort(x.r.checkOut)}
              </span>
              <span className="block text-xs text-slate-500">toca {num(x.toca, 2)} € · cobrado {num(x.cobrado, 2)} €</span>
              {x.regularizada && x.r.regularizada && (
                <span className="block text-xs text-stone-700">
                  <span className="inline-block px-1.5 rounded border border-green-300 bg-green-100 text-green-800 font-semibold mr-1">Regularizada</span>
                  «{x.r.regularizada.motivo}»
                </span>
              )}
            </span>
            <span className={`font-semibold tabular-nums whitespace-nowrap ${x.diferencia < 0 ? 'text-red-700' : 'text-green-700'}`}>
              {conSigno(x.diferencia)}
            </span>
            <ChevronRight size={14} className="text-slate-400 shrink-0" />
          </button>
        ))}
      </div>
    </details>
  )
}
