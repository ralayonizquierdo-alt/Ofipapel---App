import { useMemo, useState } from 'react'
import { FileText, Plus, Pencil, Trash2, Upload, Store } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import PageHeader from '../components/ui/PageHeader'
import Modal from '../components/ui/Modal'
import Operativa from '../components/Operativa'
import { OPERATIVA_LOCALES } from '../lib/operativas'
import { eur, num } from '../lib/formato'

/** En las columnas de las tablas, sin el símbolo € (Luis, 29/12/2026). */
const numTabla = (n: number) => num(n, 2)
import { formatDate, today } from '../lib/dateUtils'
import { nanoid } from '../lib/nanoid'
import { usuarioActual } from '../lib/auth'
import { abreJustificante, subeJustificante, ErrorJustificante } from '../lib/justificantes'
import { textoDePdf } from '../lib/leePdf'
import { borraDe, guardaEn, useColeccion } from '../lib/useColeccion'
import {
  COL_COBROS_LOCALES, COL_GASTOS_LOCALES, COL_LOCALES, RETENCION_POR_DEFECTO, SUBIDA_LABEL,
  filasDelAnio, leeContrato, leeImporte, mesActual, previstoDelMes, rentaDelMes,
  type CobroLocal, type DatosContrato, type FilaMesLocal, type GastoLocal, type Local, type SubidaRenta,
} from '../lib/locales'

/**
 * Locales comerciales (Luis, 28/12/2026): el Local Plaza y el Local Arenal.
 *
 * Cuatro pestañas: las fichas, los cobros de cada mes (lo que toca frente a lo
 * que ha entrado), los gastos de cada local y los contratos. Todo lo que se
 * guarda aquí queda en el Registro de siempre, como lo de las viviendas.
 */

type Pestana = 'fichas' | 'cobros' | 'gastos' | 'contratos'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`

const PLANTILLAS: Pick<Local, 'nombre' | 'edificio'>[] = [
  { nombre: 'Local Plaza', edificio: 'Piso 3 (planta baja)' },
  { nombre: 'Local Arenal', edificio: 'Edf. Arenal (planta baja)' },
]

function localVacio(base?: Partial<Local>): Local {
  return {
    id: nanoid(), nombre: '', activo: true, inquilino: '', inicio: today(), rentas: [], diaPago: 5,
    subida: 'ipc', retencionPct: RETENCION_POR_DEFECTO, ibiRepercutido: false, facturan: 'Luis y Carmen',
    createdAt: new Date().toISOString(), ...base,
  }
}

export default function Locales() {
  const { anotaVolcado } = useData()
  const locales = useColeccion<Local>(COL_LOCALES)
  const cobros = useColeccion<CobroLocal>(COL_COBROS_LOCALES)
  const gastos = useColeccion<GastoLocal>(COL_GASTOS_LOCALES)
  const [pestana, setPestana] = useState<Pestana>('fichas')
  const [year, setYear] = useState(new Date().getFullYear())
  const [editando, setEditando] = useState<Local | null>(null)
  const [error, setError] = useState<string | null>(null)

  const lista = useMemo(() => [...locales.datos].sort((a, b) => a.nombre.localeCompare(b.nombre)), [locales.datos])
  const errorCarga = locales.error || cobros.error || gastos.error

  async function guardaLocal(l: Local, antes: Local | null) {
    setError(null)
    try {
      await guardaEn(COL_LOCALES, l)
      anotaVolcado({
        origen: 'locales',
        resumen: antes ? `Ficha cambiada: ${l.nombre}` : `Local dado de alta: ${l.nombre}`,
        texto: resumenCambios(antes, l),
      })
      setEditando(null)
    } catch (e) {
      setError(`No se ha podido guardar la ficha: ${(e as Error).message}`)
    }
  }

  const tabs: [Pestana, string][] = [['fichas', 'Fichas'], ['cobros', 'Cobros'], ['gastos', 'Gastos'], ['contratos', 'Contratos']]

  return (
    <div className="p-6 space-y-5">
      <PageHeader
        title="Locales comerciales"
        subtitle="Local Plaza · Local Arenal"
        actions={
          <div className="flex flex-wrap gap-2">
            {pestana !== 'fichas' && pestana !== 'contratos' && (
              <select value={year} onChange={e => setYear(Number(e.target.value))}
                className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
                {[year - 2, year - 1, year, year + 1].map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            )}
            <button onClick={() => setEditando(localVacio())}
              className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 whitespace-nowrap">
              <Plus size={16} /> Nuevo local
            </button>
          </div>
        }
      />
      <Operativa titulo="Locales" reglas={OPERATIVA_LOCALES} />

      {errorCarga && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">{errorCarga}</div>}
      {error && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">{error}</div>}

      <div className="flex gap-1 border-b border-slate-200">
        {tabs.map(([k, t]) => (
          <button key={k} onClick={() => setPestana(k)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${pestana === k ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {t}
          </button>
        ))}
      </div>

      {locales.cargando ? <p className="text-sm text-slate-400">Cargando…</p> : lista.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl">
          <p className="font-semibold text-slate-800">Aún no hay ningún local dado de alta</p>
          <p className="text-sm text-slate-600 mt-1">Empieza por la ficha de cada uno. Luego, en «Contratos», se sube el contrato firmado.</p>
          <div className="flex gap-2 mt-4">
            {PLANTILLAS.map(p => (
              <button key={p.nombre} onClick={() => setEditando(localVacio(p))}
                className="flex items-center gap-2 px-4 py-2 bg-slate-800 text-white rounded-lg text-sm font-medium hover:bg-slate-900">
                <Store size={16} /> Dar de alta el {p.nombre}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          {pestana === 'fichas' && <Fichas lista={lista} onEdita={setEditando} />}
          {pestana === 'cobros' && <Cobros lista={lista} cobros={cobros.datos} year={year} />}
          {pestana === 'gastos' && <Gastos lista={lista} gastos={gastos.datos} year={year} />}
          {pestana === 'contratos' && <Contratos lista={lista} onGuarda={guardaLocal} />}
        </>
      )}

      {editando && (
        <FichaLocal inicial={editando} esNuevo={!locales.datos.some(l => l.id === editando.id)}
          onClose={() => setEditando(null)}
          onGuarda={l => guardaLocal(l, locales.datos.find(x => x.id === l.id) ?? null)}
          onBorra={async () => {
            if (!confirm(`¿Borrar la ficha del ${editando.nombre}? Sus cobros y gastos se quedan guardados.`)) return
            await borraDe(COL_LOCALES, editando.id)
            anotaVolcado({ origen: 'locales', resumen: `Ficha borrada: ${editando.nombre}`, texto: resumenCambios(null, editando) })
            setEditando(null)
          }} />
      )}
    </div>
  )
}

/** Lo que dice la ficha, en líneas, para el Registro. */
function lineasFicha(l: Local): Record<string, string> {
  return {
    Nombre: l.nombre,
    Inquilino: l.inquilino + (l.cif ? ` (${l.cif})` : ''),
    Contrato: `${formatDate(l.inicio)}${l.fin ? ` → ${formatDate(l.fin)}` : ''}`,
    Rentas: l.rentas.map(t => `${eur(t.importe)} desde ${nombreMes(t.desde)}`).join(' · ') || '—',
    'Día de pago': String(l.diaPago),
    Fianza: l.fianza ? eur(l.fianza) : '—',
    Subida: SUBIDA_LABEL[l.subida] + (l.subidaPct ? ` ${l.subidaPct} %` : '') + (l.mesSubida ? ` en ${MESES[l.mesSubida - 1]}` : ''),
    Retención: `${l.retencionPct} %`,
    IBI: l.ibiRepercutido ? `repercutido${l.ibiAnual ? ` ${eur(l.ibiAnual)}` : ''}${l.ibiMes ? ` en ${MESES[l.ibiMes - 1]}` : ''}` : 'no se repercute',
    Impuesto: l.impuestoNota || '—',
    Activo: l.activo ? 'sí' : 'no',
  }
}

function resumenCambios(antes: Local | null, ahora: Local): string {
  const b = lineasFicha(ahora)
  if (!antes) return Object.entries(b).map(([k, v]) => `${k}: ${v}`).join('\n')
  const a = lineasFicha(antes)
  const cambios = Object.keys(b).filter(k => a[k] !== b[k]).map(k => `${k}: ${a[k]} → ${b[k]}`)
  return cambios.join('\n') || 'Sin cambios en los datos'
}

/* ───────────────────────────── Fichas ───────────────────────────── */

function Fichas({ lista, onEdita }: { lista: Local[]; onEdita: (l: Local) => void }) {
  const mes = mesActual()
  return (
    <div className="grid md:grid-cols-2 gap-4">
      {lista.map(l => {
        const p = previstoDelMes(l, mes)
        return (
          <div key={l.id} className={`bg-white rounded-xl border ${l.activo ? 'border-slate-200' : 'border-slate-200 opacity-60'} p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-800 text-lg">{l.nombre}</h3>
                <p className="text-xs text-slate-500">{l.edificio}{!l.activo && ' · sin alquilar'}</p>
              </div>
              <button onClick={() => onEdita(l)} className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-300 rounded-lg hover:bg-slate-50">
                <Pencil size={14} /> Editar
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm mt-4">
              <Dato k="Inquilino" v={l.inquilino || '—'} />
              <Dato k="CIF" v={l.cif || '—'} />
              <Dato k="Renta este mes" v={p.renta ? eur(p.renta) : '—'} fuerte />
              <Dato k="A cobrar (−retención)" v={p.aCobrar ? eur(p.aCobrar) : '—'} />
              <Dato k="Día de pago" v={`día ${l.diaPago}`} />
              <Dato k="Fianza" v={l.fianza ? eur(l.fianza) : '—'} />
              <Dato k="Contrato" v={`${formatDate(l.inicio)}${l.fin ? ` → ${formatDate(l.fin)}` : ''}`} />
              <Dato k="Subida" v={SUBIDA_LABEL[l.subida] + (l.mesSubida ? ` · ${MESES[l.mesSubida - 1]}` : '')} />
              <Dato k="Retención" v={`${l.retencionPct} %`} />
              <Dato k="IGIC" v="No" />
              <Dato k="IBI" v={l.ibiRepercutido ? `Repercutido${l.ibiAnual ? ` · ${eur(l.ibiAnual)}` : ''}${l.ibiMes ? ` en ${MESES[l.ibiMes - 1]}` : ''}` : 'No se repercute'} />
              <Dato k="Impuesto (gestor)" v={l.impuestoNota || '—'} />
              <Dato k="Facturan" v={l.facturan || 'Luis y Carmen'} />
              <Dato k="Contrato firmado" v={l.contrato
                ? <button onClick={() => abreJustificante(l.contrato!.url)} className="text-blue-700 underline">{l.contrato.nombre}</button>
                : <span className="text-amber-700">sin subir</span>} />
            </dl>
            {l.notas && <p className="text-xs text-slate-600 mt-3 whitespace-pre-line border-t border-slate-100 pt-2">{l.notas}</p>}
          </div>
        )
      })}
    </div>
  )
}

function Dato({ k, v, fuerte }: { k: string; v: React.ReactNode; fuerte?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-400 uppercase tracking-wide">{k}</dt>
      <dd className={`truncate ${fuerte ? 'font-bold text-slate-800' : 'text-slate-700'}`}>{v}</dd>
    </div>
  )
}

/* ───────────────────────────── Ficha (formulario) ───────────────────────────── */

const campo = 'w-full border border-slate-300 rounded-lg px-3 py-1.5 text-sm'

function Etiqueta({ t, children }: { t: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-xs font-medium text-slate-600">{t}</span><div className="mt-0.5">{children}</div></label>
}

function FichaLocal({ inicial, esNuevo, onClose, onGuarda, onBorra }: {
  inicial: Local; esNuevo: boolean; onClose: () => void; onGuarda: (l: Local) => void; onBorra: () => void
}) {
  const [l, setL] = useState<Local>(inicial)
  const [rentaNueva, setRentaNueva] = useState({ desde: inicial.rentas.length ? mesActual() : inicial.inicio.slice(0, 7), importe: '' })
  const pon = (d: Partial<Local>) => setL(x => ({ ...x, ...d }))
  const numero = (s: string) => (s.trim() === '' ? undefined : leeImporte(s) ?? Number(s))

  function anadeRenta() {
    const importe = leeImporte(rentaNueva.importe)
    if (!importe || !/^\d{4}-\d{2}$/.test(rentaNueva.desde)) return
    pon({ rentas: [...l.rentas.filter(t => t.desde !== rentaNueva.desde), { desde: rentaNueva.desde, importe }].sort((a, b) => a.desde.localeCompare(b.desde)) })
    setRentaNueva({ desde: mesActual(), importe: '' })
  }

  const falta = !l.nombre.trim() ? 'Falta el nombre del local.'
    : !l.inquilino.trim() ? 'Falta el inquilino.'
      : !l.rentas.length ? 'Falta la renta: escríbela abajo y pulsa «Añadir».'
        : null

  return (
    <Modal title={esNuevo ? 'Nuevo local' : `Ficha · ${inicial.nombre}`} onClose={onClose} size="lg">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta t="Nombre"><input className={campo} value={l.nombre} onChange={e => pon({ nombre: e.target.value })} /></Etiqueta>
          <Etiqueta t="Dónde está"><input className={campo} value={l.edificio ?? ''} onChange={e => pon({ edificio: e.target.value })} /></Etiqueta>
          <Etiqueta t="Inquilino (empresa)"><input className={campo} value={l.inquilino} onChange={e => pon({ inquilino: e.target.value })} /></Etiqueta>
          <Etiqueta t="CIF"><input className={campo} value={l.cif ?? ''} onChange={e => pon({ cif: e.target.value.toUpperCase() })} /></Etiqueta>
          <Etiqueta t="Contacto (persona, teléfono, correo)"><input className={campo} value={l.contacto ?? ''} onChange={e => pon({ contacto: e.target.value })} /></Etiqueta>
          <Etiqueta t="Facturan"><input className={campo} value={l.facturan ?? ''} onChange={e => pon({ facturan: e.target.value })} /></Etiqueta>
          <Etiqueta t="Inicio del contrato"><input type="date" className={campo} value={l.inicio} onChange={e => pon({ inicio: e.target.value })} /></Etiqueta>
          <Etiqueta t="Fin del contrato (si lo pone)"><input type="date" className={campo} value={l.fin ?? ''} onChange={e => pon({ fin: e.target.value || undefined })} /></Etiqueta>
          <Etiqueta t="Día de pago de cada mes"><input type="number" min={1} max={31} className={campo} value={l.diaPago} onChange={e => pon({ diaPago: Math.min(31, Math.max(1, Number(e.target.value) || 1)) })} /></Etiqueta>
          <Etiqueta t="Fianza (€)"><input className={campo} defaultValue={l.fianza ?? ''} onBlur={e => pon({ fianza: numero(e.target.value) })} /></Etiqueta>
        </div>

        <div className="border border-slate-200 rounded-lg p-3">
          <p className="text-sm font-semibold text-slate-700">Renta mensual (sin retención, sin IGIC)</p>
          {l.rentas.length > 0 && (
            <ul className="text-sm mt-2 space-y-1">
              {l.rentas.map(t => (
                <li key={t.desde} className="flex items-center gap-3">
                  <span className="w-28 text-slate-500">desde {nombreMes(t.desde)}</span>
                  <span className="font-semibold">{eur(t.importe)}</span>
                  <button onClick={() => pon({ rentas: l.rentas.filter(x => x.desde !== t.desde) })} className="text-red-600 hover:text-red-800"><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end gap-2 mt-2">
            <Etiqueta t="Desde el mes"><input type="month" className={campo} value={rentaNueva.desde} onChange={e => setRentaNueva(r => ({ ...r, desde: e.target.value }))} /></Etiqueta>
            <Etiqueta t="Importe (€)"><input className={campo} value={rentaNueva.importe} onChange={e => setRentaNueva(r => ({ ...r, importe: e.target.value }))} onKeyDown={e => e.key === 'Enter' && anadeRenta()} /></Etiqueta>
            <button onClick={anadeRenta} className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-sm">Añadir</button>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">Cuando suba la renta, se añade otra línea con el mes desde el que vale. Las anteriores se quedan para los meses pasados.</p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Etiqueta t="Subida de la renta">
            <select className={campo} value={l.subida} onChange={e => pon({ subida: e.target.value as SubidaRenta })}>
              {(Object.keys(SUBIDA_LABEL) as SubidaRenta[]).map(s => <option key={s} value={s}>{SUBIDA_LABEL[s]}</option>)}
            </select>
          </Etiqueta>
          <Etiqueta t="Mes de la subida">
            <select className={campo} value={l.mesSubida ?? ''} onChange={e => pon({ mesSubida: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">—</option>
              {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </Etiqueta>
          {l.subida === 'fija'
            ? <Etiqueta t="% de subida"><input className={campo} defaultValue={l.subidaPct ?? ''} onBlur={e => pon({ subidaPct: numero(e.target.value) })} /></Etiqueta>
            : <div />}
          <Etiqueta t="Retención (%)"><input className={campo} defaultValue={l.retencionPct} onBlur={e => pon({ retencionPct: numero(e.target.value) ?? 0 })} /></Etiqueta>
          <Etiqueta t="Impuesto que aplica (lo que diga el gestor)"><input className={campo} value={l.impuestoNota ?? ''} onChange={e => pon({ impuestoNota: e.target.value })} /></Etiqueta>
          <Etiqueta t="IGIC"><input className={`${campo} bg-slate-50`} value="No" disabled /></Etiqueta>
        </div>

        <div className="grid grid-cols-3 gap-3 items-end">
          <label className="flex items-center gap-2 text-sm pb-1.5">
            <input type="checkbox" checked={l.ibiRepercutido} onChange={e => pon({ ibiRepercutido: e.target.checked })} />
            Se le repercute el IBI
          </label>
          {l.ibiRepercutido && <>
            <Etiqueta t="IBI anual (€)"><input className={campo} defaultValue={l.ibiAnual ?? ''} onBlur={e => pon({ ibiAnual: numero(e.target.value) })} /></Etiqueta>
            <Etiqueta t="Se cobra en">
              <select className={campo} value={l.ibiMes ?? ''} onChange={e => pon({ ibiMes: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">—</option>
                {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </Etiqueta>
          </>}
        </div>

        <Etiqueta t="Notas"><textarea rows={3} className={campo} value={l.notas ?? ''} onChange={e => pon({ notas: e.target.value })} /></Etiqueta>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={l.activo} onChange={e => pon({ activo: e.target.checked })} />
          Alquilado ahora (si no, no avisa de cobros)
        </label>

        {falta && <p className="text-sm text-amber-700">{falta}</p>}
        <div className="flex justify-between gap-2 pt-2 border-t border-slate-100">
          {!esNuevo ? <button onClick={onBorra} className="px-3 py-2 text-sm text-red-700 hover:bg-red-50 rounded-lg">Borrar ficha</button> : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 text-sm border border-slate-300 rounded-lg">Cancelar</button>
            <button disabled={!!falta} onClick={() => onGuarda(l)} className="px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium disabled:opacity-40">Guardar</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/* ───────────────────────────── Cobros ───────────────────────────── */

const ESTADO: Record<FilaMesLocal['estado'], [string, string]> = {
  'sin-renta': ['—', 'text-slate-300'],
  anterior: ['antes de 2027', 'text-slate-400'],
  futuro: ['por venir', 'text-slate-400'],
  pendiente: ['aún no vence', 'text-slate-500'],
  vencido: ['SIN COBRAR', 'text-red-700 font-bold'],
  cobrado: ['cobrado', 'text-emerald-700 font-medium'],
  'de-mas': ['cobrado de más', 'text-amber-700 font-medium'],
}

function Cobros({ lista, cobros, year }: { lista: Local[]; cobros: CobroLocal[]; year: number }) {
  const [apuntando, setApuntando] = useState<{ local: Local; fila: FilaMesLocal } | null>(null)
  return (
    <div className="space-y-5">
      {lista.map(l => {
        const filas = filasDelAnio(l, cobros, year)
        const tot = (f: (x: FilaMesLocal) => number) => filas.reduce((s, x) => s + f(x), 0)
        return (
          <div key={l.id} className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 flex items-baseline gap-3">
              <h3 className="font-bold text-slate-800">{l.nombre}</h3>
              <span className="text-xs text-slate-500">{l.inquilino} · paga el día {l.diaPago} · retención {l.retencionPct} %</span>
            </div>
            <table className="w-full text-sm tabular-nums min-w-[820px]">
              <thead className="text-xs text-slate-500 bg-slate-50">
                <tr>
                  <th className="text-left py-2 px-3">Mes · en €</th>
                  <th className="text-right px-3">Renta</th>
                  <th className="text-right px-3">IBI</th>
                  <th className="text-right px-3">Base</th>
                  <th className="text-right px-3">Retención</th>
                  <th className="text-right px-3">A cobrar</th>
                  <th className="text-right px-3">Cobrado</th>
                  <th className="text-right px-3">Falta</th>
                  <th className="text-left px-3">Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filas.map(f => (
                  <tr key={f.mes} className="border-t border-slate-100">
                    <td className="py-1.5 px-3">{nombreMes(f.mes)}</td>
                    <td className="text-right px-3">{f.renta ? numTabla(f.renta) : ''}</td>
                    <td className="text-right px-3">{f.ibi ? numTabla(f.ibi) : ''}</td>
                    <td className="text-right px-3">{f.base ? numTabla(f.base) : ''}</td>
                    <td className="text-right px-3 text-slate-500">{f.retencion ? numTabla(f.retencion) : ''}</td>
                    <td className="text-right px-3 font-medium">{f.aCobrar ? numTabla(f.aCobrar) : ''}</td>
                    <td className="text-right px-3">
                      {f.cobros.map(c => <div key={c.id} title={`${formatDate(c.fecha)}${c.nota ? ` · ${c.nota}` : ''}`}>{numTabla(c.cobrado)} <span className="text-[10px] text-slate-400">{formatDate(c.fecha).slice(0, 5)}{c.efectivo ? ' efectivo' : ''}</span></div>)}
                    </td>
                    <td className={`text-right px-3 ${f.falta > 0.5 && f.estado === 'vencido' ? 'text-red-700' : 'text-slate-400'}`}>{Math.abs(f.falta) > 0.5 ? numTabla(f.falta) : ''}</td>
                    <td className={`px-3 text-xs ${ESTADO[f.estado][1]}`}>{ESTADO[f.estado][0]}</td>
                    <td className="px-3 text-right">
                      {(f.base > 0 || f.cobros.length > 0) && (
                        <button onClick={() => setApuntando({ local: l, fila: f })} className="text-xs px-2 py-1 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap">
                          {f.cobros.length ? 'Ver / apuntar' : 'Apuntar cobro'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 font-semibold">
                <tr>
                  <td className="py-2 px-3">Total {year}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.renta))}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.ibi))}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.base))}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.retencion))}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.aCobrar))}</td>
                  <td className="text-right px-3">{numTabla(tot(x => x.cobrado))}</td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )
      })}
      {apuntando && <ApuntarCobro {...apuntando} onClose={() => setApuntando(null)} />}
    </div>
  )
}

function ApuntarCobro({ local, fila, onClose }: { local: Local; fila: FilaMesLocal; onClose: () => void }) {
  const { anotaVolcado } = useData()
  const [fecha, setFecha] = useState(today())
  const [base, setBase] = useState(fila.base ? String(Math.max(0, fila.base - fila.baseCobrada)).replace('.', ',') : '')
  const [cobradoTxt, setCobradoTxt] = useState('')
  const [nota, setNota] = useState('')
  const [efectivo, setEfectivo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const b = leeImporte(base) ?? 0
  const retencion = Math.round(b * local.retencionPct) / 100
  const cobrado = leeImporte(cobradoTxt) ?? Math.round((b - retencion) * 100) / 100

  async function guarda() {
    if (!b || !fecha) return
    const c: CobroLocal = {
      id: nanoid(), localId: local.id, mes: fila.mes, fecha, base: b, retencion, cobrado,
      nota: nota.trim() || undefined, efectivo: efectivo || undefined, by: usuarioActual() ?? '—', createdAt: new Date().toISOString(),
    }
    try {
      await guardaEn(COL_COBROS_LOCALES, c)
      anotaVolcado({
        origen: 'locales', resumen: `Cobro del ${local.nombre} · ${nombreMes(fila.mes)}`,
        texto: `Fecha: ${formatDate(fecha)}\nBase: ${eur(b)}\nRetención ${local.retencionPct} %: ${eur(retencion)}\nCobrado: ${eur(cobrado)}${efectivo ? ' en efectivo' : ''}${c.nota ? `\nNota: ${c.nota}` : ''}`,
      })
      onClose()
    } catch (e) { setError((e as Error).message) }
  }

  async function quita(c: CobroLocal) {
    if (!confirm(`¿Quitar el cobro de ${eur(c.cobrado)} del ${formatDate(c.fecha)}?`)) return
    await borraDe(COL_COBROS_LOCALES, c.id)
    anotaVolcado({ origen: 'locales', resumen: `Cobro quitado del ${local.nombre} · ${nombreMes(c.mes)}`, texto: `Fecha: ${formatDate(c.fecha)}\nBase: ${eur(c.base)}\nCobrado: ${eur(c.cobrado)}` })
  }

  return (
    <Modal title={`${local.nombre} · ${nombreMes(fila.mes)}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Toca: base <b>{eur(fila.base)}</b> − retención {eur(fila.retencion)} = <b>{eur(fila.aCobrar)}</b> a cobrar.</p>
        {fila.cobros.length > 0 && (
          <ul className="border border-slate-200 rounded-lg divide-y divide-slate-100">
            {fila.cobros.map(c => (
              <li key={c.id} className="flex items-center justify-between px-3 py-1.5">
                <span>{formatDate(c.fecha)} · {eur(c.cobrado)}{c.efectivo && <b className="text-amber-700"> efectivo</b>} <span className="text-slate-400">(base {eur(c.base)})</span>{c.nota && <span className="text-slate-500"> · {c.nota}</span>}</span>
                <button onClick={() => quita(c)} className="text-red-600"><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Etiqueta t="Fecha del cobro"><input type="date" className={campo} value={fecha} onChange={e => setFecha(e.target.value)} /></Etiqueta>
          <Etiqueta t="Base de la factura (€)"><input className={campo} value={base} onChange={e => setBase(e.target.value)} /></Etiqueta>
          <Etiqueta t={`Retención ${local.retencionPct} %`}><input className={`${campo} bg-slate-50`} value={eur(retencion)} disabled /></Etiqueta>
          <Etiqueta t={efectivo ? 'Lo que se cobró (€)' : 'Lo que entró en el banco (€)'}><input className={campo} placeholder={eur(Math.round((b - retencion) * 100) / 100)} value={cobradoTxt} onChange={e => setCobradoTxt(e.target.value)} /></Etiqueta>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={efectivo} onChange={e => setEfectivo(e.target.checked)} /> Pagado en efectivo</label>
        <Etiqueta t="Nota"><input className={campo} value={nota} onChange={e => setNota(e.target.value)} /></Etiqueta>
        {error && <p className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button onClick={onClose} className="px-4 py-2 border border-slate-300 rounded-lg">Cerrar</button>
          <button disabled={!b} onClick={guarda} className="px-4 py-2 bg-emerald-600 text-white rounded-lg font-medium disabled:opacity-40">Apuntar cobro</button>
        </div>
      </div>
    </Modal>
  )
}

/* ───────────────────────────── Gastos ───────────────────────────── */

function Gastos({ lista, gastos, year }: { lista: Local[]; gastos: GastoLocal[]; year: number }) {
  const { anotaVolcado } = useData()
  const [nuevo, setNuevo] = useState({ localId: lista[0]?.id ?? '', fecha: today(), concepto: '', importe: '' })
  const del = gastos.filter(g => g.fecha.startsWith(String(year))).sort((a, b) => b.fecha.localeCompare(a.fecha))
  const nombre = (id: string) => lista.find(l => l.id === id)?.nombre ?? '¿?'

  async function anade() {
    const importe = leeImporte(nuevo.importe)
    if (!importe || !nuevo.concepto.trim() || !nuevo.localId) return
    const g: GastoLocal = { id: nanoid(), localId: nuevo.localId, fecha: nuevo.fecha, concepto: nuevo.concepto.trim(), importe, by: usuarioActual() ?? '—', createdAt: new Date().toISOString() }
    await guardaEn(COL_GASTOS_LOCALES, g)
    anotaVolcado({ origen: 'locales', resumen: `Gasto del ${nombre(g.localId)}: ${g.concepto}`, texto: `Fecha: ${formatDate(g.fecha)}\nImporte: ${eur(g.importe)}` })
    setNuevo(n => ({ ...n, concepto: '', importe: '' }))
  }
  async function quita(g: GastoLocal) {
    if (!confirm(`¿Quitar el gasto «${g.concepto}» de ${eur(g.importe)}?`)) return
    await borraDe(COL_GASTOS_LOCALES, g.id)
    anotaVolcado({ origen: 'locales', resumen: `Gasto quitado del ${nombre(g.localId)}: ${g.concepto}`, texto: `Fecha: ${formatDate(g.fecha)}\nImporte: ${eur(g.importe)}` })
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
        <Etiqueta t="Local">
          <select className={campo} value={nuevo.localId} onChange={e => setNuevo(n => ({ ...n, localId: e.target.value }))}>
            {lista.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
          </select>
        </Etiqueta>
        <Etiqueta t="Fecha"><input type="date" className={campo} value={nuevo.fecha} onChange={e => setNuevo(n => ({ ...n, fecha: e.target.value }))} /></Etiqueta>
        <div className="flex-1 min-w-[200px]"><Etiqueta t="Concepto (IBI, comunidad, reparación…)"><input className={campo} value={nuevo.concepto} onChange={e => setNuevo(n => ({ ...n, concepto: e.target.value }))} /></Etiqueta></div>
        <Etiqueta t="Importe (€)"><input className={campo} value={nuevo.importe} onChange={e => setNuevo(n => ({ ...n, importe: e.target.value }))} onKeyDown={e => e.key === 'Enter' && anade()} /></Etiqueta>
        <button onClick={anade} className="px-4 py-1.5 bg-emerald-600 text-white rounded-lg text-sm font-medium">Añadir gasto</button>
      </div>
      <div className="bg-white rounded-xl border border-slate-200">
        {del.length === 0 ? <p className="p-4 text-sm text-slate-400">Sin gastos en {year}.</p> : (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-xs text-slate-500 bg-slate-50"><tr><th className="text-left py-2 px-3">Fecha</th><th className="text-left px-3">Local</th><th className="text-left px-3">Concepto</th><th className="text-right px-3">Importe (€)</th><th /></tr></thead>
            <tbody>
              {del.map(g => (
                <tr key={g.id} className="border-t border-slate-100">
                  <td className="py-1.5 px-3">{formatDate(g.fecha)}</td><td className="px-3">{nombre(g.localId)}</td><td className="px-3">{g.concepto}</td>
                  <td className="text-right px-3">{numTabla(g.importe)}</td>
                  <td className="px-3 text-right"><button onClick={() => quita(g)} className="text-red-600"><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 font-semibold"><tr><td className="py-2 px-3" colSpan={3}>Total {year}</td><td className="text-right px-3">{numTabla(del.reduce((s, g) => s + g.importe, 0))}</td><td /></tr></tfoot>
          </table>
        )}
      </div>
    </div>
  )
}

/* ───────────────────────────── Contratos ───────────────────────────── */

const ETIQUETA_DATO: Record<string, string> = {
  inquilino: 'Inquilino', cif: 'CIF', renta: 'Renta mensual', fianza: 'Fianza', diaPago: 'Día de pago',
  inicio: 'Inicio', fin: 'Fin', subida: 'Subida', ibiRepercutido: 'IBI repercutido',
}

function Contratos({ lista, onGuarda }: { lista: Local[]; onGuarda: (l: Local, antes: Local) => Promise<void> }) {
  const [leyendo, setLeyendo] = useState<string | null>(null)
  const [lectura, setLectura] = useState<{ local: Local; datos: DatosContrato; contrato: Local['contrato'] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function sube(l: Local, f: File) {
    setError(null); setLeyendo(l.id)
    try {
      const j = await subeJustificante(f)
      const contrato = { ...j, subidoAt: new Date().toISOString(), subidoPor: usuarioActual() ?? '—' }
      let datos: DatosContrato = { pistas: {} }
      if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
        datos = leeContrato(await textoDePdf(f).catch(() => ''))
      }
      // El contrato se engancha a la ficha ya, se revisen o no los datos.
      const conContrato = { ...l, contrato }
      await onGuarda(conContrato, l)
      setLectura({ local: conContrato, datos, contrato })
    } catch (e) {
      setError(e instanceof ErrorJustificante ? e.message : `No se ha podido subir el contrato: ${(e as Error).message}`)
    } finally { setLeyendo(null) }
  }

  return (
    <div className="space-y-4">
      {error && <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">{error}</div>}
      {lista.map(l => (
        <div key={l.id} className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center gap-4">
          <FileText className="text-slate-400" />
          <div className="flex-1 min-w-[220px]">
            <p className="font-semibold text-slate-800">{l.nombre}</p>
            {l.contrato
              ? <p className="text-sm text-slate-600">
                  <button onClick={() => abreJustificante(l.contrato!.url)} className="text-blue-700 underline">{l.contrato.nombre}</button>
                  <span className="text-slate-400"> · subido el {formatDate(l.contrato.subidoAt.slice(0, 10))} por {l.contrato.subidoPor}</span>
                </p>
              : <p className="text-sm text-amber-700">Sin contrato subido</p>}
          </div>
          <label className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium cursor-pointer ${leyendo === l.id ? 'bg-slate-200 text-slate-500' : 'bg-blue-600 text-white hover:bg-blue-700'}`}>
            <Upload size={16} /> {leyendo === l.id ? 'Leyendo…' : l.contrato ? 'Sustituir contrato' : 'Subir contrato (PDF)'}
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={!!leyendo}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sube(l, f) }} />
          </label>
        </div>
      ))}
      {lectura && <RevisarContrato {...lectura} onClose={() => setLectura(null)} onGuarda={onGuarda} />}
    </div>
  )
}

function valorLegible(k: string, v: unknown): string {
  if (v === undefined) return '—'
  if (k === 'renta' || k === 'fianza') return eur(v as number)
  if (k === 'inicio' || k === 'fin') return formatDate(v as string)
  if (k === 'subida') return SUBIDA_LABEL[v as SubidaRenta]
  if (k === 'ibiRepercutido') return v ? 'sí' : 'no'
  return String(v)
}

function RevisarContrato({ local, datos, contrato, onClose, onGuarda }: {
  local: Local; datos: DatosContrato; contrato: Local['contrato']; onClose: () => void; onGuarda: (l: Local, antes: Local) => Promise<void>
}) {
  const encontrados = Object.keys(ETIQUETA_DATO).filter(k => (datos as unknown as Record<string, unknown>)[k] !== undefined)
  const [marcados, setMarcados] = useState<Set<string>>(new Set(encontrados))
  const actual = (k: string): unknown => {
    if (k === 'renta') return rentaDelMes(local, mesActual()) || local.rentas.at(-1)?.importe
    return (local as unknown as Record<string, unknown>)[k]
  }

  function guarda() {
    const d = datos as unknown as Record<string, unknown>
    if (!marcados.size) { onClose(); return }
    const nuevo: Local = { ...local, contrato }
    for (const k of marcados) {
      if (k === 'renta') {
        const desde = (datos.inicio ?? local.inicio).slice(0, 7)
        nuevo.rentas = [...local.rentas.filter(t => t.desde !== desde), { desde, importe: datos.renta!, nota: 'del contrato' }].sort((a, b) => a.desde.localeCompare(b.desde))
      } else (nuevo as unknown as Record<string, unknown>)[k] = d[k]
    }
    void onGuarda(nuevo, local).then(onClose)
  }

  return (
    <Modal title={`Contrato del ${local.nombre}`} onClose={onClose} size="xl">
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          Contrato guardado en la ficha: <b>{contrato?.nombre}</b>.
          {encontrados.length
            ? ' Esto es lo que he sabido leer en él. Revisa cada dato con el contrato delante: solo se pasa a la ficha lo que dejes marcado.'
            : ' No he sabido sacar ningún dato del texto (si es un escaneo, no tiene texto). Se guarda el contrato y los datos se ponen a mano en la ficha.'}
        </p>
        {encontrados.length > 0 && (
          <table className="w-full">
            <thead className="text-xs text-slate-500 bg-slate-50"><tr><th /><th className="text-left py-1.5 px-2">Dato</th><th className="text-left px-2">En la ficha</th><th className="text-left px-2">En el contrato</th><th className="text-left px-2">De dónde lo saco</th></tr></thead>
            <tbody>
              {encontrados.map(k => (
                <tr key={k} className="border-t border-slate-100 align-top">
                  <td className="py-1.5 px-2"><input type="checkbox" checked={marcados.has(k)} onChange={e => setMarcados(s => { const n = new Set(s); if (e.target.checked) n.add(k); else n.delete(k); return n })} /></td>
                  <td className="px-2 font-medium">{ETIQUETA_DATO[k]}</td>
                  <td className="px-2 text-slate-500">{valorLegible(k, actual(k))}</td>
                  <td className="px-2 font-semibold">{valorLegible(k, (datos as unknown as Record<string, unknown>)[k])}</td>
                  <td className="px-2 text-xs text-slate-500 italic">«…{datos.pistas[k]}…»</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button onClick={() => abreJustificante(contrato!.url)} className="px-4 py-2 border border-slate-300 rounded-lg mr-auto">Ver el contrato</button>
          <button onClick={guarda} className="px-4 py-2 bg-emerald-600 text-white rounded-lg font-medium">
            {marcados.size ? `Pasar ${marcados.size} dato${marcados.size === 1 ? '' : 's'} a la ficha` : 'Cerrar'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
