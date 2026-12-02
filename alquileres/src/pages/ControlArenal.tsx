import { useEffect, useMemo, useState } from 'react'
import { Printer } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import PageHeader from '../components/ui/PageHeader'
import Operativa from '../components/Operativa'
import { OPERATIVA_ARENAL } from '../lib/operativas'
import { useDocumentosAsesoria, recuperaDocumento } from '../lib/documentosAsesoria'
import { leeInformeAirbnb, type EstanciaAirbnb } from '../lib/importarAirbnb'
import { ARENAL, filasArenal, impuestosArenal, totalesArenal } from '../lib/controlArenal'
import { cuentasDe } from '../lib/cuentas'
import { useRecordado } from '../lib/recordado'
import { num } from '../lib/formato'
import { formatDate } from '../lib/dateUtils'

const eur = (n?: number) => (n === undefined ? '—' : `${num(n, 2)} €`)
/** Lo que resta, en negativo: así se lee la cuenta de arriba abajo. */
const menos = (n?: number) => (n === undefined || n === 0 ? (n === 0 ? '0,00 €' : '—') : `−${num(n, 2)} €`)
const pct = (parte: number, todo: number) => (todo ? `${num((parte / todo) * 100, 1)} %` : '—')

/**
 * Control de gestoras (de momento, el Arenal 2B con SOC; el nombre es general
 * para poder sumar Real Estate, Luis 02/12/2026): cada estancia con su desglose de SOC, lo que se queda
 * por el camino y la ganancia real después de impuestos (Luis, 01/12/2026).
 */
export default function ControlArenal() {
  const { reservations, payments, expenses, repairs, incomes, occupancies, apartments } = useData()
  const documentos = useDocumentosAsesoria()
  const [anio, setAnio] = useState(new Date().getFullYear())
  const [irpf, setIrpf] = useRecordado<number>('arenal.irpf', 0)
  const [informe, setInforme] = useState<{ anio: number; estancias: EstanciaAirbnb[]; nombre: string } | null>(null)
  const [cargando, setCargando] = useState(false)

  const doc = documentos.find(d => d.id === `soc-${anio}`)
  const anios = useMemo(() => {
    const s = new Set<number>([new Date().getFullYear()])
    for (const d of documentos) if (d.clase === 'soc') s.add(d.anio)
    return [...s].sort((a, b) => b - a)
  }, [documentos])

  // El informe guardado en Asesoría se lee al abrir o al cambiar de año.
  useEffect(() => {
    let vivo = true
    if (!doc) return
    setCargando(true)
    recuperaDocumento(doc)
      .then(f => (f ? f.text() : null))
      .then(html => {
        if (!vivo) return
        setInforme(html ? { anio, estancias: leeInformeAirbnb(html).estancias, nombre: doc.nombre } : null)
      })
      .catch(() => { if (vivo) setInforme(null) })
      .finally(() => { if (vivo) setCargando(false) })
    return () => { vivo = false }
  }, [doc, anio])

  const estancias = informe?.anio === anio ? informe.estancias : []
  const filas = useMemo(() => filasArenal(estancias, reservations, anio), [estancias, reservations, anio])
  const tot = useMemo(() => totalesArenal(filas), [filas])

  const gastos = useMemo(() => {
    const c = cuentasDe({ apartments, reservations, payments, expenses, repairs, incomes, occupancies },
      anio, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const a = c.porInmueble.find(x => x.apt.id === ARENAL)
    return { gasto: a?.gastos ?? 0, deducible: a?.deducible ?? 0 }
  }, [apartments, reservations, payments, expenses, repairs, incomes, occupancies, anio])

  const imp = impuestosArenal(tot.neto, gastos.deducible, irpf)
  const camino = tot.comisionAirbnb + tot.comisionSoc + tot.ajuste

  const celda = 'py-2 px-2 text-right whitespace-nowrap tabular-nums'

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Control de gestoras"
        subtitle={`Arenal 2B · SOC Properties · ${informe?.anio === anio ? `informe ${anio} (${informe.nombre})` : `ejercicio ${anio}`}`}
        actions={
          <div className="flex gap-2 print:hidden">
            <select value={anio} onChange={e => setAnio(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              {anios.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <button onClick={() => window.print()}
              className="flex items-center gap-2 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white hover:border-blue-300">
              <Printer size={15} /> Imprimir
            </button>
          </div>
        }
      />
      <Operativa titulo="Control de gestoras" reglas={OPERATIVA_ARENAL} />

      {!doc && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          No hay informe de SOC de {anio} guardado. Súbelo en <b>Asesoría → Comparar con lo del gestor</b> y
          aquí sale su desglose; mientras, solo se ve el neto de las reservas de la app.
        </p>
      )}
      {cargando && <p className="mb-4 text-sm text-slate-500">Leyendo el informe de SOC…</p>}

      {/* ── Resumen: lo que se queda por el camino ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {[
          { t: 'Lo que paga el huésped', v: eur(tot.bruto), s: `${tot.estancias} estancias · ${tot.noches} noches` },
          { t: 'Se queda Airbnb', v: eur(tot.comisionAirbnb + tot.ajuste), s: `${pct(tot.comisionAirbnb + tot.ajuste, tot.bruto)} del bruto (comisión y ajuste)` },
          { t: 'Se queda SOC (con la limpieza)', v: eur(tot.comisionSoc), s: `${pct(tot.comisionSoc, tot.bruto)} del bruto` },
          { t: 'Te llega (neto)', v: eur(tot.neto), s: tot.netoSinDesglose ? `${pct(tot.netoConDesglose, tot.bruto)} del bruto, sin contar ${eur(tot.netoSinDesglose)} fuera del informe` : `${pct(tot.neto, tot.bruto)} del bruto` },
        ].map(k => (
          <div key={k.t} className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">{k.t}</p>
            <p className="text-xl font-bold text-slate-800 mt-1 tabular-nums">{k.v}</p>
            <p className="text-xs text-slate-500 mt-1">{k.s}</p>
          </div>
        ))}
      </div>

      {/* ── Estancia por estancia ── */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
          <p className="text-sm font-semibold text-slate-700">Estancia por estancia</p>
          <p className="text-xs text-slate-500">Por el camino se quedan {eur(camino)} ({pct(camino, tot.bruto)} de lo que pagan los huéspedes con desglose).</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[64rem]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left py-2 px-2 font-medium">Huésped</th>
                <th className="text-left py-2 px-2 font-medium">Estancia</th>
                <th className="text-right py-2 px-2 font-medium">Noches</th>
                <th className="text-right py-2 px-2 font-medium">Ingreso bruto</th>
                <th className="text-right py-2 px-2 font-medium">Habitación</th>
                <th className="text-right py-2 px-2 font-medium">Limpieza</th>
                <th className="text-right py-2 px-2 font-medium">Ajuste noche</th>
                <th className="text-right py-2 px-2 font-medium">Com. Airbnb</th>
                <th className="text-right py-2 px-2 font-medium">Com. SOC + limp.</th>
                <th className="text-right py-2 px-2 font-medium">Neto</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(f => (
                <tr key={`${f.checkIn}-${f.huesped}`} className={`border-b border-slate-100 ${f.fuera ? 'text-slate-400 line-through decoration-slate-300' : ''}`}>
                  <td className="py-2 px-2">
                    <span className="font-medium">{f.huesped}</span>
                    {f.efectivo && <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-green-100 text-green-800 no-underline">efectivo</span>}
                    {f.origen === 'app' && <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">fuera del informe</span>}
                    {f.fuera && <span className="block text-[11px] text-slate-500 no-underline" style={{ textDecoration: 'none' }}>{f.fuera}: no suma</span>}
                  </td>
                  <td className="py-2 px-2 whitespace-nowrap">{formatDate(f.checkIn)} – {formatDate(f.checkOut)}</td>
                  <td className={celda}>{f.noches}</td>
                  <td className={celda}>{eur(f.bruto)}</td>
                  <td className={celda}>{eur(f.habitacion)}</td>
                  <td className={celda}>{eur(f.limpieza)}</td>
                  <td className={`${celda} text-cyan-700`}>{menos(f.ajuste)}</td>
                  <td className={`${celda} text-red-700`}>{menos(f.comisionAirbnb)}</td>
                  <td className={`${celda} text-red-700`}>{menos(f.comisionSoc)}</td>
                  <td className={`${celda} font-semibold text-green-700`}>{eur(f.neto)}</td>
                </tr>
              ))}
              <tr className="bg-slate-50 font-bold border-t-2 border-slate-300">
                <td className="py-2 px-2" colSpan={2}>Total ({tot.estancias} estancias)</td>
                <td className={celda}>{tot.noches}</td>
                <td className={celda}>{eur(tot.bruto)}</td>
                <td className={celda}>{eur(tot.habitacion)}</td>
                <td className={celda}>{eur(tot.limpieza)}</td>
                <td className={`${celda} text-cyan-700`}>{menos(tot.ajuste)}</td>
                <td className={`${celda} text-red-700`}>{menos(tot.comisionAirbnb)}</td>
                <td className={`${celda} text-red-700`}>{menos(tot.comisionSoc)}</td>
                <td className={`${celda} text-green-700`}>{eur(tot.neto)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Impuestos y ganancia real ── */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden max-w-xl">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm font-semibold text-slate-700">Impuestos y ganancia real</p>
          <label className="flex items-center gap-2 text-sm text-slate-700 print:hidden">
            Tipo de IRPF
            <input type="number" min={0} max={60} step={0.5} value={irpf || ''} placeholder="0"
              onChange={e => setIrpf(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
              className="w-20 border border-slate-300 rounded px-2 py-1 text-right" />
            %
          </label>
        </div>
        <table className="w-full text-sm">
          <tbody>
            <tr className="border-b border-slate-100"><td className="py-2 px-4">Neto que te llega</td><td className={celda + ' pr-4'}>{eur(imp.neto)}</td></tr>
            <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">IGIC 7 % sobre lo cobrado</td><td className={celda + ' pr-4'}>{menos(imp.igic)}</td></tr>
            <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">Gastos deducibles del Arenal ({anio})</td><td className={celda + ' pr-4'}>{menos(imp.gastos)}</td></tr>
            <tr className="border-b border-slate-100 text-slate-500"><td className="py-2 px-4">Base para el IRPF</td><td className={celda + ' pr-4'}>{eur(imp.baseIrpf)}</td></tr>
            <tr className="border-b border-slate-100 text-red-700"><td className="py-2 px-4">IRPF al {num(irpf || 0, irpf % 1 ? 1 : 0)} %</td><td className={celda + ' pr-4'}>{menos(imp.irpf)}</td></tr>
            <tr className="bg-green-50 font-bold text-green-800 text-base">
              <td className="py-3 px-4">Ganancia real</td><td className={celda + ' pr-4'}>{eur(imp.ganancia)}</td>
            </tr>
            <tr><td colSpan={2} className="px-4 py-2 text-xs text-slate-500">
              De cada 100 € que te llegan, te quedan {imp.neto ? num((imp.ganancia / imp.neto) * 100, 0) : '—'} € después de impuestos y gastos.
            </td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
