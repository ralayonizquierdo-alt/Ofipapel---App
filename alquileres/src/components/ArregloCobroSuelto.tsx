import { useState } from 'react'
import { ClipboardCheck, AlertTriangle } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { COBROS_SUELTOS, planSuelto, type PlanSuelto } from '../lib/arregloCobroSuelto'
import { ajustaPendiente } from '../lib/pendiente'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Un cobro suelto que unimos nosotros (ver lib/arregloCobroSuelto.ts). Se
 * propone la estancia y se aplica con un botón; desaparece en cuanto el cobro
 * deja de estar suelto.
 */
export default function ArregloCobroSuelto() {
  const { reservations, payments, apartments } = useData()
  const planes = COBROS_SUELTOS.map(c => planSuelto(c, reservations, payments)).filter(p => p.cobro)
  if (!planes.length) return null
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  return <>{planes.map(p => <Caso key={p.cobro!.id} plan={p} nombre={nombre} />)}</>
}

function Caso({ plan, nombre }: { plan: PlanSuelto; nombre: (id: string) => string }) {
  const { payments, updatePayment, addPayment, anotaVolcado } = useData()
  const [aplicando, setAplicando] = useState(false)
  const { caso, cobro, destino, cercanas, exactas } = plan
  if (!cobro) return null
  const estancia = (r: { checkIn: string; checkOut: string }) => `del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`
  const titulo = `${nombre(caso.aptPago)} — cobro de ${eur(cobro.amount)} del ${formatDate(caso.fecha)} sin reserva: es la limpieza de su estancia`

  function aplicar() {
    if (!destino || !cobro) return
    const que = `Los ${eur(cobro.amount)} (${cobro.entryNumber}) pasan a la estancia del ${nombre(caso.aptDestino)} ${estancia(destino.r)}`
    if (!confirm(`¿Aplicar?\n\n${que}`)) return
    setAplicando(true)
    try {
      updatePayment(cobro.id, { reservationId: destino.r.id, apartmentId: destino.r.apartmentId, sinRevisar: false })
      const despues = payments.map(p => p.id === cobro.id ? { ...p, reservationId: destino.r.id } : p)
      ajustaPendiente(destino.r.id, destino.r.total, despues, addPayment, updatePayment)
      anotaVolcado({ origen: 'correcciones', reservas: 1, year: Number(caso.fecha.slice(0, 4)), resumen: que + '.' })
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          <p className="font-semibold text-slate-800 text-sm">{titulo}</p>
        </div>
        {destino && (
          // Colores escritos a mano: en el ordenador de Luis los de Tailwind no se pintan.
          <button onClick={aplicar} disabled={aplicando}
            style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
            className="px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50 whitespace-nowrap">
            {aplicando ? 'Aplicando…' : 'Aplicar'}
          </button>
        )}
      </div>
      {destino ? (
        <p className="px-4 py-3 text-sm text-slate-700">
          · Vuelve a la estancia del {nombre(caso.aptDestino)} {estancia(destino.r)}: es su limpieza (va en el mes de
          entrada y el pago de agosto no la incluyó). Le faltaba {eur(destino.falta)}; quedará en {eur(destino.falta - cobro.amount)}.
        </p>
      ) : (
        <div className="px-4 py-3 text-sm text-amber-900 bg-amber-50">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle size={14} className="shrink-0" />
            {exactas === 0
              ? `No encuentro la estancia del ${nombre(caso.aptDestino)} en curso el ${formatDate(caso.fecha)}: no toco nada.`
              : `Hay ${exactas} estancias del ${nombre(caso.aptDestino)} en curso el ${formatDate(caso.fecha)}: no sé cuál, no toco nada.`}
          </p>
          {cercanas.length > 0 && (
            <ul className="mt-1 ml-6 list-disc">
              {cercanas.map(c => <li key={c.r.id}>{estancia(c.r)} · le falta {eur(c.falta)}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
