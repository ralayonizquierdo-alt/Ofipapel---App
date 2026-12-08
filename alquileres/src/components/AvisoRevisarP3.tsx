import { AlertTriangle } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Piso 3, estancia larga del 26/07/2025 al 30/06/2026, después de juntar sus
 * dos apuntes (Luis, 08/12/2026: «pásame aviso al dashboard para yo revisar
 * las fechas repetidas y ver con el cierre del año qué pasa con lo cobrado
 * de más»).
 *
 * Esta reserva no la vigilan los avisos de siempre (empezó antes de 2026), así
 * que el aviso va aparte. Recuerda lo que hay que mirar con el extracto del
 * banco: las fechas con más de un cobro y lo cobrado de más frente al precio
 * pactado. No cambia nada salvo una cosa, con su botón: la limpieza, que el
 * Piso 3 no lleva y que el arreglo del 08/12 dejó en 40 € dentro del total
 * (pasa a alojamiento; el total no cambia).
 *
 * Se quita con «Revisado» (queda en `revisado` de la reserva). Sin importes
 * escritos: el repositorio es público.
 */
const APT = 'P3'
const ENTRADA = '2025-07-26'
const SALIDA = '2026-06-30'
const MARCA = 'revisar-p3-fechas-repetidas'

export default function AvisoRevisarP3() {
  const { reservations, payments, updateReservation, anotaVolcado } = useData()
  const r = reservations.find(x => x.apartmentId === APT && x.checkIn === ENTRADA && x.checkOut === SALIDA && x.status !== 'cancelada')
  if (!r) return null
  const conLimpieza = (r.cleaningFee || 0) > 0
  if (r.revisado?.includes(MARCA) && !conLimpieza) return null

  const cobros = payments.filter(p => p.reservationId === r.id && p.received)
  const cobrado = Math.round(cobros.reduce((s, p) => s + p.amount, 0) * 100) / 100
  const diferencia = Math.round((cobrado - r.total) * 100) / 100
  const porFecha = new Map<string, number[]>()
  for (const p of cobros) {
    const f = p.paymentDate ?? ''
    porFecha.set(f, [...(porFecha.get(f) ?? []), p.amount])
  }
  const repetidas = [...porFecha.entries()].filter(([f, v]) => f && v.length > 1).sort(([a], [b]) => a.localeCompare(b))

  function quitarLimpieza() {
    if (!r || !confirm(`¿Poner la limpieza del Piso 3 a 0? Los ${eur(r.cleaningFee)} pasan a alojamiento; el total (${eur(r.total)}) no cambia.`)) return
    updateReservation(r.id, { cleaningFee: 0, basePrice: r.total, discountPct: 0 })
    anotaVolcado({
      origen: 'correcciones', reservas: 1, year: 2025,
      resumen: `Piso 3 del ${formatDate(ENTRADA)} al ${formatDate(SALIDA)}: limpieza ${eur(r.cleaningFee)} → 0 (el Piso 3 va sin limpieza); el total no cambia.`,
    })
  }
  function revisado() {
    if (!r || !confirm('¿Dar por revisado el Piso 3? El aviso desaparece; no se cambia ningún importe.')) return
    updateReservation(r.id, { revisado: [...(r.revisado ?? []), MARCA] })
  }

  // Colores escritos a mano: en el ordenador de Luis los de Tailwind no se pintan.
  const boton = { background: '#ffffff', color: '#78350f', border: '2px solid #d97706' }
  return (
    <div className="rounded-xl border-2 overflow-hidden mb-6" style={{ borderColor: '#d97706', background: '#fffbeb' }}>
      <div className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ borderBottom: '1px solid #fcd34d' }}>
        <p className="font-semibold text-sm flex items-center gap-2" style={{ color: '#78350f' }}>
          <AlertTriangle size={18} className="shrink-0" />
          Piso 3 ({formatDate(ENTRADA)} al {formatDate(SALIDA)}): pendiente de revisar con el extracto del banco
        </p>
        {!r.revisado?.includes(MARCA) && (
          <button type="button" onClick={revisado} style={boton} className="px-3 py-1.5 rounded-lg text-sm font-bold whitespace-nowrap">
            ✓ Revisado
          </button>
        )}
      </div>
      <ol className="px-4 py-3 text-sm space-y-2 list-decimal ml-5" style={{ color: '#451a03' }}>
        {conLimpieza && (
          <li>
            Lleva <b>{eur(r.cleaningFee)} de limpieza</b> y el Piso 3 va sin limpieza.{' '}
            <button type="button" onClick={quitarLimpieza} style={{ background: '#2563eb', color: '#ffffff', border: '2px solid #1e40af' }}
              className="ml-1 px-3 py-1 rounded-lg text-sm font-bold whitespace-nowrap">
              Poner la limpieza a 0
            </button>
          </li>
        )}
        {repetidas.length > 0 && (
          <li>
            <b>Fechas con más de un cobro</b> (una agencia paga uno al mes: ¿fecha mal tecleada o cobro anotado dos veces?):
            <ul className="mt-1 ml-4 list-disc">
              {repetidas.map(([f, v]) => <li key={f}>{formatDate(f)}: {v.map(eur).join(' + ')}</li>)}
            </ul>
          </li>
        )}
        {Math.abs(diferencia) >= 0.01 && (
          <li>
            {diferencia > 0
              ? <>Cobrado <b>{eur(diferencia)} de más</b></>
              : <>Faltan <b>{eur(-diferencia)}</b></>}
            {' '}({cobros.length} cobros, {eur(cobrado)}, frente al precio pactado de {eur(r.total)}). Verlo con el cierre del año.
          </li>
        )}
      </ol>
    </div>
  )
}
