import { useState } from 'react'
import { ClipboardCheck } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { notaConAcuerdo } from '../lib/limpieza50'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`
const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Reservas ya pagadas por la agencia con la limpieza de antes (Luis,
 * 28/12/2026: «pasa a reclamar el 104 y el 204 y quítalo de conformidades por
 * enviar»). La diferencia es de 15 € o menos e iría sola al fondo de cuadre;
 * con el acuerdo de la limpieza en las NOTAS, va a reclamar. Y como ya están
 * pagadas, dejan de pedir conformidad.
 *
 * Se localizan por apartamento y fechas; lo que falta sale de lo guardado (el
 * repositorio es público). Desaparece cuando ya está hecho.
 */
const RESERVAS = [
  { apt: '104', entrada: '2026-12-20', salida: '2026-12-28' },
  { apt: '204', entrada: '2026-12-23', salida: '2026-12-30' },
]

export default function ArregloReclamarLimpieza() {
  const { reservations, payments, apartments, updateReservation, anotaVolcado } = useData()
  const [aplicando, setAplicando] = useState(false)
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name || id
  const lista = RESERVAS.flatMap(f => {
    const r = reservations.find(x => x.apartmentId === f.apt && x.checkIn === f.entrada && x.checkOut === f.salida && x.status !== 'cancelada')
    if (!r) return []
    const cobrado = r2(payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0))
    const falta = r2(r.total - cobrado)
    const yaNota = (r.notaCuadre ?? '').includes('lo cambié a 50 €')
    if (cobrado <= 0 || falta < 1 || (yaNota && !r.pideConformidad)) return []
    return [{ r, cobrado, falta }]
  })
  if (!lista.length) return null

  const texto = (x: (typeof lista)[number]) =>
    `${nombre(x.r.apartmentId)} del ${formatDate(x.r.checkIn)} al ${formatDate(x.r.checkOut)}: pagado ${eur(x.cobrado)} de ${eur(x.r.total)}, faltan ${eur(x.falta)} → a reclamar y fuera de conformidades`

  function aplicar() {
    if (!confirm(`¿Aplicar?\n\n${lista.map(x => '· ' + texto(x)).join('\n')}`)) return
    setAplicando(true)
    try {
      for (const x of lista) updateReservation(x.r.id, { notaCuadre: notaConAcuerdo(x.r.notaCuadre), pideConformidad: false })
      anotaVolcado({ origen: 'correcciones', reservas: lista.length, year: 2026, resumen: 'Limpieza a reclamar (Luis, 28/12/2026): ' + lista.map(texto).join(' · ') })
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-blue-200 overflow-hidden mb-6">
      <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap">
        <p className="font-semibold text-slate-800 text-sm flex items-center gap-2">
          <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
          Limpieza de 50 € pagada con la de antes: a reclamar
        </p>
        {/* Colores escritos a mano, por si el navegador no pinta los de Tailwind. */}
        <button onClick={aplicar} disabled={aplicando} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
          className="px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap disabled:opacity-50">
          {aplicando ? 'Aplicando…' : 'Aplicar'}
        </button>
      </div>
      <ul className="px-4 py-3 text-sm text-slate-700 space-y-1">
        {lista.map(x => <li key={x.r.id}>· {texto(x)}</li>)}
      </ul>
    </div>
  )
}
