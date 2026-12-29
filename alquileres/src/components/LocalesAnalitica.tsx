import { Store } from 'lucide-react'
import { useColeccion } from '../lib/useColeccion'
import { COL_COBROS_LOCALES, COL_GASTOS_LOCALES, COL_LOCALES, type CobroLocal, type GastoLocal, type Local } from '../lib/locales'
import { num } from '../lib/formato'

const eur = (n: number) => `${num(n, 2)} €`

/**
 * Los locales en los beneficios del año (Luis, 28/12/2026). Van aparte de las
 * viviendas —sin IGIC y con retención— y debajo se suma todo.
 */
export default function LocalesAnalitica({ year, meses, resultadoViviendas, titulo }: {
  year: number; meses: number[]; resultadoViviendas: number; titulo: string
}) {
  const locales = useColeccion<Local>(COL_LOCALES)
  const cobros = useColeccion<CobroLocal>(COL_COBROS_LOCALES)
  const gastos = useColeccion<GastoLocal>(COL_GASTOS_LOCALES)
  if (locales.cargando || !locales.datos.length) return null
  const dentro = (aaaamm: string) => aaaamm.startsWith(`${year}-`) && meses.includes(Number(aaaamm.slice(5, 7)))
  const base = cobros.datos.filter(c => dentro(c.mes)).reduce((s, c) => s + c.base, 0)
  const retencion = cobros.datos.filter(c => dentro(c.mes)).reduce((s, c) => s + c.retencion, 0)
  const g = gastos.datos.filter(x => dentro(x.fecha.slice(0, 7))).reduce((s, x) => s + x.importe, 0)
  const beneficio = base - g
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm mb-6 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
      <span className="flex items-center gap-2 font-semibold text-slate-700"><Store size={16} /> Locales {titulo}</span>
      <span>Renta facturada <b className="text-green-700">{eur(base)}</b></span>
      <span className="text-slate-500">retención {eur(retencion)}</span>
      <span>Gastos <b className="text-purple-700">{eur(g)}</b></span>
      <span>Beneficio <b className={beneficio >= 0 ? 'text-blue-700' : 'text-red-700'}>{eur(beneficio)}</b></span>
      <span className="ml-auto">Viviendas + locales: <b className={resultadoViviendas + beneficio >= 0 ? 'text-blue-700' : 'text-red-700'}>{eur(resultadoViviendas + beneficio)}</b></span>
    </div>
  )
}
