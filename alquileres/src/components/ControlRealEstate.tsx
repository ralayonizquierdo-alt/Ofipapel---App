import { useMemo } from 'react'
import { useData } from '../contexts/DataContext'
import ImpuestosGestora from './ImpuestosGestora'
import { cuentasDe, EJERCICIO_APP } from '../lib/cuentas'
import { filasRealEstate, totalesRealEstate } from '../lib/controlRealEstate'
import { ARENAL } from '../lib/controlArenal'
import { formatDate } from '../lib/dateUtils'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`
const raya = (n: number) => (n ? eur(n) : '—')
const menos = (n: number) => (n ? `−${num(n, 2)} €` : '—')
const pct = (parte: number, todo: number) => (todo ? `${num((parte / todo) * 100, 1)} %` : '—')
const chip = 'ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap'
const celda = 'py-2 px-2 text-right whitespace-nowrap tabular-nums'

/** Control de gestoras, pestaña de Real Estate (Luis, 02/12/2026). */
export default function ControlRealEstate({ anio }: { anio: number }) {
  const { reservations, payments, expenses, repairs, incomes, occupancies, apartments } = useData()
  const filas = useMemo(() => filasRealEstate(reservations, payments, anio), [reservations, payments, anio])
  const tot = useMemo(() => totalesRealEstate(filas), [filas])

  // Los gastos de todos menos el Arenal. Las comisiones no: lo que llega ya
  // viene sin ellas, y restarlas aquí sería contarlas dos veces.
  const gastos = useMemo(() => cuentasDe(
    { apartments, reservations, payments, expenses, repairs, incomes, occupancies },
    anio, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).porInmueble
    .filter(x => x.apt.id !== ARENAL)
    .flatMap(x => x.porConcepto)
    .filter(c => c.concepto !== 'comisiones')
    .reduce((s, c) => s + c.deducible, 0),
  [apartments, reservations, payments, expenses, repairs, incomes, occupancies, anio])

  if (anio < EJERCICIO_APP) {
    return (
      <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Real Estate se controla desde {EJERCICIO_APP}: en los años anteriores no consta por dónde entró cada reserva.
      </p>
    )
  }

  const porApartamento = [...new Set(filas.map(f => f.apartmentId))]
    .map(id => ({ id, filas: filas.filter(f => f.apartmentId === id) }))
  const nombre = (id: string) => apartments.find(a => a.id === id)?.name ?? id

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {[
          { t: 'Precio web (orientativo)', v: eur(tot.web), s: `${tot.estancias} estancias · ${num(tot.noches, 0)} noches` },
          { t: 'Inmobiliaria (15 %)', v: eur(tot.comInmobiliaria), s: `${pct(tot.comInmobiliaria, tot.web)} del precio web` },
          { t: 'Reserva (15 %)', v: eur(tot.comReserva), s: `${pct(tot.comReserva, tot.web)} del precio web` },
          { t: 'Te llega (neto, con la limpieza)', v: eur(tot.neto), s: `${pct(tot.neto, tot.web)} del precio web` },
        ].map(k => (
          <div key={k.t} className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">{k.t}</p>
            <p className="text-xl font-bold text-slate-800 mt-1 tabular-nums">{k.v}</p>
            <p className="text-xs text-slate-500 mt-1">{k.s}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-6">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
          <p className="text-sm font-semibold text-slate-700">Estancia por estancia</p>
          <p className="text-xs text-slate-500">
            Precio web y comisiones, según la tabla de Precios: la agencia no manda informe de lo que paga el huésped.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[64rem]">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left py-2 px-2 font-medium">Estancia</th>
                {['Noches', 'Precio web', 'Inmobiliaria', 'Reserva', 'Neto', 'Transferencia', 'Efectivo', 'Pendiente'].map(t => (
                  <th key={t} className="text-right py-2 px-2 font-medium">{t}</th>
                ))}
              </tr>
            </thead>
            {porApartamento.map(g => (
              <tbody key={g.id}>
                <tr className="bg-blue-50 font-semibold text-slate-800 border-y border-slate-200">
                  <td className="py-2 px-2">
                    {nombre(g.id)} <span className="font-normal text-slate-500">· {g.filas.length} {g.filas.length === 1 ? 'estancia' : 'estancias'}</span>
                  </td>
                  <Cifras t={totalesRealEstate(g.filas)} />
                </tr>
                {g.filas.map(f => (
                  <tr key={f.id} className="border-b border-slate-100">
                    <td className="py-2 px-2">
                      <span className="whitespace-nowrap">{formatDate(f.checkIn)} – {formatDate(f.checkOut)}</span>
                      {f.huesped && <span className="ml-1.5 font-medium">{f.huesped}</span>}
                      {f.cruza === 'viene' && <span className={`${chip} bg-slate-100 text-slate-600`}>viene de {anio - 1}</span>}
                      {f.cruza === 'sigue' && <span className={`${chip} bg-slate-100 text-slate-600`}>sigue en {anio + 1}</span>}
                      {f.deMas >= 1 && <span className={`${chip} bg-red-100 text-red-800`}>cobrado {eur(f.deMas)} de más: revisar</span>}
                      {f.pendienteOtroAnio > 0 && (
                        <span className="block text-[11px] text-slate-500">faltan {eur(f.pendienteOtroAnio)}, que cuentan en {anio + 1}</span>
                      )}
                    </td>
                    <Cifras t={f} />
                  </tr>
                ))}
              </tbody>
            ))}
            <tbody>
              <tr className="bg-slate-50 font-bold border-t-2 border-slate-300">
                <td className="py-2 px-2">Total ({tot.estancias} estancias)</td>
                <Cifras t={tot} />
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <ImpuestosGestora clave="realestate" transferencia={tot.transferencia} efectivo={tot.efectivo}
        pendiente={tot.pendiente} gastos={gastos} textoGastos={`Gastos deducibles sin el Arenal (${anio})`} />
    </>
  )
}

function Cifras({ t }: {
  t: {
    noches: number; web: number; comInmobiliaria: number; comReserva: number
    neto: number; transferencia: number; efectivo: number; pendiente: number
  }
}) {
  return (
    <>
      <td className={celda}>{num(t.noches, 0)}</td>
      <td className={celda}>{raya(t.web)}</td>
      <td className={`${celda} text-red-700`}>{menos(t.comInmobiliaria)}</td>
      <td className={`${celda} text-red-700`}>{menos(t.comReserva)}</td>
      <td className={`${celda} font-semibold text-green-700`}>{raya(t.neto)}</td>
      <td className={`${celda} text-blue-700`}>{raya(t.transferencia)}</td>
      <td className={`${celda} text-red-600`}>{raya(t.efectivo)}</td>
      <td className={`${celda} text-amber-700`}>{raya(t.pendiente)}</td>
    </>
  )
}
