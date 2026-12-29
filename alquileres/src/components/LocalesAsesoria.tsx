import { useColeccion } from '../lib/useColeccion'
import {
  COL_COBROS_LOCALES, COL_GASTOS_LOCALES, COL_LOCALES, gastosDelMes, mesesDelAnio, totalesDelAnio,
  type CobroLocal, type GastoLocal, type Local,
} from '../lib/locales'
import { num } from '../lib/formato'

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']
const cifra = (n: number) => (Math.abs(n) < 0.005 ? '' : num(n, 2))

/**
 * El bloque «Locales» de la hoja de la asesoría (Luis, 28/12/2026): un recuadro
 * por local con lo facturado (base), la retención que nos hacen, lo cobrado y
 * los gastos, mes a mes. Sin IGIC. Va aparte de las viviendas, que tienen otro
 * tratamiento.
 */
export default function LocalesAsesoria({ year }: { year: number }) {
  const locales = useColeccion<Local>(COL_LOCALES)
  const cobros = useColeccion<CobroLocal>(COL_COBROS_LOCALES)
  const gastos = useColeccion<GastoLocal>(COL_GASTOS_LOCALES)
  if (locales.cargando || !locales.datos.length) return null
  const totales = totalesDelAnio(locales.datos, cobros.datos, gastos.datos, year).filter(t => t.base || t.gastos || t.local.activo)
  if (!totales.length) return null
  const meses = mesesDelAnio(year)

  return (
    <div className="mt-6 space-y-4 print:space-y-2 print:break-before-page">
      <h2 className="text-sm font-bold text-slate-700 uppercase tracking-wide">Locales comerciales · {year}</h2>
      {totales.map(t => {
        const filas: [string, (m: string, i: number) => number, number, string?][] = [
          ['Renta facturada (base)', (_, i) => t.meses[i].baseCobrada, t.base],
          [`Retención ${t.local.retencionPct} %`, (_, i) => t.meses[i].retenido, t.retencion, 'text-slate-500'],
          ['Cobrado en el banco', (_, i) => t.meses[i].cobrado, t.cobrado],
          ['Gastos', m => gastosDelMes(gastos.datos, m, t.local.id), t.gastos, 'text-red-700'],
          ['Beneficio (base − gastos)', (m, i) => t.meses[i].baseCobrada - gastosDelMes(gastos.datos, m, t.local.id), t.beneficio, 'font-bold'],
        ]
        return (
          <div key={t.local.id} className="bg-white rounded-xl border-2 border-slate-400 overflow-x-auto break-inside-avoid print:rounded-none">
            <table className="text-xs border-collapse w-full table-fixed min-w-[1100px] print:min-w-0 print:text-[8px] tabular-nums" translate="no">
              <colgroup>
                <col className="w-[18%]" />
                {MESES.map(m => <col key={m} />)}
                <col className="w-[8%]" />
              </colgroup>
              <thead>
                <tr className="bg-slate-100">
                  <th className="text-left px-2 py-1.5">
                    {t.local.nombre.toUpperCase()}
                    <span className="block font-normal text-[10px] text-slate-500">{t.local.inquilino}{t.local.cif ? ` · ${t.local.cif}` : ''} · sin IGIC{t.local.impuestoNota ? ` · ${t.local.impuestoNota}` : ''}</span>
                  </th>
                  {MESES.map(m => <th key={m} className="text-right px-1.5">{m}</th>)}
                  <th className="text-right px-2">TOTAL AÑO</th>
                </tr>
              </thead>
              <tbody>
                {filas.map(([etq, f, tot, c]) => (
                  <tr key={etq} className="border-t border-slate-200">
                    <td className={`px-2 py-1 ${c ?? ''}`}>{etq}</td>
                    {meses.map((m, i) => <td key={m} className={`text-right px-1.5 ${c ?? ''}`}>{cifra(f(m, i))}</td>)}
                    <td className={`text-right px-2 font-semibold ${c ?? ''}`}>{cifra(tot)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
      <p className="text-[11px] text-slate-500 print:text-[8px]">
        La renta va <b>sin IGIC</b>. La <b>retención</b> la practica el inquilino (empresa) y la ingresa en Hacienda: es un pago a cuenta del IRPF.
        La base es lo <b>facturado y cobrado</b> en cada mes; el IBI repercutido va dentro.
      </p>
    </div>
  )
}
