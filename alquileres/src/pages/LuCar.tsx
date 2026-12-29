import { Fragment, useMemo, useState } from 'react'
import { FileSpreadsheet, Lock, Trash2 } from 'lucide-react'
import readXlsxFile from 'read-excel-file/browser'
import { useData } from '../contexts/DataContext'
import PageHeader from '../components/ui/PageHeader'
import Modal from '../components/ui/Modal'
import Operativa from '../components/Operativa'
import { OPERATIVA_LUCAR } from '../lib/operativas'
import { eur, num } from '../lib/formato'

/** En las tarjetas, redondeado y como lo escribe Luis: «85.454.-€». */
const redondo = (n: number) => `${num(Math.round(n), 0)}.-€`
/** En las columnas de las tablas, sin el símbolo € (Luis, 29/12/2026). */
const numTabla = (n: number) => num(n, 2)
import { formatDate, today } from '../lib/dateUtils'
import { nanoid } from '../lib/nanoid'
import { usuarioActual } from '../lib/auth'
import { cuentasDe } from '../lib/cuentas'
import { extraeFilas } from '../lib/importExcel'
import { borraDe, guardaEn, useColeccion } from '../lib/useColeccion'
import { COL_COBROS_LOCALES, COL_GASTOS_LOCALES, baseLocalesDelMes, gastosDelMes, leeImporte, type CobroLocal, type GastoLocal } from '../lib/locales'
import {
  COL_LUCAR, COL_LUCAR_REGISTRO, TIPO_LUCAR, filaLucar, leeExcelLucar, sumaFilas,
  type ApunteLucar, type FilaLucar, type LecturaExcelLucar, type RegistroLucar, type TipoLucar,
} from '../lib/lucar'

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const TIPOS = Object.keys(TIPO_LUCAR) as TipoLucar[]
const campo = 'w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm'

/** Solo Luis, de momento (28/12/2026). */
export const PUEDE_VER_LUCAR = () => usuarioActual() === 'Luis'

export default function LuCar() {
  if (!PUEDE_VER_LUCAR()) {
    return (
      <div className="p-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-lg flex gap-3">
          <Lock className="text-slate-400 shrink-0" />
          <p className="text-sm text-slate-600">Esta pantalla es solo de Luis.</p>
        </div>
      </div>
    )
  }
  return <EstadoLuCar />
}

function EstadoLuCar() {
  const { apartments, reservations, payments, expenses, repairs, incomes, occupancies } = useData()
  const apuntes = useColeccion<ApunteLucar>(COL_LUCAR)
  const registro = useColeccion<RegistroLucar>(COL_LUCAR_REGISTRO)
  const cobrosL = useColeccion<CobroLocal>(COL_COBROS_LOCALES)
  const gastosL = useColeccion<GastoLocal>(COL_GASTOS_LOCALES)
  const [year, setYear] = useState(new Date().getFullYear())
  const [vista, setVista] = useState<'meses' | 'apuntes' | 'registro'>('meses')
  const [excel, setExcel] = useState<{ nombre: string; filas: unknown[][] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const datos = useMemo(
    () => ({ apartments: apartments.filter(a => a.active), reservations, payments, expenses, repairs, incomes, occupancies }),
    [apartments, reservations, payments, expenses, repairs, incomes, occupancies],
  )

  const datosEfectivo = useMemo(
    () => ({ ...datos, payments: datos.payments.filter(p => p.paymentMethod === 'efectivo') }),
    [datos],
  )

  const filas = useMemo((): FilaLucar[] => Array.from({ length: 12 }, (_, i) => {
    const m = i + 1
    const mes = `${year}-${String(m).padStart(2, '0')}`
    const t = cuentasDe(datos, year, [m]).total
    // Lo cobrado en efectivo, con el mismo cálculo que el resto (mismo mes
    // contable, mismos apartamentos): solo cambian los cobros que entran.
    const efectivo = cuentasDe(datosEfectivo, year, [m]).total.cobrado
    return filaLucar(m, {
      ingresosViviendas: Math.round((t.ingresos - efectivo) * 100) / 100, ingresosViviendasEfectivo: efectivo, gastosViviendas: t.gastos,
      ingresosLocales: baseLocalesDelMes(cobrosL.datos, mes, false), ingresosLocalesEfectivo: baseLocalesDelMes(cobrosL.datos, mes, true),
      gastosLocales: gastosDelMes(gastosL.datos, mes),
    }, apuntes.datos.filter(a => a.fecha.startsWith(mes)))
  }), [datos, datosEfectivo, year, cobrosL.datos, gastosL.datos, apuntes.datos])
  const total = useMemo(() => sumaFilas(filas), [filas])

  function apuntaRegistro(que: string, texto?: string) {
    const r: RegistroLucar = { id: nanoid(), at: new Date().toISOString(), by: usuarioActual() ?? '—', que, texto }
    guardaEn(COL_LUCAR_REGISTRO, r).catch(e => setError(`No se ha podido apuntar en el registro: ${(e as Error).message}`))
  }

  async function anade(a: Omit<ApunteLucar, 'id' | 'by' | 'createdAt'>) {
    const item: ApunteLucar = { ...a, id: nanoid(), by: usuarioActual() ?? '—', createdAt: new Date().toISOString() }
    await guardaEn(COL_LUCAR, item)
    return item
  }

  async function quita(a: ApunteLucar) {
    if (!confirm(`¿Quitar «${a.concepto}» de ${eur(a.importe)} del ${formatDate(a.fecha)}?`)) return
    await borraDe(COL_LUCAR, a.id)
    apuntaRegistro(`Apunte quitado: ${TIPO_LUCAR[a.tipo]}`, `${formatDate(a.fecha)} · ${a.concepto} · ${eur(a.importe)}`)
  }

  async function abreExcel(f: File) {
    setError(null)
    try { setExcel({ nombre: f.name, filas: extraeFilas(await readXlsxFile(f) as unknown) }) }
    catch (e) { setError(`No he podido leer «${f.name}»: ${(e as Error).message}`) }
  }

  const errorCarga = apuntes.error || registro.error

  return (
    <div className="p-6 space-y-5">
      <PageHeader
        title="Estado financiero Lu&Car"
        subtitle={`Luis y Carmen · ejercicio ${year} · solo lo ves tú`}
        actions={
          <div className="flex flex-wrap gap-2">
            <select value={year} onChange={e => setYear(Number(e.target.value))} className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              {[year - 2, year - 1, year, year + 1].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <label className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 cursor-pointer whitespace-nowrap">
              <FileSpreadsheet size={16} /> Subir Excel
              <input type="file" accept=".xlsx" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void abreExcel(f) }} />
            </label>
          </div>
        }
      />
      <Operativa titulo="Lu&Car" reglas={OPERATIVA_LUCAR} />

      {errorCarga && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">{errorCarga}</div>}
      {error && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">{error}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Kpi t={`Viviendas ${year}`} v={total.ingresosViviendas + total.ingresosViviendasEfectivo} c="text-green-700"
          sub={`banco ${redondo(total.ingresosViviendas)} · efectivo ${redondo(total.ingresosViviendasEfectivo)}`} />
        <Kpi t={`Locales ${year}`} v={total.ingresosLocales + total.ingresosLocalesEfectivo} c="text-green-700"
          sub={`banco ${redondo(total.ingresosLocales)} · efectivo ${redondo(total.ingresosLocalesEfectivo)}`} />
        <Kpi t="Gastos" v={total.gastos} c="text-red-700"
          sub={`viviendas ${redondo(total.gastosViviendas)} · locales ${redondo(total.gastosLocales)}${total.otrosGastos ? ` · otros ${redondo(total.otrosGastos)}` : ''}`} />
        <Kpi t="Adelantado por Ofipapel" v={total.entregas + total.nominas + total.caja} c="text-amber-700" />
        <Kpi t="Resultado" v={total.resultado} c={total.resultado >= 0 ? 'text-blue-800' : 'text-red-700'} />
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {([['meses', 'Mes a mes'], ['apuntes', 'Apuntes'], ['registro', 'Registro']] as const).map(([k, t]) => (
          <button key={k} onClick={() => setVista(k)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${vista === k ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>{t}</button>
        ))}
      </div>

      {vista === 'meses' && <TablaMeses filas={filas} total={total} year={year} />}
      {vista === 'apuntes' && (
        <Apuntes year={year} apuntes={apuntes.datos} onQuita={quita}
          onAnade={async a => { const it = await anade({ ...a, origen: 'manual' }); apuntaRegistro(`Apunte a mano: ${TIPO_LUCAR[it.tipo]}`, `${formatDate(it.fecha)} · ${it.concepto} · ${eur(it.importe)}`) }} />
      )}
      {vista === 'registro' && <Registro registro={registro.datos} />}

      {excel && (
        <ImportarExcel {...excel} onClose={() => setExcel(null)}
          onImporta={async (lectura) => {
            // Lo que ya está (misma fecha, tipo, concepto e importe) no se vuelve
            // a meter: así subir otra vez el mismo Excel no duplica nada.
            const clave = (a: { fecha: string; tipo: string; concepto: string; importe: number }) => `${a.fecha}|${a.tipo}|${a.concepto}|${a.importe}`
            const ya = new Set(apuntes.datos.map(clave))
            const nuevos = lectura.apuntes.filter(a => !ya.has(clave(a)))
            for (const a of nuevos) await anade({ ...a, origen: 'excel', fichero: excel.nombre })
            apuntaRegistro(`Excel subido: ${excel.nombre} · ${nuevos.length} apuntes${nuevos.length < lectura.apuntes.length ? ` (${lectura.apuntes.length - nuevos.length} ya estaban)` : ''}`,
              nuevos.map(a => `${formatDate(a.fecha)} · ${TIPO_LUCAR[a.tipo]} · ${a.concepto} · ${eur(a.importe)}`).join('\n'))
            setExcel(null); setVista('apuntes')
          }} />
      )}
    </div>
  )
}

function Kpi({ t, v, c, sub }: { t: string; v: number; c: string; sub?: string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <p className="text-xs text-slate-500">{t}</p>
      <p className={`text-2xl font-bold mt-1 tabular-nums ${c}`}>{redondo(v)}</p>
      {sub && <p className="text-xs text-slate-400 mt-0.5 tabular-nums">{sub}</p>}
    </div>
  )
}

const COLUMNAS: [keyof Omit<FilaLucar, 'mes'>, string, string][] = [
  ['ingresosViviendas', 'Viviendas · banco', 'text-green-700'],
  ['ingresosViviendasEfectivo', 'Viviendas · efectivo', 'text-green-700'],
  ['ingresosLocales', 'Locales · banco', 'text-green-700'],
  ['ingresosLocalesEfectivo', 'Locales · efectivo', 'text-green-700'],
  ['gastos', 'Gastos', 'text-red-700'],
  ['entregas', 'Entregas a cuenta', 'text-amber-700'],
  ['nominas', 'Compensación nóminas', 'text-amber-700'],
  ['caja', 'Pagos de caja', 'text-amber-700'],
  ['beneficio', 'Beneficio', 'font-semibold'],
  ['impuestos', 'Impuestos', 'text-red-700'],
  ['resultado', 'Resultado', 'font-bold text-blue-800'],
]

function TablaMeses({ filas, total, year }: { filas: FilaLucar[]; total: Omit<FilaLucar, 'mes'>; year: number }) {
  const [abierta, setAbierta] = useState<number | null>(null)
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
      <table className="w-full text-sm tabular-nums min-w-[960px]">
        <thead className="text-xs text-slate-500 bg-slate-50">
          <tr><th className="text-left py-2 px-3">{year} · en €</th>{COLUMNAS.map(([k, t]) => <th key={k} className="text-right px-3">{t}</th>)}</tr>
        </thead>
        <tbody>
          {filas.map(f => (
            <Fragment key={f.mes}>
              <tr onClick={() => setAbierta(abierta === f.mes ? null : f.mes)} className="border-t border-slate-100 cursor-pointer hover:bg-slate-50">
                <td className="py-1.5 px-3">{MESES[f.mes - 1]}</td>
                {COLUMNAS.map(([k, , c]) => <CeldaNum key={k} v={f[k]} c={c} />)}
              </tr>
              {abierta === f.mes && (
                <tr className="bg-slate-50 text-xs text-slate-600">
                  <td />
                  <td colSpan={4} />
                  <td className="text-right px-3 py-1.5">viviendas {num(f.gastosViviendas, 2)}<br />locales {num(f.gastosLocales, 2)}<br />otros {num(f.otrosGastos, 2)}</td>
                  <td colSpan={6} />
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-slate-300 font-semibold">
          <tr><td className="py-2 px-3">Total {year}</td>{COLUMNAS.map(([k, , c]) => <CeldaNum key={k} v={total[k]} c={c} />)}</tr>
        </tfoot>
      </table>
    </div>
  )
}

function CeldaNum({ v, c }: { v: number; c: string }) {
  return <td className={`text-right px-3 ${v === 0 ? 'text-slate-300' : v < 0 && c.includes('bold') ? 'text-red-700 font-bold' : c}`}>{v === 0 ? '—' : num(v, 2)}</td>
}

function Apuntes({ year, apuntes, onAnade, onQuita }: {
  year: number; apuntes: ApunteLucar[]
  onAnade: (a: Omit<ApunteLucar, 'id' | 'by' | 'createdAt' | 'origen'>) => Promise<void>
  onQuita: (a: ApunteLucar) => void
}) {
  const [n, setN] = useState({ fecha: today(), tipo: 'entrega' as TipoLucar, concepto: '', importe: '' })
  const [filtro, setFiltro] = useState<TipoLucar | ''>('')
  const lista = apuntes.filter(a => a.fecha.startsWith(String(year)) && (!filtro || a.tipo === filtro)).sort((a, b) => b.fecha.localeCompare(a.fecha))

  async function anade() {
    const importe = leeImporte(n.importe)
    if (!importe) return
    await onAnade({ fecha: n.fecha, tipo: n.tipo, concepto: n.concepto.trim() || TIPO_LUCAR[n.tipo], importe })
    setN(x => ({ ...x, concepto: '', importe: '' }))
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
        <label className="block"><span className="text-xs text-slate-600">Fecha</span><input type="date" className={campo} value={n.fecha} onChange={e => setN(x => ({ ...x, fecha: e.target.value }))} /></label>
        <label className="block"><span className="text-xs text-slate-600">Tipo</span>
          <select className={campo} value={n.tipo} onChange={e => setN(x => ({ ...x, tipo: e.target.value as TipoLucar }))}>
            {TIPOS.map(t => <option key={t} value={t}>{TIPO_LUCAR[t]}</option>)}
          </select>
        </label>
        <label className="block flex-1 min-w-[200px]"><span className="text-xs text-slate-600">Concepto</span><input className={campo} value={n.concepto} onChange={e => setN(x => ({ ...x, concepto: e.target.value }))} /></label>
        <label className="block"><span className="text-xs text-slate-600">Importe (€)</span><input className={campo} value={n.importe} onChange={e => setN(x => ({ ...x, importe: e.target.value }))} onKeyDown={e => e.key === 'Enter' && anade()} /></label>
        <button onClick={anade} className="px-4 py-1.5 bg-emerald-600 text-white rounded-lg text-sm font-medium">Añadir</button>
      </div>
      <div className="bg-white rounded-xl border border-slate-200">
        <div className="px-4 py-2 border-b border-slate-100 flex items-center gap-2 text-sm">
          <span className="text-slate-500">Ver</span>
          <select className="border border-slate-200 rounded px-2 py-1 text-sm" value={filtro} onChange={e => setFiltro(e.target.value as TipoLucar | '')}>
            <option value="">todos</option>
            {TIPOS.map(t => <option key={t} value={t}>{TIPO_LUCAR[t]}</option>)}
          </select>
        </div>
        {lista.length === 0 ? <p className="p-4 text-sm text-slate-400">Sin apuntes en {year}.</p> : (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-slate-500 bg-slate-50"><tr><th className="text-left py-2 px-3">Fecha</th><th className="text-left px-3">Tipo</th><th className="text-left px-3">Concepto</th><th className="text-right px-3">Importe (€)</th><th className="text-left px-3">Entró</th><th /></tr></thead>
            <tbody>
              {lista.map(a => (
                <tr key={a.id} className="border-t border-slate-100">
                  <td className="py-1.5 px-3">{formatDate(a.fecha)}</td><td className="px-3">{TIPO_LUCAR[a.tipo]}</td><td className="px-3">{a.concepto}</td>
                  <td className="text-right px-3">{numTabla(a.importe)}</td>
                  <td className="px-3 text-xs text-slate-400">{a.origen === 'excel' ? `Excel${a.fichero ? ` · ${a.fichero}` : ''}` : 'a mano'}</td>
                  <td className="px-3 text-right"><button onClick={() => onQuita(a)} className="text-red-600"><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 font-semibold"><tr><td className="py-2 px-3" colSpan={3}>Total</td><td className="text-right px-3">{numTabla(lista.reduce((s, a) => s + a.importe, 0))}</td><td colSpan={2} /></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  )
}

function Registro({ registro }: { registro: RegistroLucar[] }) {
  const lista = [...registro].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
      {lista.length === 0 && <p className="p-4 text-sm text-slate-400">Todavía no hay nada apuntado.</p>}
      {lista.map(r => (
        <details key={r.id} className="px-4 py-2 text-sm">
          <summary className="cursor-pointer">
            <span className="text-slate-400 tabular-nums">{new Date(r.at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>
            <span className="text-slate-500"> · {r.by} · </span>{r.que}
          </summary>
          {r.texto && <pre className="text-xs text-slate-600 whitespace-pre-wrap mt-1.5 font-sans">{r.texto}</pre>}
        </details>
      ))}
    </div>
  )
}

function ImportarExcel({ nombre, filas, onClose, onImporta }: {
  nombre: string; filas: unknown[][]; onClose: () => void; onImporta: (l: LecturaExcelLucar) => Promise<void>
}) {
  const [tipo, setTipo] = useState<TipoLucar | ''>('')
  const [guardando, setGuardando] = useState(false)
  const lectura = useMemo(() => leeExcelLucar(filas, tipo || null), [filas, tipo])
  const suma = (t: TipoLucar) => lectura.apuntes.filter(a => a.tipo === t).reduce((s, a) => s + a.importe, 0)
  return (
    <Modal title={`Subir Excel · ${nombre}`} onClose={onClose} size="xl">
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Necesita una fila de títulos con <b>Fecha</b>, <b>Concepto</b> e <b>Importe</b>; y si trae <b>Tipo</b> (entrega, nómina, caja, impuesto, gasto), se usa.</p>
        {lectura.sinTipo && (
          <label className="flex items-center gap-2">
            <span>El Excel no dice de qué tipo es cada línea. Lo que no se adivine por el concepto, es:</span>
            <select className="border border-slate-300 rounded px-2 py-1" value={tipo} onChange={e => setTipo(e.target.value as TipoLucar | '')}>
              <option value="">— elige —</option>
              {TIPOS.map(t => <option key={t} value={t}>{TIPO_LUCAR[t]}</option>)}
            </select>
          </label>
        )}
        <p><b>{lectura.apuntes.length}</b> apuntes leídos{TIPOS.filter(t => suma(t)).map(t => ` · ${TIPO_LUCAR[t]} ${eur(suma(t))}`).join('')}</p>
        {lectura.saltadas.length > 0 && (
          <details className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <summary className="cursor-pointer">{lectura.saltadas.length} filas no entran</summary>
            <ul className="text-xs mt-1">{lectura.saltadas.slice(0, 50).map(s => <li key={s}>{s}</li>)}</ul>
          </details>
        )}
        {lectura.apuntes.length > 0 && (
          <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs tabular-nums">
              <tbody>{lectura.apuntes.map((a, i) => (
                <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1">{formatDate(a.fecha)}</td><td className="px-2">{TIPO_LUCAR[a.tipo]}</td><td className="px-2">{a.concepto}</td><td className="px-2 text-right">{numTabla(a.importe)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button onClick={onClose} className="px-4 py-2 border border-slate-300 rounded-lg">Cancelar</button>
          <button disabled={!lectura.apuntes.length || guardando} onClick={async () => { setGuardando(true); await onImporta(lectura) }}
            className="px-4 py-2 bg-emerald-600 text-white rounded-lg font-medium disabled:opacity-40">
            {guardando ? 'Guardando…' : `Añadir ${lectura.apuntes.length} apuntes`}
          </button>
        </div>
      </div>
    </Modal>
  )
}
