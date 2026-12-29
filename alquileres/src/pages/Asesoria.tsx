import { useMemo, useState } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import { COMISIONES_DESDE, EJERCICIO_APP, rejillaAnual } from '../lib/cuentas'
import { filasRealEstate } from '../lib/controlRealEstate'
import { PRECIO_DE_FUERA } from '../lib/priceCalc'
import { COMISION_BOOKING, COMISION_REALE_STATE, COMISION_SOC, hojaAsesoria, type FilaHoja, type Formato, type LineaComision } from '../lib/hojaAsesoria'
import { creaXlsx, descarga, ESTILO, type Celda } from '../lib/exportaExcel'
import PageHeader from '../components/ui/PageHeader'
import CompararGestor from '../components/CompararGestor'
import LocalesAsesoria from '../components/LocalesAsesoria'
import { num } from '../lib/formato'
import Operativa from '../components/Operativa'
import { OPERATIVA_ASESORIA } from '../lib/operativas'

/**
 * La hoja que se le manda a la asesoría, con la forma del Excel de siempre.
 *
 * Un bloque por inmueble: ocupación y días arriba, y debajo la rejilla de
 * conceptos por meses con TOTAL AÑO y TOTAL DEDUCIBLE. Se puede imprimir o
 * guardar en PDF (sale apaisada, sin el menú de la app) y también descargar
 * como .xlsx, que es como la asesoría lo trabaja.
 *
 * Las filas las arma lib/hojaAsesoria.ts sobre lib/cuentas.ts: las mismas
 * cifras que enseña Analítica, y el mismo contenido en papel que en Excel.
 */
export default function Asesoria() {
  const { reservations, payments, repairs, expenses, incomes, occupancies, apartments } = useData()
  const [year, setYear] = useState(new Date().getFullYear() - 1)

  const years = useMemo(() => {
    const s = new Set<string>()
    for (const i of incomes) s.add(String(i.year))
    for (const e of expenses) if (e.expenseDate) s.add(e.expenseDate.slice(0, 4))
    for (const r of reservations) if (r.checkIn) s.add(r.checkIn.slice(0, 4))
    return [...s].filter(Boolean).sort((a, b) => b.localeCompare(a))
  }, [incomes, expenses, reservations])

  // Las comisiones de las agencias, mes a mes: solo orientativas, no se deducen
  // (Luis, 17/12/2026). Las mismas de Control de gestoras, en el mes de entrada
  // (la que viene del año anterior, en enero). Antes de 2026 el canal de las
  // reservas no es de fiar.
  const comisiones = useMemo((): LineaComision[] => {
    const re = new Map<string, number[]>()
    const bk = new Map<string, number[]>()
    if (year < COMISIONES_DESDE) return []
    const anota = (m: Map<string, number[]>, apt: string, mes: number, v: number) => {
      const meses = m.get(apt) ?? Array(12).fill(0)
      meses[mes] = Math.round((meses[mes] + v) * 100) / 100
      m.set(apt, meses)
    }
    for (const f of filasRealEstate(reservations, payments, year)) {
      const mes = Number(f.checkIn.slice(0, 4)) === year ? Number(f.checkIn.slice(5, 7)) - 1 : 0
      anota(re, f.apartmentId, mes, f.comInmobiliaria)
      anota(bk, f.apartmentId, mes, f.comReserva)
    }
    return [
      { etiqueta: COMISION_REALE_STATE, porApt: re },
      { etiqueta: COMISION_BOOKING, porApt: bk },
      // El Arenal lo lleva SOC: su línea va en blanco hasta que se hagan operativos.
      { etiqueta: COMISION_SOC, porApt: new Map(), enBlancoPara: PRECIO_DE_FUERA },
    ]
  }, [reservations, payments, year])


  const filas = useMemo(
    () => hojaAsesoria(
      rejillaAnual(
        { apartments: apartments.filter(a => a.active), reservations, payments, expenses, repairs, incomes, occupancies },
        year,
      ),
      year,
      comisiones,
    ),
    [apartments, reservations, payments, expenses, repairs, incomes, occupancies, year, comisiones],
  )

  // Cada apartamento en su recuadro (Luis, 17/12/2026): un bloque por título.
  const bloques = useMemo(() => {
    const b: FilaHoja[][] = []
    for (const f of filas) {
      if (f.tipo === 'titulo' || !b.length) b.push([])
      b[b.length - 1].push(f)
    }
    return b
  }, [filas])

  const hayDeclarados = useMemo(() => incomes.some(i => i.year === year), [incomes, year])
  // Ejercicio viejo del que solo se guardó el histórico de estancias: no tiene
  // cuentas que mandar, y enseñar una rejilla en blanco haría creer que sí.
  const soloReservas = !hayDeclarados && year < EJERCICIO_APP

  function bajaExcel() {
    descarga(creaXlsx(hojaXlsx(filas, year)), `Alquileres-asesoria-${year}.xlsx`)
  }

  return (
    <div className="p-6 print:p-0">
      {/* La hoja es ancha: en papel solo cabe apaisada. */}
      <style>{'@media print { @page { size: A4 landscape; margin: 10mm } }'}</style>

      <div className="print:hidden">
        <PageHeader
          title="Hoja para la asesoría"
          subtitle={`Ejercicio ${year}`}
          actions={
            <div className="flex flex-wrap gap-2">
              <select value={year} onChange={e => setYear(Number(e.target.value))}
                className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
                {(years.length ? years : [String(year)]).map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <button onClick={bajaExcel} disabled={soloReservas}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 disabled:opacity-40 whitespace-nowrap">
                <FileSpreadsheet size={16} /> Descargar Excel
              </button>
              <button onClick={() => window.print()}
                className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 whitespace-nowrap">
                <Printer size={16} /> Imprimir / PDF
              </button>
            </div>
          }
        />
        <Operativa titulo="Asesoría" reglas={OPERATIVA_ASESORIA} />
      </div>

      {/* Cabecera que solo sale en el papel */}
      <div className="hidden print:block mb-3">
        <h1 className="text-base font-bold">Alquileres vacacionales · Ejercicio {year}</h1>
        <p className="text-[10px] text-slate-500">
          Emitido el {new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
        </p>
      </div>

      {soloReservas ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 max-w-2xl">
          <p className="text-sm font-semibold text-amber-900">
            El ejercicio {year} no tiene cuentas en la aplicación
          </p>
          <p className="text-sm text-amber-800 mt-1.5 leading-relaxed">
            De los años anteriores a {EJERCICIO_APP} solo se cargó el histórico de estancias, para
            tener el calendario. Los ingresos y los gastos de {year} están en el Excel de ese
            ejercicio, que es el que hay que mandar a la asesoría.
          </p>
          <p className="text-sm text-amber-800 mt-2">
            Si se sube aquí el Excel de {year}, esta hoja se rellena sola.
          </p>
        </div>
      ) : filas.length === 0 ? (
        <p className="text-slate-400 text-sm">No hay datos de ese ejercicio.</p>
      ) : (
        <>
          {/* Cada apartamento en su recuadro (Luis, 17/12/2026). Las tablas van
              con el mismo ancho de columnas para que los meses queden alineados. */}
          <div className="overflow-x-auto space-y-4 print:space-y-2 print:overflow-visible">
            {bloques.map((b, i) => (
              <div key={i} className="bg-white rounded-xl border-2 border-slate-400 overflow-hidden min-w-[1100px] break-inside-avoid print:min-w-0 print:rounded-none">
                <table className="text-xs border-collapse w-full table-fixed print:text-[8px]" translate="no">
                  <colgroup>
                    <col className="w-[13%]" />
                    {Array.from({ length: 12 }, (_, k) => <col key={k} />)}
                    <col className="w-[7%]" /><col className="w-[8%]" /><col className="w-[7%]" />
                  </colgroup>
                  <tbody className="tabular-nums">
                    {b.map((f, j) => <Fila key={j} f={f} />)}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          <section className="text-[11px] text-slate-500 leading-relaxed mt-4 pt-3 border-t border-slate-200 print:text-[8px]">
            <p>
              <b>Ingresos brutos</b>: {hayDeclarados
                ? 'los ingresos declarados en el Excel del ejercicio.'
                : 'los cobros registrados en la aplicación, porque este ejercicio no tiene Excel cargado.'}
              {' '}<b>TOTAL DEDUCIBLE</b>: los gastos ligados al alquiler van al 100 % (limpieza,
              lavandería); los de la vivienda —luz, agua, IBI, basura, comunidad,
              profesionales, reparaciones— en proporción a los días alquilados de <i>ese</i> inmueble.
              El IGIC va calculado al 7 %; si el alquiler está exento por no prestarse servicios de
              hostelería, esa fila no aplica.
            </p>
          </section>
        </>
      )}

      <LocalesAsesoria year={year} />

      {/* Lo que llega de fuera, para contrastarlo con lo nuestro. Va al final
          porque es una herramienta de revisión, no parte de la hoja que se
          manda: en el papel sale solo si se ha cargado algo. */}
      <div className="mt-8">
        <CompararGestor />
      </div>
    </div>
  )
}

/* ───────────────────────── pantalla y papel ───────────────────────── */

const eur = (n: number) =>
  num(n, 2) + ' €'

function texto(v: number | string | null, formato: Formato): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  if (formato === 'porcentaje') return `${Math.round(v * 100)} %`
  if (formato === 'entero') return v ? String(v) : ''
  if (formato === 'euros') return v ? eur(v) : '—'
  return String(v)
}

function Fila({ f }: { f: FilaHoja }) {
  if (f.tipo === 'titulo') return (
    <tr className="break-inside-avoid">
      <td colSpan={16} className="px-2 pt-2 pb-1 font-bold text-sm text-slate-800 print:text-[10px] print:pt-1">
        {f.etiqueta}
      </td>
    </tr>
  )

  if (f.tipo === 'seccion') return (
    <tr>
      <td colSpan={16} className="pt-2 pb-1 font-semibold text-slate-600 border-b border-slate-200">
        {f.etiqueta}
      </td>
    </tr>
  )

  const cabecera = f.tipo === 'cabecera'
  const total = f.tipo === 'total'
  const trClase = cabecera
    ? 'bg-slate-800 text-white'
    : total ? 'bg-slate-100 font-semibold' : 'border-b border-slate-100'
  const tdClase = cabecera ? 'px-1.5 py-1.5 text-center font-medium' : 'px-1.5 py-1 text-right whitespace-nowrap'

  return (
    <tr className={`${trClase} break-inside-avoid`}>
      <th scope="row" className={`px-1.5 py-1 text-left font-normal ${cabecera ? 'font-medium' : ''} ${total ? 'font-semibold' : ''}`}>
        {f.etiqueta}
      </th>
      {f.meses.map((v, i) => (
        <td key={i} className={tdClase}>{texto(v, f.formato)}</td>
      ))}
      <td className={`${tdClase} ${cabecera ? '' : 'font-semibold text-slate-800 bg-slate-50'}`}>
        {texto(f.anio, f.formato)}
      </td>
      {/* NO DEDUCIBLES: las comisiones de las agencias, en rojo (Luis, 17/12/2026). */}
      <td className={`${tdClase} ${cabecera ? 'bg-red-700' : 'font-semibold text-red-600 bg-red-50/60'}`}
        title={cabecera ? 'Solo orientativas: se declara el neto, así que no se deducen' : undefined}>
        {cabecera ? <>NO DEDUCIBLES<br /><span className="font-normal">Comisiones Agencias</span></>
          : f.noDeducible ? texto(f.noDeducible, f.formato) : ''}
      </td>
      <td className={`${tdClase} ${cabecera ? '' : 'font-semibold text-slate-800 bg-slate-50'}`}>
        {texto(f.deducible, f.formato)}
      </td>
    </tr>
  )
}

/* ───────────────────────────── el .xlsx ───────────────────────────── */

/**
 * Las mismas filas, pero como celdas de Excel: los números van como números
 * —no como texto— para que la asesoría pueda sumarlos y filtrarlos.
 */
function hojaXlsx(filas: FilaHoja[], year: number) {
  const estilo = (f: FilaHoja): number => {
    if (f.tipo === 'cabecera') return ESTILO.cabecera
    if (f.tipo === 'total') return ESTILO.eurosTotal
    if (f.formato === 'porcentaje') return ESTILO.porcentaje
    if (f.formato === 'entero') return ESTILO.entero
    if (f.formato === 'euros') return ESTILO.euros
    return ESTILO.normal
  }

  const celda = (v: number | string | null, f: FilaHoja): Celda => {
    if (v === null || v === undefined) return { v: null, s: estilo(f) }
    if (typeof v === 'string') return { v, s: estilo(f) }
    // El 0 de un importe se deja en blanco, igual que en el Excel de siempre.
    // El de la ocupación no: un mes vacío es «0,0 %», y dejarlo en blanco hace
    // que la fila parezca que falta.
    if (f.formato === 'porcentaje') return { v, s: estilo(f) }
    return { v: v || null, s: estilo(f) }
  }

  const cuerpo: Celda[][] = filas.map(f => {
    if (f.tipo === 'titulo') return [{ v: f.etiqueta, s: ESTILO.titulo }]
    if (f.tipo === 'seccion') return [{ v: f.etiqueta, s: ESTILO.total }]
    const et = f.tipo === 'cabecera'
      ? { v: f.etiqueta, s: ESTILO.cabecera }
      : { v: f.etiqueta, s: f.tipo === 'total' ? ESTILO.total : ESTILO.concepto }
    const noDed: Celda = f.tipo === 'cabecera' ? celda(f.noDeducible, f)
      : typeof f.noDeducible === 'number' && f.noDeducible ? { v: f.noDeducible, s: ESTILO.eurosRojo } : { v: null, s: estilo(f) }
    return [et, ...f.meses.map(v => celda(v, f)), celda(f.anio, f), noDed, celda(f.deducible, f)]
  })

  return {
    nombre: `Asesoría ${year}`,
    anchos: [34, ...Array(12).fill(12), 14, 18, 16],
    filas: [
      [{ v: `ALQUILERES VACACIONALES · EJERCICIO ${year}`, s: ESTILO.titulo }],
      [],
      ...cuerpo,
    ] as Celda[][],
  }
}
