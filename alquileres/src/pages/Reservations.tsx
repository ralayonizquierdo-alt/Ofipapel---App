import { useState, useEffect, useMemo } from 'react'
import { Plus, Pencil, Trash2, CheckCircle, Circle, ClipboardPaste, CalendarRange, Paperclip, FileText } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import type { Reservation, Apartment, PriceEntry, StayType, Channel, PaymentMethod } from '../types'
import { diaLocal, formatDate, getNights, isoDia, nombreTemporada, today } from '../lib/dateUtils'
import { calcTotal, buscaTarifa, stayTypeDays, lineasPrecio, cuentaPorPartes, TRAMO_LABEL, type Tramo } from '../lib/priceCalc'
import { ofertaDeReserva, nombreOferta } from '../lib/oferta'
import { limpiezaDe } from '../lib/limpieza'
import { estadoPrecio, importeSegunTarifa, textoDiferencia } from '../lib/precioReserva'
import { usuarioActual } from '../lib/auth'
import LimpiezaArenal from '../components/LimpiezaArenal'
import { EJERCICIO_APP } from '../lib/cuentas'
import Modal from '../components/ui/Modal'
import PageHeader from '../components/ui/PageHeader'
import PegarWhatsApp from '../components/PegarWhatsApp'
import ImportarReservas from '../components/ImportarReservas'
import ImportarAirbnb from '../components/ImportarAirbnb'
import { nombreDe, personasDe } from '../lib/huesped'
import { num, numSuelto } from '../lib/formato'
import Operativa from '../components/Operativa'
import FichaCuadre from '../components/FichaCuadre'
import { useEnHistorial } from '../lib/volver'
import { rutaDeTarifa } from '../lib/cuadreEstancia'
import { useRecordado } from '../lib/recordado'
import { porApartamento } from '../lib/apartamentos'
import { OPERATIVA_RESERVAS } from '../lib/operativas'

const STAY_LABELS: Record<StayType, string> = {
  '1semana': '1 Semana', '2semanas': '2 Semanas', '3semanas': '3 Semanas',
  '1mes': '1 Mes', 'directo': 'Directo/Largo', 'otro': 'Otro'
}
const TRAMOS: Tramo[] = ['1semana', '2semanas', '3semanas', '1mes']
const eur = (n: number) =>
  `${num(Number.isFinite(n) ? n : 0, 2)} €`
/** Descuento por pago en efectivo. Se aplica dure lo que dure la estancia. */
const DTO_EFECTIVO = 10
const CHANNEL_LABELS: Record<Channel, string> = {
  directo: 'Directo', inmobiliaria: 'Inmobiliaria', booking: 'Booking', airbnb: 'Airbnb', web: 'Web'
}
const STATUS_COLORS: Record<string, string> = {
  confirmada: 'bg-blue-100 text-blue-700',
  completada: 'bg-green-100 text-green-700',
  cancelada: 'bg-red-100 text-red-700',
  cobrada: 'bg-emerald-100 text-emerald-800',
}

export default function Reservations() {
  const { reservations, payments, apartments, prices, offerPrices } = useData()
  const [showForm, setShowForm] = useState(false)
  const [showPegar, setShowPegar] = useState(false)
  const [showCalendario, setShowCalendario] = useState(false)
  const [showAirbnb, setShowAirbnb] = useState(false)
  const [editing, setEditing] = useState<Reservation | null>(null)
  const [selectedRes, setSelectedRes] = useState<Reservation | null>(null)
  /**
   * La ficha de cuadre, al pinchar el «⚠️ no cuadra con tarifa» de una fila: ahí
   * se ve la tarifa, la cuenta y el enlace a Precios (Luis, 08/11/2026: «¿cuál
   * es la tarifa? ¿se puede acceder a la tarifa?»). Al volver, abierta otra vez.
   */
  const [ficha, setFicha] = useState<Reservation | null>(null)
  useEnHistorial('ficha', ficha?.id ?? null, id => setFicha(id ? reservations.find(r => r.id === id) ?? null : null))
  const [filterApt, setFilterApt] = useState('')
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()))
  const [ordenLista, setOrdenLista] = useRecordado<'fecha' | 'apartamento'>('reservas.orden', 'fecha')
  /**
   * Filtro por de dónde sale el importe (Luis, 06/11/2026): las de precio
   * pactado, con su motivo, y las que no cuadran con la tarifa sin constar como
   * pactadas, que son las que hay que revisar. Ver lib/precioReserva.ts.
   */
  const [searchParams, setSearchParams] = useSearchParams()
  // Del Dashboard se llega ya filtrado: «Ver todas» de los importes que no cuadran.
  const [filterPrecio, setFilterPrecio] = useState<'' | 'pactado' | 'descuadre'>(() => {
    const p = searchParams.get('precio')
    return p === 'pactado' || p === 'descuadre' ? p : ''
  })
  const hoy = today()
  /** De los años cerrados no se cuadra nada: ver el comentario de `suma`. */
  const cuadra = (r: Reservation) => Number(r.checkIn.slice(0, 4)) >= EJERCICIO_APP

  /**
   * Una reserva abierta desde otra pantalla (la ficha de cuadre, el Planning,
   * un aviso) devuelve allí al cerrarla o guardarla, no a la lista de Reservas
   * (Luis, 08/11/2026: «no es lógico, debe llevarme al recibo donde dice qué
   * pasa con este importe»). La ficha vuelve abierta: ver lib/volver.ts.
   */
  const [abiertaDesdeFuera, setAbiertaDesdeFuera] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    const editId = searchParams.get('edit')
    if (!editId || reservations.length === 0) return
    const res = reservations.find(r => r.id === editId)
    if (res) {
      setEditing(res)
      setShowForm(true)
      setAbiertaDesdeFuera(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, reservations])

  function cerrarFormulario() {
    setShowForm(false)
    if (!abiertaDesdeFuera) return
    setAbiertaDesdeFuera(false)
    // Solo si hay a dónde volver dentro de la aplicación.
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1)
  }

  /**
   * La ficha de la reserva, apuntada como abierta: al ir a la tarifa desde el
   * precio base, «← Volver» vuelve a ella (Luis, 02/12/2026).
   */
  useEnHistorial('editando', showForm && editing ? { id: editing.id, fuera: abiertaDesdeFuera } : null, v => {
    const res = v && reservations.find(r => r.id === v.id)
    if (!res) return
    setEditing(res)
    setShowForm(true)
    setAbiertaDesdeFuera(v.fuera)
  })

  const precioDe = useMemo(() => {
    const m = new Map(reservations.map(r => [r.id, estadoPrecio(r, prices, offerPrices)]))
    return (r: Reservation) => m.get(r.id)!
  }, [reservations, prices, offerPrices])

  const sinFiltroPrecio = reservations
    .filter(r => !filterApt || r.apartmentId === filterApt)
    .filter(r => !filterYear || r.checkIn.startsWith(filterYear) || r.checkOut.startsWith(filterYear))
  const cuantas = (tipo: 'pactado' | 'descuadre') => sinFiltroPrecio.filter(r => precioDe(r).tipo === tipo).length
  const filtered = sinFiltroPrecio
    .filter(r => !filterPrecio || precioDe(r).tipo === filterPrecio)
    // Por fecha (lo más reciente arriba) o por apartamento (Luis, 08/11/2026).
    .sort((a, b) => ordenLista === 'apartamento'
      ? porApartamento(a, b) || b.checkIn.localeCompare(a.checkIn)
      : b.checkIn.localeCompare(a.checkIn))

  const years = [...new Set(reservations.map(r => r.checkIn.slice(0, 4)))].sort((a, b) => b.localeCompare(a))

  // Sumas de lo que se está viendo, no del total de la base: el filtro de
  // apartamento y año está justo encima, y lo que se quiere es cuadrar ese
  // trozo contra el Excel sin ir sumando las filas a mano.
  // Lo que falta por cobrar y lo cobrado de más se suman por separado: si se
  // netean, 900 € sin cobrar de una y 900 € de más en otra dan cero y parece
  // que no hay nada que hacer, cuando hay dos cosas que hacer.
  //
  // Y solo cuentan las estancias del ejercicio en curso: las de años anteriores
  // llevan el importe estimado que trajo el calendario de colores —muchas,
  // cero— mientras que sus cobros son los reales del Excel. Restar lo uno de lo
  // otro no significa nada.
  const suma = filtered.reduce((a, r) => {
    if (r.status === 'cancelada' || !cuadra(r)) return a
    const cobrado = payments
      .filter(p => p.reservationId === r.id && p.received)
      .reduce((x, p) => x + p.amount, 0)
    const saldo = r.total - cobrado
    return {
      noches: a.noches + r.nights,
      total: a.total + r.total,
      cobrado: a.cobrado + cobrado,
      falta: a.falta + (saldo > 0.005 ? saldo : 0),
      aFavor: a.aFavor + (saldo < -0.005 ? -saldo : 0),
    }
  }, { noches: 0, total: 0, cobrado: 0, falta: 0, aFavor: 0 })
  const redondea = (n: number) => Math.round(n * 100) / 100
  
  const sumaFalta = redondea(suma.falta)
  const sumaAFavor = redondea(suma.aFavor)

  function getAptName(id: string) { return apartments.find(a => a.id === id)?.name || id }
  function getPaid(r: Reservation) {
    return payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0)
  }
  function getPaymentMethods(r: Reservation): string {
    const rp = payments.filter(p => p.reservationId === r.id && p.received && p.paymentMethod)
    if (rp.length === 0) return '—'
    const labels: Record<string, string> = { efectivo: 'Efectivo', transferencia: 'Transfer.', otro: 'Otro' }
    const methods = [...new Set(rp.map(p => p.paymentMethod))]
    return methods.map(m => labels[m!] || m!).join('+')
  }

  return (
    <div className="p-6">
      {/* El Arenal va sin limpieza: si alguna la lleva, se avisa y se quita. */}
      <LimpiezaArenal />
      <PageHeader
        title="Reservas"
        subtitle={`${filtered.length} reservas · ${suma.noches} noches · ${eur(suma.total)}`
          + (sumaFalta > 0 ? ` · falta por cobrar ${eur(sumaFalta)}` : '')
          + (sumaAFavor > 0 ? ` · ${eur(sumaAFavor)} cobrados de más` : '')
          + (!sumaFalta && !sumaAFavor ? ' · todo cobrado' : '')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setShowCalendario(true)}
              title="Sustituir todas las reservas por las del calendario anual"
              className="flex items-center gap-2 px-3 py-2 text-sm text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-100 whitespace-nowrap">
              <CalendarRange size={16} /> Cargar calendario
            </button>
            <button onClick={() => setShowAirbnb(true)}
              title="Informe anual de la gestora del Arenal: pone el importe neto a las reservas de Airbnb"
              className="flex items-center gap-2 px-3 py-2 text-sm text-slate-500 hover:text-slate-700 rounded-lg hover:bg-slate-100 whitespace-nowrap">
              <FileText size={16} /> Informe<span className="hidden sm:inline"> de Airbnb</span>
            </button>
            <button onClick={() => setShowPegar(true)}
              className="flex items-center gap-2 px-4 py-2 border border-slate-200 bg-white text-slate-700 rounded-lg text-sm font-medium hover:border-blue-300 whitespace-nowrap">
              <ClipboardPaste size={16} /> Pegar<span className="hidden sm:inline"> desde WhatsApp</span>
            </button>
            <button onClick={() => { setEditing(null); setShowForm(true) }}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 whitespace-nowrap">
              <Plus size={16} /> Nueva<span className="hidden sm:inline"> reserva</span>
            </button>
          </div>
        }
      />
      <Operativa titulo="Reservas" reglas={OPERATIVA_RESERVAS} />

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-5">
        <select value={filterApt} onChange={e => setFilterApt(e.target.value)}
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700">
          <option value="">Todos los apartamentos</option>
          {apartments.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select value={filterYear} onChange={e => setFilterYear(e.target.value)}
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700">
          <option value="">Todos los años</option>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <select value={filterPrecio} onChange={e => setFilterPrecio(e.target.value as typeof filterPrecio)}
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700">
          <option value="">Todos los precios</option>
          <option value="pactado">🔵 Precio pactado ({cuantas('pactado')})</option>
          <option value="descuadre">⚠️ No cuadran con la tarifa ({cuantas('descuadre')})</option>
        </select>
        <select value={ordenLista} onChange={e => setOrdenLista(e.target.value as typeof ordenLista)}
          aria-label="Ordenar la lista"
          className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-700">
          <option value="fecha">Ordenar por fecha</option>
          <option value="apartamento">Ordenar por apartamento</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Apartamento</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Entrada</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Salida</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Noches</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Tipo</th>
              <th className="text-right py-3 px-4 font-medium text-slate-600">Total</th>
              <th className="text-right py-3 px-4 font-medium text-slate-600">Cobrado</th>
              <th className="text-right py-3 px-4 font-medium text-slate-600">Pendiente</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Forma pago</th>
              <th className="text-left py-3 px-4 font-medium text-slate-600">Estado</th>
              <th className="py-3 px-4"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(r => {
              const paid = getPaid(r)
              const pending = cuadra(r) ? r.total - paid : 0
              // Estancia terminada y sin cobrar del todo: eso ya no es «queda
              // por cobrar», es un descubierto. Se pinta en rojo.
              const vencida = r.status !== 'cancelada' && r.checkOut < hoy
              const displayStatus = (r.status === 'confirmada' && r.total > 0 && paid >= r.total) ? 'cobrada' : r.status
              return (
                <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50 cursor-pointer"
                  onClick={() => setSelectedRes(r)}>
                  <td className="py-3 px-4 font-medium text-slate-700">{getAptName(r.apartmentId)}</td>
                  <td className="py-3 px-4 text-slate-600">{formatDate(r.checkIn)}</td>
                  <td className="py-3 px-4 text-slate-600">{formatDate(r.checkOut)}</td>
                  <td className="py-3 px-4 text-slate-600">{r.nights}N</td>
                  <td className="py-3 px-4 text-slate-500 text-xs">{STAY_LABELS[r.stayType]}</td>
                  {/* Si el importe sale de una tarifa de oferta se dice aquí:
                      si no, un precio más bajo de lo normal parece un error
                      (lo pidió el propietario el 26/10/2026). */}
                  <td className="py-3 px-4 text-right font-semibold text-slate-800 tabular-nums">
                    {eur(r.total)}
                    {(() => {
                      // Una sola marca por fila: el precio pactado o el descuadre
                      // dicen más que «hay oferta», que solo se enseña si no hay otra.
                      const p = precioDe(r)
                      if (p.tipo === 'pactado') return (
                        <span title={`Precio pactado: «${p.pactado.motivo}»`}
                          className="block text-[10px] font-medium text-blue-700">🔵 pactado</span>
                      )
                      if (p.tipo === 'descuadre') return (
                        <button type="button"
                          onClick={e => { e.stopPropagation(); setFicha(r) }}
                          title={`Por tarifa serían ${eur(p.esperado)}: ${textoDiferencia(p.diferencia, eur)}. No consta como precio pactado. Pincha para ver la tarifa y la cuenta.`}
                          className="block ml-auto text-[10px] font-medium text-amber-700 underline decoration-dotted hover:text-amber-900">
                          ⚠️ no cuadra con tarifa
                        </button>
                      )
                      const of = ofertaDeReserva(r, prices, offerPrices)
                      if (!of) return null
                      return (
                        <span
                          title={of.cuadra
                            ? `Precio de la tarifa de oferta «${nombreOferta(of.oferta)}»`
                            : `Hay una tarifa de oferta «${nombreOferta(of.oferta)}» para ese mes (${eur(of.total)}), pero este importe no sale de ella`}
                          className={`block text-[10px] font-medium ${of.cuadra ? 'text-violet-700' : 'text-amber-700'}`}>
                          🏷️ {of.cuadra ? 'oferta' : 'hay oferta'}
                        </span>
                      )
                    })()}
                  </td>
                  <td className="py-3 px-4 text-right text-slate-600 tabular-nums">
                    {eur(paid)}
                  </td>
                  {/* Lo que falta por cobrar, en su propia columna y con su
                      color. Antes iba de refilón entre paréntesis junto a lo
                      cobrado y se pasaba por alto: una estancia pagada de menos
                      parecía pagada. */}
                  <td className="py-3 px-4 text-right tabular-nums">
                    {pending > 0.005 ? (
                      <span className={`font-semibold ${vencida && pending > 0.005 ? 'text-red-600' : 'text-amber-700'}`}>
                        {eur(pending)}
                      </span>
                    ) : pending < -0.005 ? (
                      /* Han pagado de más: no es un pendiente en negativo. La
                         estancia está cuadrada y el sobrante se queda; se
                         enseña para saber de dónde salió ese euro de más. */
                      <span className="font-semibold text-blue-700" title="La estancia está cuadrada: esto es lo que pagaron de más">
                        +{eur(-pending)} de más
                      </span>
                    ) : (
                      <span className="text-green-600">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-slate-500 text-xs">{getPaymentMethods(r)}</td>
                  <td className="py-3 px-4">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLORS[displayStatus]}`}>
                      {displayStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center gap-1 justify-end">
                      <button onClick={() => { setEditing(r); setShowForm(true) }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded"><Pencil size={14} /></button>
                    </div>
                  </td>
                </tr>
              )
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={11} className="py-8 text-center text-slate-400 text-sm">No hay reservas</td></tr>
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot className="border-t-2 border-slate-300 bg-slate-50">
              <tr className="font-semibold text-slate-800">
                <td className="py-3 px-4">TOTAL · {filtered.length} reservas</td>
                <td className="py-3 px-4" colSpan={2}></td>
                <td className="py-3 px-4 text-slate-600">{suma.noches}N</td>
                <td className="py-3 px-4"></td>
                <td className="py-3 px-4 text-right tabular-nums">{eur(suma.total)}</td>
                <td className="py-3 px-4 text-right tabular-nums text-slate-600">{eur(suma.cobrado)}</td>
                <td className="py-3 px-4 text-right tabular-nums">
                  {sumaFalta > 0 && <span className="text-amber-700">{eur(sumaFalta)}</span>}
                  {sumaFalta > 0 && sumaAFavor > 0 && <br />}
                  {sumaAFavor > 0 && <span className="text-blue-700 text-xs">+{eur(sumaAFavor)} de más</span>}
                  {!sumaFalta && !sumaAFavor && <span className="text-green-600">—</span>}
                </td>
                <td className="py-3 px-4" colSpan={3}></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {showForm && (
        <ReservationForm
          apartments={apartments}
          prices={prices}
          editing={editing}
          onClose={cerrarFormulario}
          onSave={cerrarFormulario}
        />
      )}

      {selectedRes && (
        <PaymentModal
          reservation={selectedRes}
          aptName={getAptName(selectedRes.apartmentId)}
          onClose={() => setSelectedRes(null)}
          onEditar={() => { const r = selectedRes; setSelectedRes(null); setEditing(r); setShowForm(true) }}
        />
      )}

      {ficha && <FichaCuadre reserva={ficha} onClose={() => setFicha(null)} />}

      {showPegar && <PegarWhatsApp onClose={() => setShowPegar(false)} />}

      {showCalendario && <ImportarReservas onClose={() => setShowCalendario(false)} />}

      {showAirbnb && <ImportarAirbnb onClose={() => setShowAirbnb(false)} />}
    </div>
  )
}

/**
 * Nota al pie con las cuentas que dan el total. Meramente informativa: sirve
 * para que dentro de dos años se pueda ver con qué tarifa se cerró una reserva
 * sin tener que reconstruirla.
 *
 * Va en translate="no" por lo mismo que el resumen de precios: si el traductor
 * del navegador reemplaza estos textos, React falla al insertar nodos y se cae
 * la app entera (pantalla en blanco).
 */
function MemoriaPrecio({ lineas }: { lineas: string[] }) {
  return (
    <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] leading-relaxed text-slate-400" translate="no">
      <p className="font-medium text-slate-500">Cómo se calcula</p>
      {lineas.map((l, i) => <p key={i}>{l}</p>)}
    </div>
  )
}

/**
 * «Cómo se calcula» de la ventana de Pagos: la cuenta de la reserva, la de la
 * tarifa de hoy y la diferencia, con lo que hay que hacer si no cuadra.
 */
function ComoSeCalcula({ reservation: r, estado, porTarifa, difTarifa, onEditar, onClose }: {
  reservation: Reservation
  estado: ReturnType<typeof estadoPrecio>
  porTarifa: number | null
  difTarifa: number | null
  /** Cierra la ventana y abre el formulario de la reserva. */
  onEditar: () => void
  onClose: () => void
}) {
  const { prices, offerPrices, updateReservation, anotaVolcado } = useData()
  const navigate = useNavigate()
  /**
   * Desde aquí mismo se va a la tarifa y se anota el precio pactado (Luis,
   * 08/11/2026: «que desde esta ventana se pueda acceder a la tarifa y a donde
   * se anota si el precio es pactado, así tenemos todo coordinado»).
   */
  const [anotando, setAnotando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [conQuien, setConQuien] = useState('')
  const [fechaPacto, setFechaPacto] = useState(today())
  function anotarPactado() {
    if (!motivo.trim()) return
    updateReservation(r.id, {
      precioPactado: {
        motivo: motivo.trim(), ...(conQuien.trim() ? { con: conQuien.trim() } : {}),
        por: usuarioActual() ?? undefined, fecha: fechaPacto || today(),
      },
    })
    anotaVolcado({
      origen: 'precio-pactado', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${r.apartmentId} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}: precio pactado ${eur(r.total)}`
        + (conQuien.trim() ? ` con ${conQuien.trim()}` : '') + `, el ${formatDate(fechaPacto || today())} — ${motivo.trim()}`,
    })
    setAnotando(false)
  }
  const tarifa = estado.tipo === 'fuera' ? null : buscaTarifa(prices, r.apartmentId, r.checkIn, r.nights, offerPrices)
  const limpiezaTarifa = tarifa ? limpiezaDe(r.apartmentId, Number(tarifa.entry.cleaningFee) || 40) : 0
  const dto = Number(r.discountPct) || 0
  const conDto = dto ? ` − ${dto} % dto` : ''
  const noCuadra = estado.tipo === 'descuadre'

  return (
    <div className="rounded-lg border border-slate-200 text-sm" translate="no">
      <p className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">Cómo se calcula</p>
      <div className="px-3 py-2 space-y-1.5">
        <p className="text-slate-700">
          <span className="inline-block w-32 text-slate-500">Esta reserva</span>
          base {eur(r.basePrice)} + limpieza {eur(r.cleaningFee || 0)}{conDto} = <b>{eur(r.total)}</b>
          <span className="text-slate-400"> · registrada como «{STAY_LABELS[r.stayType]}»</span>
        </p>
        {tarifa && porTarifa !== null ? (
          <p className="text-slate-700">
            <span className="inline-block w-32 text-slate-500">Por tarifa hoy</span>
            {tarifa.oferta ? <>oferta «{nombreOferta(tarifa.oferta)}»: </> : null}
            {TRAMO_LABEL[tarifa.tramo]} {cuentaPorPartes(tarifa).join(' + ')}
            {tarifa.partes.length > 1 ? ` → ${eur(tarifa.base)}` : ''} + limpieza {eur(limpiezaTarifa)}{conDto} = <b>{eur(porTarifa)}</b>
          </p>
        ) : (
          <p className="text-slate-500">
            <span className="inline-block w-32">Por tarifa hoy</span>
            {estado.tipo === 'fuera' ? `no se compara: ${estado.motivo}` : 'no hay tarifa en Precios para estas fechas'}
          </p>
        )}
        {difTarifa !== null && porTarifa !== null && (
          <p className={estado.tipo === 'pactado' ? 'text-blue-800' : Math.abs(difTarifa) < 1 ? 'text-slate-600' : 'text-amber-800 font-medium'}>
            <span className="inline-block w-32 text-slate-500 font-normal">Diferencia</span>
            {Math.abs(difTarifa) < 0.005 ? 'ninguna: sale de la tarifa'
              : `${eur(Math.abs(difTarifa))} ${difTarifa < 0 ? 'menos' : 'más'} que la tarifa · `
                + (estado.tipo === 'pactado' ? 'precio pactado' : Math.abs(difTarifa) < 1 ? 'redondeo' : 'no cuadra')}
          </p>
        )}
        {estado.tipo === 'pactado' && (
          <p className="text-blue-800">
            <span className="inline-block w-32 text-slate-500">Precio pactado</span>
            «{estado.pactado.motivo}»{estado.pactado.con ? ` con ${estado.pactado.con}` : ''}
            {estado.pactado.fecha ? `, el ${formatDate(estado.pactado.fecha)}` : ''}
          </p>
        )}

        {/* Los tres caminos, aquí mismo. */}
        <div className="flex flex-wrap gap-2 pt-1">
          {tarifa && (
            <button type="button" onClick={() => { onClose(); navigate(rutaDeTarifa(tarifa)) }}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-300 text-blue-700 bg-white hover:bg-blue-50">
              Ver la tarifa en Precios
            </button>
          )}
          {noCuadra && !anotando && (
            <>
              <button type="button" onClick={() => setAnotando(true)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                🔵 Es un precio pactado
              </button>
              <button type="button" onClick={onEditar}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-400 text-amber-900 bg-white hover:bg-amber-50">
                ✏️ Está mal: corregir la reserva
              </button>
            </>
          )}
        </div>
        {anotando && (
          <form className="flex flex-wrap items-end gap-2 rounded-lg border border-blue-200 bg-blue-50 p-2"
            onSubmit={e => { e.preventDefault(); anotarPactado() }}>
            <label className="text-xs text-blue-900 flex-1 min-w-[14rem]">Motivo
              <input id="motivo-pactado-pagos" autoFocus value={motivo} onChange={e => setMotivo(e.target.value)}
                placeholder="Estancia larga, acordado con el cliente"
                className="mt-0.5 w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
            </label>
            <label className="text-xs text-blue-900">Con quién
              <input value={conQuien} onChange={e => setConQuien(e.target.value)} placeholder="Real Estate, el cliente…"
                className="mt-0.5 block w-40 border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
            </label>
            <label className="text-xs text-blue-900">Fecha
              <input type="date" value={fechaPacto} onChange={e => setFechaPacto(e.target.value)}
                className="mt-0.5 block border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
            </label>
            <button type="submit" disabled={!motivo.trim()}
              className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">Guardar</button>
            <button type="button" onClick={() => setAnotando(false)} className="px-2 py-1.5 text-sm text-slate-600">Cancelar</button>
          </form>
        )}
      </div>
    </div>
  )
}

// ── Reservation Form ──────────────────────────────────────────────────────────
function ReservationForm({ apartments, prices, editing, onClose, onSave }:
  { apartments: Apartment[]; prices: PriceEntry[]; editing: Reservation | null; onClose: () => void; onSave: () => void }) {

  const { addReservation, updateReservation, deleteReservation, addPayment, updatePayment, payments, offerPrices, anotaVolcado } = useData()
  const nombreApto = (id: string) => apartments.find(a => a.id === id)?.name ?? id

  const navigate = useNavigate()
  const [aptId, setAptId] = useState(editing?.apartmentId || apartments[0]?.id || '')
  const [checkIn, setCheckIn] = useState(editing?.checkIn || today())
  const [checkOut, setCheckOut] = useState(editing?.checkOut || '')
  const [stayTypeManual, setStayType] = useState<StayType>(editing?.stayType || '1semana')
  const [channel, setChannel] = useState<Channel>(editing?.channel || 'inmobiliaria')
  const [basePriceManual, setBasePrice] = useState(editing?.basePrice || 0)
  const [cleaningFeeManual, setCleaningFee] = useState(editing?.cleaningFee || 40)
  const [discountPct, setDiscountPct] = useState(editing?.discountPct || 0)
  const [notes, setNotes] = useState(editing?.notes || '')
  const [status, setStatus] = useState(editing?.status || 'confirmada' as Reservation['status'])
  const [guestName, setGuestName] = useState(editing ? nombreDe(editing) : '')
  // Las personas: de su campo, o del «(4 personas)» que los avisos viejos
  // metían dentro del nombre.
  const [guests, setGuests] = useState(editing ? personasDe(editing) : 0)
  /**
   * «Precio pactado»: el importe lo pone la persona a mano y la app no lo
   * recalcula. Es lo que se usa para los acuerdos de larga temporada, que no
   * siguen la tarifa por tramos. Al editar una reserva ya guardada se entra
   * siempre en este modo, para no cambiarle el precio a algo ya cerrado.
   */
  const [pactado, setPactado] = useState(!!editing)
  /**
   * Por qué el precio es pactado (Luis, 06/11/2026). Escribirlo deja la reserva
   * marcada como «precio pactado», y el cuadro de Cobros lo enseña en vez de
   * avisar de que el importe no sale de la tarifa.
   */
  const [motivoPactado, setMotivoPactado] = useState(editing?.precioPactado?.motivo ?? '')
  const [conPactado, setConPactado] = useState(editing?.precioPactado?.con ?? '')
  const [fechaPactado, setFechaPactado] = useState(editing?.precioPactado?.fecha ?? today())

  const nights = checkOut && checkIn ? getNights(checkIn, checkOut) : 0
  const tarifa = useMemo(
    () => buscaTarifa(prices, aptId, checkIn, nights, offerPrices),
    [prices, aptId, checkIn, nights, offerPrices],
  )

  // Tarifa por tramos: el precio del tramo se divide entre sus días y se
  // multiplica por las noches reales, y el tramo no se elige, sale de las
  // noches (ver tramoPorNoches en lib/priceCalc.ts). Se calcula aquí en vez de
  // copiarlo a estado con un efecto: así no hay dos versiones del mismo dato
  // que puedan quedar desincronizadas.
  const stayType = pactado || !tarifa ? stayTypeManual : tarifa.tramo
  const basePrice = pactado || !tarifa ? basePriceManual : tarifa.base
  // El Arenal va sin limpieza, venga de donde venga la tarifa (lib/limpieza.ts).
  const cleaningFee = pactado || !tarifa
    ? limpiezaDe(aptId, cleaningFeeManual)
    : limpiezaDe(aptId, Number.isFinite(Number(tarifa.entry.cleaningFee)) ? Number(tarifa.entry.cleaningFee) : 40)
  const total = calcTotal(basePrice, cleaningFee, discountPct)

  /**
   * Del precio base a su tarifa en Precios (Luis, 02/12/2026). Al salir de la
   * ficha se pierde lo que no se haya guardado, así que antes se pregunta.
   */
  function verTarifa(entry?: PriceEntry) {
    if (!tarifa) return
    const sinGuardar = !editing
      || aptId !== editing.apartmentId || checkIn !== editing.checkIn || checkOut !== editing.checkOut
      || channel !== editing.channel || status !== editing.status || notes !== (editing.notes || '')
      || guestName !== nombreDe(editing) || guests !== personasDe(editing)
      || Math.abs(total - editing.total) > 0.005
      || motivoPactado !== (editing.precioPactado?.motivo ?? '') || conPactado !== (editing.precioPactado?.con ?? '')
    if (sinGuardar && !confirm('Hay cambios sin guardar en esta reserva. ¿Ir a la tarifa y perderlos?')) return
    navigate(rutaDeTarifa(tarifa, entry))
  }

  /** Atajo: rellena la fecha de salida a partir de la de entrada. */
  function rellenarSalida(t: Tramo) {
    if (!checkIn) return
    const date = new Date(diaLocal(checkIn))
    // Una fecha inválida haría que toISOString() lanzara RangeError, y un error
    // dentro del render tumba todo el árbol de React (pantalla en blanco).
    if (Number.isNaN(date.getTime())) return
    date.setDate(date.getDate() + stayTypeDays(t))
    setCheckOut(isoDia(date))
  }

  function handleSave() {
    if (!aptId || !checkIn || !checkOut) return alert('Completa los campos obligatorios')
    const newTotal = calcTotal(basePrice, cleaningFee, discountPct)
    // La marca de pactado solo con precio pactado y un motivo escrito. Si no
    // cambia nada se conserva quién la anotó; con «Tarifa por tramos», o sin
    // motivo, se quita (null: así se borra también en la base).
    const motivo = motivoPactado.trim()
    const con = conPactado.trim()
    const fechaPacto = fechaPactado || today()
    const antes = editing?.precioPactado
    const marca = pactado && motivo
      ? (antes && antes.motivo === motivo && (antes.con ?? '') === con && antes.fecha === fechaPacto
          ? antes
          : { motivo, ...(con ? { con } : {}), por: usuarioActual() ?? undefined, fecha: fechaPacto })
      : null
    const data = {
      apartmentId: aptId, guestName, guests: guests > 0 ? guests : undefined, checkIn, checkOut,
      nights: getNights(checkIn, checkOut), stayType, channel,
      basePrice, cleaningFee, discountPct, total: newTotal, status, notes,
      precioPactado: editing ? marca : (marca ?? undefined),
    }
    // Al Registro, lo que se hace a mano (Luis, 08/11/2026): el alta, o qué
    // cambió y de qué a qué. Si no cambia nada, no se apunta.
    const fechas = (a: string, b: string) => `del ${formatDate(a)} al ${formatDate(b)}`
    if (editing) {
      const cambios: string[] = []
      if (editing.apartmentId !== aptId) cambios.push(`apartamento ${nombreApto(editing.apartmentId)} → ${nombreApto(aptId)}`)
      if (editing.checkIn !== checkIn) cambios.push(`entrada ${formatDate(editing.checkIn)} → ${formatDate(checkIn)}`)
      if (editing.checkOut !== checkOut) cambios.push(`salida ${formatDate(editing.checkOut)} → ${formatDate(checkOut)}`)
      if (Math.abs((editing.total || 0) - newTotal) > 0.005) cambios.push(`importe ${eur(editing.total || 0)} → ${eur(newTotal)}`)
      if (editing.status !== status) cambios.push(`estado ${editing.status} → ${status}`)
      if (nombreDe(editing) !== guestName) cambios.push(`huésped «${nombreDe(editing)}» → «${guestName}»`)
      if (editing.channel !== channel) cambios.push(`canal ${editing.channel} → ${channel}`)
      if ((editing.precioPactado?.motivo ?? '') !== (marca?.motivo ?? '')
        || (editing.precioPactado?.con ?? '') !== (marca?.con ?? '')) {
        cambios.push(marca ? `precio pactado «${marca.motivo}»${marca.con ? ` con ${marca.con}` : ''}` : 'quitada la marca de precio pactado')
      }
      if ((editing.notes ?? '') !== (notes ?? '')) cambios.push('nota cambiada')
      if (cambios.length) {
        anotaVolcado({
          origen: 'edicion', reservas: 1, year: Number(checkIn.slice(0, 4)),
          resumen: `${nombreApto(aptId)} ${fechas(checkIn, checkOut)}: ${cambios.join('; ')}`,
        })
      }
    } else {
      anotaVolcado({
        origen: 'edicion', reservas: 1, cobros: 1, year: Number(checkIn.slice(0, 4)),
        resumen: `Alta a mano: ${nombreApto(aptId)} ${fechas(checkIn, checkOut)}, ${eur(newTotal)}`,
      })
    }
    if (editing) {
      updateReservation(editing.id, data)
      if (newTotal !== editing.total) {
        const resPayments = payments.filter(p => p.reservationId === editing.id)
        const totalPaid = resPayments.filter(p => p.received).reduce((s, p) => s + p.amount, 0)
        const newPending = newTotal - totalPaid
        const unreceived = resPayments.filter(p => !p.received)
        if (unreceived.length === 0) {
          if (newPending > 0) addPayment({ reservationId: editing.id, amount: Math.round(newPending * 100) / 100, received: false })
        } else {
          updatePayment(unreceived[0].id, { amount: Math.max(0, Math.round(newPending * 100) / 100) })
          unreceived.slice(1).forEach(p => updatePayment(p.id, { amount: 0 }))
        }
      }
    } else {
      const res = addReservation(data)
      addPayment({ reservationId: res.id, amount: newTotal, received: false })
    }
    onSave()
  }

  function handleDelete() {
    if (!editing || !confirm('¿Eliminar esta reserva?')) return
    deleteReservation(editing.id, payments)
    anotaVolcado({
      origen: 'edicion', borrados: 1, year: Number(editing.checkIn.slice(0, 4)),
      resumen: `Borrada a mano: ${nombreApto(editing.apartmentId)} del ${formatDate(editing.checkIn)} `
        + `al ${formatDate(editing.checkOut)}, ${eur(editing.total || 0)}`,
    })
    onSave()
  }

  return (
    <Modal title={editing ? 'Editar reserva' : 'Nueva reserva'} onClose={onClose} size="lg">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Apartamento *</label>
            <select value={aptId} onChange={e => setAptId(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm">
              {apartments.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Huésped</label>
            <input value={guestName} onChange={e => setGuestName(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Nombre opcional" />
          </div>
        </div>

        {/* Las fechas y las noches, siempre en la misma línea (Luis, 02/12/2026). */}
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 sm:gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Entrada *</label>
            <input type="date" value={checkIn} onChange={e => setCheckIn(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 sm:px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Salida *</label>
            <input type="date" value={checkOut} onChange={e => setCheckOut(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 sm:px-3 py-2 text-sm" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-600 mb-1">Noches</p>
            <p className="min-w-12 sm:min-w-20 border border-blue-200 bg-blue-50 rounded-lg px-2 py-2 text-sm font-bold text-blue-800 text-center" translate="no">
              {nights > 0 ? nights : '—'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div className="col-span-2 sm:col-span-1">
            <label className="block text-xs font-medium text-slate-600 mb-1">Personas</label>
            <input type="number" min={0} value={guests || ''} onChange={e => setGuests(Number(e.target.value))}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Cuántas se alojan" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de estancia</label>
            {pactado ? (
              <select value={stayType} onChange={e => setStayType(e.target.value as StayType)}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm">
                {Object.entries(STAY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            ) : (
              <div className="w-full border border-slate-200 bg-slate-50 rounded-lg px-3 py-2 text-sm text-slate-600">
                {nights > 0 ? STAY_LABELS[stayType] : 'Según las fechas'}
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Canal</label>
            <select value={channel} onChange={e => setChannel(e.target.value as Channel)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm">
              {Object.entries(CHANNEL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>

        <div className="bg-slate-50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-slate-700">Precios</p>
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs">
              {[
                { v: false, t: 'Tarifa por tramos' },
                { v: true, t: 'Precio pactado' },
              ].map(o => (
                <button key={String(o.v)} type="button"
                  onClick={() => {
                    // Al pasar a manual se parte de lo que ya se está viendo,
                    // no de lo que hubiera antes en el formulario.
                    if (o.v) { setStayType(stayType); setBasePrice(basePrice); setCleaningFee(cleaningFee) }
                    setPactado(o.v)
                  }}
                  className={`px-2.5 py-1.5 font-medium transition-colors ${
                    pactado === o.v ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}>
                  {o.t}
                </button>
              ))}
            </div>
          </div>

          {!pactado && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Rellenar salida:</span>
              {TRAMOS.map(t => (
                <button key={t} type="button" onClick={() => rellenarSalida(t)}
                  className="px-2 py-1 rounded border border-slate-200 bg-white text-xs text-slate-600 hover:border-blue-300">
                  {STAY_LABELS[t]}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              {tarifa ? (
                <button type="button" onClick={() => verTarifa()} title="Ver su tarifa en Precios"
                  className="block text-left whitespace-nowrap text-xs text-blue-700 underline font-medium mb-1">Precio base</button>
              ) : (
                <label className="block text-xs text-slate-500 mb-1">Precio base (€)</label>
              )}
              <input type="number" aria-label="Precio base" value={basePrice} onChange={e => setBasePrice(Number(e.target.value))}
                readOnly={!pactado}
                className={`w-full border border-slate-200 rounded px-2 py-1.5 text-sm ${!pactado ? 'bg-slate-100 text-slate-600' : ''}`} />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Limpieza (€)</label>
              <input type="number" value={cleaningFee} onChange={e => setCleaningFee(Number(e.target.value))}
                readOnly={!pactado}
                className={`w-full border border-slate-200 rounded px-2 py-1.5 text-sm ${!pactado ? 'bg-slate-100 text-slate-600' : ''}`} />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Descuento (%)</label>
              <input type="number" value={discountPct} onChange={e => setDiscountPct(Number(e.target.value))}
                className="w-full border border-slate-200 rounded px-2 py-1.5 text-sm" min="0" max="100" />
            </div>
          </div>
          {tarifa && (
            <div className="mt-2 flex flex-col items-start gap-1" translate="no">
              <span className="text-xs text-slate-500">Por tarifa (pincha para verla):</span>
              {tarifa.partes.map(x => (
                <button key={x.entry.id} type="button" onClick={() => verTarifa(x.entry)} title="Ver esta tarifa en Precios"
                  className="text-left text-xs text-blue-700 underline">
                  {`${tarifa.oferta ? `Oferta «${nombreOferta(tarifa.oferta)}»` : nombreTemporada(x.entry.season, x.entry.year)}: `
                    + `${eur(x.precioTramo)} ÷ ${tarifa.diasTramo} días × ${x.noches} noches = ${eur(x.base)}`
                    + (tarifa.mesJusto ? ' (un mes justo: 31 noches se cobran como 30)' : '')}
                </button>
              ))}
            </div>
          )}
          {/* Ojo al tocar este bloque: los hijos deben ser SIEMPRE los mismos
              elementos, cambiando solo su texto. Si se mezclan nodos de texto
              sueltos con <span> condicionales, el traductor del navegador
              reemplaza esos textos y, al insertar React el span, insertBefore
              falla ("node ... is not a child of this node") y se cae la app
              entera dejando la pantalla en blanco. translate="no" evita además
              que el traductor toque estas cifras. */}
          <label className="mt-3 flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
            <input type="checkbox" checked={discountPct === DTO_EFECTIVO}
              onChange={e => setDiscountPct(e.target.checked ? DTO_EFECTIVO : 0)} />
            Pago en efectivo (−{DTO_EFECTIVO} %)
          </label>

          <div className="mt-3 flex items-center justify-between bg-white rounded p-3 border border-slate-200" translate="no">
            {/* El desglose de la cuenta va abajo, en «Cómo se calcula»: aquí
                solo lo imprescindible para no decir dos veces lo mismo. */}
            <div className="text-xs text-slate-500">
              <span>{nights > 0 ? `${nights} noches · ` : ''}</span>
              <span className="text-indigo-600 font-medium">
                {!pactado && tarifa ? `Tarifa de ${TRAMO_LABEL[tarifa.tramo]} · ` : ''}
              </span>
              <span>{`Base ${eur(basePrice)} + limpieza ${eur(cleaningFee)}`}</span>
              <span>{discountPct > 0 ? ` − ${discountPct} % dto` : ''}</span>
            </div>
            <div className="text-lg font-bold text-blue-700">{numSuelto(total)} €</div>
          </div>

          {pactado && (() => {
            const segunTarifa = nights > 0
              ? importeSegunTarifa({ apartmentId: aptId, checkIn, nights, discountPct }, prices, offerPrices)
              : null
            const dif = segunTarifa === null ? null : Math.round((total - segunTarifa) * 100) / 100
            return (
              <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-1.5">
                <label htmlFor="motivo-pactado" className="block text-xs font-semibold text-blue-900">
                  Motivo del precio pactado
                </label>
                <input id="motivo-pactado" value={motivoPactado} onChange={e => setMotivoPactado(e.target.value)}
                  placeholder="Estancia larga, acordado con el cliente"
                  className="w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <label className="text-xs text-blue-900">
                    Con quién se pactó
                    <input id="con-pactado" value={conPactado} onChange={e => setConPactado(e.target.value)}
                      placeholder="Real Estate, el cliente…"
                      className="mt-0.5 w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
                  </label>
                  <label className="text-xs text-blue-900">
                    Fecha del pacto
                    <input id="fecha-pactado" type="date" value={fechaPactado} onChange={e => setFechaPactado(e.target.value)}
                      className="mt-0.5 block border border-slate-300 rounded px-2 py-1.5 text-sm bg-white" />
                  </label>
                </div>
                <p className="text-xs text-blue-800" translate="no">
                  {segunTarifa === null
                    ? 'No hay tarifa para estas fechas con la que comparar.'
                    : dif !== null && Math.abs(dif) >= 1
                      ? `Por tarifa serían ${eur(segunTarifa)}: este importe es ${textoDiferencia(dif, eur)}.`
                      : `Coincide con la tarifa (${eur(segunTarifa)}).`}
                </p>
              </div>
            )
          })()}

          <MemoriaPrecio lineas={lineasPrecio({
            nights, basePrice, cleaningFee, discountPct,
            deTarifa: !pactado && !!tarifa, pactado,
          })} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Estado</label>
            <select value={status} onChange={e => setStatus(e.target.value as Reservation['status'])}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm">
              <option value="confirmada">Confirmada</option>
              <option value="completada">Completada</option>
              <option value="cancelada">Cancelada</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Notas</label>
            <input value={notes} onChange={e => setNotes(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" placeholder="Observaciones" />
          </div>
        </div>

        <div className="flex justify-between items-center pt-2">
          {editing ? (
            <button onClick={handleDelete} className="px-4 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg">Eliminar</button>
          ) : <div />}
          <div className="flex gap-3">
            <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
            <button onClick={handleSave} className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">
              {editing ? 'Guardar cambios' : 'Crear reserva'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ── Payment Modal ─────────────────────────────────────────────────────────────
function PaymentModal({ reservation: abierta, aptName, onClose, onEditar }:
  { reservation: Reservation; aptName: string; onClose: () => void; onEditar: () => void }) {

  const { reservations, payments, addPayment, updatePayment, deletePayment, prices, offerPrices } = useData()
  // La reserva tal como está ahora: si se anota aquí el precio pactado, la
  // ventana lo dice al momento, sin cerrarla y volverla a abrir.
  const reservation = reservations.find(x => x.id === abierta.id) ?? abierta
  const modalPayments = payments.filter(p => p.reservationId === reservation.id)
  const totalPaid = modalPayments.filter(p => p.received).reduce((s, p) => s + p.amount, 0)
  const pending = reservation.total - totalPaid
  /**
   * Lo que daría la tarifa, al lado de lo cobrado (Luis, 08/11/2026): «Pendiente
   * 0» y «no cuadra con tarifa» no se contradicen —uno mira el dinero y otro el
   * precio—, y así se ve de un vistazo. Menos de 1 € es redondeo.
   */
  const estado = estadoPrecio(reservation, prices, offerPrices)
  const porTarifa = estado.tipo === 'fuera' ? null : importeSegunTarifa(reservation, prices, offerPrices)
  const difTarifa = porTarifa === null ? null : Math.round((reservation.total - porTarifa) * 100) / 100

  function handleUpdateField(id: string, field: 'amount' | 'paymentDate' | 'entryNumber' | 'paymentMethod', value: string) {
    if (field === 'amount') updatePayment(id, { amount: Number(value) })
    else if (field === 'paymentMethod') updatePayment(id, { paymentMethod: value as PaymentMethod })
    else updatePayment(id, { [field]: value })
  }

  return (
    <Modal title={`Pagos — ${aptName}`} onClose={onClose} size="lg">
      <div className="space-y-4">
        <div className="bg-slate-50 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
          <div>
            <p className="text-xs text-slate-500">Total reserva</p>
            <p className="text-xl font-bold text-slate-800">{numSuelto(reservation.total)} €</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Cobrado</p>
            <p className="text-xl font-bold text-green-700">{numSuelto(totalPaid)} €</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Pendiente</p>
            <p className={`text-xl font-bold ${pending > 0 ? 'text-amber-600' : 'text-green-600'}`}>
              {numSuelto(pending)} €
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Por tarifa</p>
            {porTarifa === null || difTarifa === null ? (
              <>
                <p className="text-xl font-bold text-slate-400">—</p>
                <p className="text-[11px] text-slate-500">{estado.tipo === 'fuera' ? 'no se compara' : 'sin tarifa'}</p>
              </>
            ) : (
              <>
                <p className="text-xl font-bold text-slate-700">{numSuelto(porTarifa)} €</p>
                <p className={`text-[11px] ${estado.tipo === 'pactado' ? 'text-blue-700'
                  : Math.abs(difTarifa) < 1 ? 'text-slate-500' : 'text-amber-700 font-medium'}`}>
                  {estado.tipo === 'pactado' ? '🔵 precio pactado'
                    : Math.abs(difTarifa) < 0.005 ? 'coincide'
                    : `${eur(Math.abs(difTarifa))} ${difTarifa < 0 ? 'menos' : 'más'} · ${Math.abs(difTarifa) < 1 ? 'redondeo' : 'no cuadra'}`}
                </p>
              </>
            )}
          </div>
        </div>

        <div className="text-xs text-slate-500">
          {formatDate(reservation.checkIn)} → {formatDate(reservation.checkOut)} · {reservation.nights} noches · {reservation.notes}
        </div>

        {/* Las dos cuentas una debajo de otra: lo que quedó guardado en la
            reserva (eso no se mueve aunque cambie la lista de precios) y lo que
            daría la tarifa de hoy, con la diferencia y qué hacer (Luis,
            08/11/2026: «si la tarifa es 1.990, ¿cómo es que la reserva es
            2.185?»). */}
        <ComoSeCalcula reservation={reservation} estado={estado} porTarifa={porTarifa} difTarifa={difTarifa}
          onEditar={onEditar} onClose={onClose} />

        <div className="space-y-2">
          <div className="grid gap-2 text-xs font-medium text-slate-500 px-2" style={{gridTemplateColumns: '1fr 3fr 3fr 2fr 2fr 2fr'}}>
            <div></div><div>Importe (€)</div><div>Fecha cobro</div><div>Método</div><div>Nº Asiento</div><div></div>
          </div>
          {modalPayments.map((p, i) => (
            <div key={p.id} className={`grid gap-2 items-center p-2 rounded-lg ${p.received ? 'bg-green-50' : 'bg-amber-50'}`} style={{gridTemplateColumns: '1fr 3fr 3fr 2fr 2fr 2fr'}}>
              <div className="flex justify-center">
                <button onClick={() => updatePayment(p.id, { received: !p.received })}
                  title={p.received ? 'Marcar como pendiente' : 'Marcar como cobrado'}>
                  {p.received ? <CheckCircle size={18} className="text-green-600" /> : <Circle size={18} className="text-amber-400" />}
                </button>
              </div>
              <input type="number" step="0.01" defaultValue={Math.round(p.amount * 100) / 100}
                onBlur={e => handleUpdateField(p.id, 'amount', e.target.value)}
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm" />
              <input type="date" defaultValue={p.paymentDate || ''}
                onChange={e => handleUpdateField(p.id, 'paymentDate', e.target.value)}
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm" />
              <select defaultValue={p.paymentMethod || ''}
                onChange={e => handleUpdateField(p.id, 'paymentMethod', e.target.value)}
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm">
                <option value="">—</option>
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
                <option value="otro">Otro</option>
              </select>
              <input defaultValue={p.entryNumber || ''}
                onBlur={e => handleUpdateField(p.id, 'entryNumber', e.target.value)}
                className="w-full border border-slate-200 rounded px-2 py-1 text-sm" placeholder="Nº asiento" />
              <div className="flex justify-end items-center gap-1">
                {/* El justificante del que salió el cobro, si se subió uno. */}
                {p.justificanteUrl && (
                  <a href={p.justificanteUrl} target="_blank" rel="noopener noreferrer"
                    title={`Ver el justificante: ${p.justificanteNombre ?? 'documento'}`}
                    className="text-violet-500 hover:text-violet-700 p-0.5">
                    <Paperclip size={14} />
                  </a>
                )}
                <span className="text-xs text-slate-400">P{i + 1}</span>
                <button onClick={() => deletePayment(p.id)} className="text-slate-300 hover:text-red-500 p-0.5">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <button onClick={() => addPayment({ reservationId: reservation.id, amount: Math.max(0, pending), received: false })}
          className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-700 font-medium">
          <Plus size={15} /> Añadir pago
        </button>

        <div className="flex justify-end pt-2">
          <button onClick={onClose} className="px-4 py-2 text-sm bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg">Cerrar</button>
        </div>
      </div>
    </Modal>
  )
}
