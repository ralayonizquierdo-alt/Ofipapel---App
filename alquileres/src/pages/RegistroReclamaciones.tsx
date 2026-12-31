import { useMemo, useState } from 'react'
import { Copy, Printer } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import PageHeader from '../components/ui/PageHeader'
import Operativa from '../components/Operativa'
import { OPERATIVA_RECLAMACIONES } from '../lib/operativas'
import {
  imprimePendientes, pendientesDeCobro, registroReclamaciones, textoPendientes, type EstadoReclamada,
} from '../lib/registroReclamaciones'
import { copiarTexto } from '../lib/copiarTexto'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`
const ESTADO: Record<EstadoReclamada, { texto: string; clase: string }> = {
  pendiente: { texto: 'Pendiente de cobro', clase: 'bg-sky-100 text-sky-900' },
  cobrada: { texto: 'Cobrada', clase: 'bg-green-100 text-green-800' },
  regularizada: { texto: 'Al fondo de cuadre', clase: 'bg-stone-100 text-stone-700' },
  anulada: { texto: 'Reserva anulada', clase: 'bg-slate-100 text-slate-600' },
}

/** Todo lo reclamado a la agencia: lo pendiente y lo ya resuelto. Ver lib/registroReclamaciones.ts. */
export default function RegistroReclamaciones() {
  const { reservations, payments, prices, offerPrices, apartments } = useData()
  const navigate = useNavigate()
  const [copiado, setCopiado] = useState(false)
  const lista = useMemo(() => registroReclamaciones(reservations, payments, prices, offerPrices),
    [reservations, payments, prices, offerPrices])
  const pendientes = pendientesDeCobro(lista)
  const filas = [...pendientes, ...lista.filter(x => x.estado !== 'pendiente')]
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name ?? id
  const boton = 'flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-50'

  return (
    <div className="p-6">
      <PageHeader
        title="Registro de reclamaciones"
        subtitle={`${pendientes.length} ${pendientes.length === 1 ? 'pendiente' : 'pendientes'} de cobro · ${eur(pendientes.reduce((s, x) => s + x.falta, 0))}`}
        actions={<>
          <button type="button" disabled={!pendientes.length} className={`${boton} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
            onClick={async () => {
              const bien = await copiarTexto(textoPendientes(pendientes, nombre))
              setCopiado(bien)
              if (!bien) window.alert('El navegador no ha dejado copiar. Prueba con «Imprimir pendientes de cobro».')
            }}>
            <Copy size={15} /> {copiado ? 'Copiado: pégalo en WhatsApp' : 'Copiar para WhatsApp'}
          </button>
          <button type="button" disabled={!pendientes.length} onClick={() => imprimePendientes(pendientes, nombre)}
            className={`${boton} bg-blue-600 text-white hover:bg-blue-700`}>
            <Printer size={15} /> Imprimir pendientes de cobro
          </button>
        </>}
      />
      <Operativa titulo="Registro de reclamaciones" reglas={OPERATIVA_RECLAMACIONES} />
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 divide-y divide-slate-100">
        {!filas.length && <p className="p-6 text-sm text-slate-500 text-center">Todavía no se ha enviado ninguna reclamación.</p>}
        {filas.map(x => (
          <button key={x.r.id} type="button" onClick={() => navigate('/dashboard', { state: { abrirCuadre: x.r.id } })}
            title="Ver el cuadre de la reserva"
            className="w-full text-left px-4 py-3 flex items-center gap-x-4 gap-y-1 flex-wrap hover:bg-slate-50">
            <span className="flex-1 basis-56 min-w-0">
              <span className="block text-sm font-semibold text-slate-800">{nombre(x.r.apartmentId)}</span>
              <span className="block text-xs text-slate-500">Reserva del {formatDate(x.r.checkIn)} al {formatDate(x.r.checkOut)}</span>
            </span>
            <span className="text-sm text-slate-700">Reclamada el <b>{formatDate(x.enviada)}</b></span>
            <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${ESTADO[x.estado].clase}`}>
              {ESTADO[x.estado].texto}{x.cobradaEl ? ` el ${formatDate(x.cobradaEl)}` : ''}
            </span>
            <span className="text-sm font-bold tabular-nums w-24 text-right text-slate-800">
              {x.estado === 'pendiente' ? eur(x.falta) : x.importe ? eur(x.importe) : '—'}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
