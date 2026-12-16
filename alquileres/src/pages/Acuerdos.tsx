import { useState } from 'react'
import { FileText, Paperclip, Pencil, Plus, Trash2, X } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Modal from '../components/ui/Modal'
import Operativa from '../components/Operativa'
import { OPERATIVA_ACUERDOS } from '../lib/operativas'
import {
  useAcuerdos, guardaAcuerdo, borraAcuerdo, nuevoIdAcuerdo, fechaCorta,
  CON_QUIEN, COMO, ESTADO,
  type Acuerdo, type ConQuien, type ComoSeAcordo, type EstadoAcuerdo,
} from '../lib/acuerdos'
import {
  subeJustificante, abreJustificante, borraJustificante, tamanoLegible, ErrorJustificante, type Justificante,
} from '../lib/justificantes'

/**
 * Acuerdos, pactos y contratos. Ver lib/acuerdos.ts: es el papel, no un cálculo.
 */

const COLOR_ESTADO: Record<EstadoAcuerdo, string> = {
  vigente: 'bg-green-100 text-green-800 border-green-200',
  pendiente: 'bg-amber-100 text-amber-800 border-amber-200',
  caducado: 'bg-slate-100 text-slate-500 border-slate-200',
}

function periodo(a: Acuerdo): string {
  if (a.desde && a.hasta) return `Del ${fechaCorta(a.desde)} al ${fechaCorta(a.hasta)}`
  if (a.desde) return `Desde el ${fechaCorta(a.desde)}`
  if (a.hasta) return `Hasta el ${fechaCorta(a.hasta)}`
  return 'Sin fecha'
}

function Documentos({ docs, onError }: { docs: Justificante[]; onError: (m: string) => void }) {
  if (!docs.length) return null
  return (
    <div className="flex flex-wrap gap-2 mt-2">
      {docs.map(d => (
        <button key={d.url} type="button"
          onClick={() => abreJustificante(d.url).catch(e => onError(e instanceof Error ? e.message : 'No se ha podido abrir.'))}
          className="flex items-center gap-1.5 px-2 py-1 text-xs rounded-md border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 max-w-full">
          <FileText size={13} className="shrink-0" />
          <span className="truncate">{d.nombre}</span>
        </button>
      ))}
    </div>
  )
}

function Tarjeta({ a, onEditar, onError }: { a: Acuerdo; onEditar: () => void; onError: (m: string) => void }) {
  return (
    <div className={`bg-white border rounded-xl p-4 ${a.estado === 'caducado' ? 'border-slate-200 opacity-70' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-center gap-2 mb-1.5">
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
          {CON_QUIEN[a.conQuien]}{a.nombre ? ` · ${a.nombre}` : ''}
        </span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${COLOR_ESTADO[a.estado]}`}>
          {ESTADO[a.estado]}
        </span>
        <button type="button" onClick={onEditar} title="Cambiar este acuerdo"
          className="ml-auto flex items-center gap-1 px-2 py-1 text-xs rounded-md border border-slate-200 text-slate-600 hover:border-blue-300 hover:text-blue-700">
          <Pencil size={12} /> Editar
        </button>
      </div>
      <p className={`font-semibold text-slate-800 ${a.estado === 'caducado' ? 'line-through' : ''}`}>{a.que}</p>
      <p className="text-xs text-slate-500 mt-0.5">{periodo(a)} · {COMO[a.como]}</p>
      {a.detalle && <p className="text-sm text-slate-600 mt-2 whitespace-pre-line">{a.detalle}</p>}
      <Documentos docs={a.documentos} onError={onError} />
    </div>
  )
}

const VACIO = (): Acuerdo => ({
  id: nuevoIdAcuerdo(), conQuien: 'realestate', que: '', como: 'whatsapp', estado: 'vigente', documentos: [], creado: '',
})

function Formulario({ inicial, esNuevo, onCerrar }: { inicial: Acuerdo; esNuevo: boolean; onCerrar: () => void }) {
  const [a, setA] = useState<Acuerdo>(inicial)
  const [subiendo, setSubiendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  /** Lo subido en esta ventana: si se cancela, se borra para no dejar documentos sueltos. */
  const [subidosAhora, setSubidosAhora] = useState<string[]>([])
  /** Lo quitado en esta ventana: solo se borra de verdad al guardar. */
  const [quitados, setQuitados] = useState<Justificante[]>([])
  const pon = <K extends keyof Acuerdo>(k: K, v: Acuerdo[K]) => setA(x => ({ ...x, [k]: v }))
  const pideNombre = a.conQuien !== 'gestor'

  async function adjuntar(ficheros: FileList | null) {
    if (!ficheros?.length) return
    setSubiendo(true); setError('')
    try {
      for (const f of Array.from(ficheros)) {
        const j = await subeJustificante(f, a.desde)
        setA(x => ({ ...x, documentos: [...x.documentos, j] }))
        setSubidosAhora(x => [...x, j.url])
      }
    } catch (e) {
      setError(e instanceof ErrorJustificante ? e.message : 'No se ha podido guardar el documento.')
    } finally { setSubiendo(false) }
  }

  function quitarDoc(d: Justificante) {
    setA(x => ({ ...x, documentos: x.documentos.filter(y => y.url !== d.url) }))
    if (subidosAhora.includes(d.url)) borraJustificante(d.url).catch(() => {})
    else setQuitados(x => [...x, d])
  }

  function cancelar() {
    subidosAhora.filter(u => a.documentos.some(d => d.url === u)).forEach(u => borraJustificante(u).catch(() => {}))
    onCerrar()
  }

  async function guardar() {
    if (!a.que.trim()) { setError('Escribe qué se acordó.'); return }
    if (a.desde && a.hasta && a.hasta < a.desde) { setError('«Hasta» no puede ser antes de «Desde».'); return }
    setGuardando(true); setError('')
    try {
      await guardaAcuerdo({ ...a, que: a.que.trim(), detalle: a.detalle?.trim() || undefined,
        nombre: pideNombre ? a.nombre?.trim() || undefined : undefined,
        desde: a.desde || undefined, hasta: a.hasta || undefined }, esNuevo)
      quitados.forEach(d => borraJustificante(d.url).catch(() => {}))
      onCerrar()
    } catch {
      setError('No se ha podido guardar. Mira la conexión y vuelve a probar.')
      setGuardando(false)
    }
  }

  async function borrar() {
    if (!confirm(`¿Borrar el acuerdo «${a.que}» y sus documentos? No se puede deshacer.\n\nSi solo ha dejado de valer, mejor cambia el estado a «Ya no vale».`)) return
    setGuardando(true)
    try { await borraAcuerdo({ ...a, documentos: [...a.documentos, ...quitados] }); onCerrar() } catch {
      setError('No se ha podido borrar.'); setGuardando(false)
    }
  }

  const campo = 'w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white'
  const etiqueta = 'block text-xs font-semibold text-slate-600 mb-1'

  return (
    <Modal title={esNuevo ? 'Nuevo acuerdo' : 'Editar acuerdo'} onClose={cancelar} size="lg">
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={etiqueta}>Con quién</label>
            <select value={a.conQuien} onChange={e => pon('conQuien', e.target.value as ConQuien)} className={campo}>
              {Object.entries(CON_QUIEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {pideNombre && (
            <div>
              <label className={etiqueta}>Nombre (opcional)</label>
              <input value={a.nombre ?? ''} onChange={e => pon('nombre', e.target.value)} className={campo}
                placeholder={a.conQuien === 'inquilino' ? 'Nombre del inquilino' : 'Persona con la que se habló'} />
            </div>
          )}
        </div>
        <div>
          <label className={etiqueta}>Qué se acordó</label>
          <input value={a.que} onChange={e => pon('que', e.target.value)} className={campo}
            placeholder="En una o dos frases: «Limpieza a 50 € en todos los apartamentos»" />
        </div>
        <div>
          <label className={etiqueta}>Detalle (opcional)</label>
          <textarea value={a.detalle ?? ''} onChange={e => pon('detalle', e.target.value)} rows={3} className={campo}
            placeholder="A qué apartamentos, lo que dijo el mensaje, matices…" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className={etiqueta}>Desde</label>
            <input type="date" value={a.desde ?? ''} onChange={e => pon('desde', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={etiqueta}>Hasta (si caduca)</label>
            <input type="date" value={a.hasta ?? ''} onChange={e => pon('hasta', e.target.value)} className={campo} />
          </div>
          <div>
            <label className={etiqueta}>Cómo</label>
            <select value={a.como} onChange={e => pon('como', e.target.value as ComoSeAcordo)} className={campo}>
              {Object.entries(COMO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className={etiqueta}>Estado</label>
            <select value={a.estado} onChange={e => pon('estado', e.target.value as EstadoAcuerdo)} className={campo}>
              {Object.entries(ESTADO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className={etiqueta}>Documentos (foto del WhatsApp, PDF del contrato…)</label>
          {a.documentos.length > 0 && (
            <ul className="space-y-1 mb-2">
              {a.documentos.map(d => (
                <li key={d.url} className="flex items-center gap-2 text-sm text-slate-700">
                  <FileText size={14} className="text-blue-600 shrink-0" />
                  <button type="button" onClick={() => abreJustificante(d.url).catch(() => setError('No se ha podido abrir.'))}
                    className="truncate text-left text-blue-700 hover:underline">{d.nombre}</button>
                  {d.tamano ? <span className="text-xs text-slate-400 shrink-0">{tamanoLegible(d.tamano)}</span> : null}
                  <button type="button" onClick={() => quitarDoc(d)} title="Quitar este documento"
                    className="ml-auto shrink-0 p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"><X size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          <label className={`inline-flex items-center gap-2 px-3 py-2 text-sm rounded-lg border border-dashed border-slate-300 text-slate-600 cursor-pointer hover:border-blue-400 hover:text-blue-700 ${subiendo ? 'opacity-50 pointer-events-none' : ''}`}>
            <Paperclip size={14} /> {subiendo ? 'Guardando el documento…' : 'Adjuntar documento'}
            <input type="file" multiple accept="image/*,application/pdf" className="hidden"
              onChange={e => { adjuntar(e.target.files); e.target.value = '' }} />
          </label>
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          {!esNuevo && (
            <button type="button" onClick={borrar} disabled={guardando}
              className="flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-50">
              <Trash2 size={14} /> Borrar
            </button>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={cancelar} disabled={guardando}
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">Cancelar</button>
            <button type="button" onClick={guardar} disabled={guardando || subiendo}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default function Acuerdos() {
  const { acuerdos, cargando, error: errorCarga } = useAcuerdos()
  const [filtro, setFiltro] = useState<ConQuien | 'todos'>('todos')
  const [editando, setEditando] = useState<{ a: Acuerdo; nuevo: boolean } | null>(null)
  const [error, setError] = useState('')

  const conQuienes = [...new Set(acuerdos.map(a => a.conQuien))]
  const vistos = acuerdos.filter(a => filtro === 'todos' || a.conQuien === filtro)
  const vigentes = vistos.filter(a => a.estado !== 'caducado')
  const caducados = vistos.filter(a => a.estado === 'caducado')

  return (
    <div className="p-4 md:p-6 max-w-4xl">
      <PageHeader
        title="Acuerdos"
        subtitle="Pactos, contratos y mensajes con la agencia, SOC, el gestor e inquilinos"
        actions={
          <div className="flex flex-wrap justify-end gap-2 ml-auto">
            <select value={filtro} onChange={e => setFiltro(e.target.value as ConQuien | 'todos')}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="todos">Con todos ({acuerdos.length})</option>
              {conQuienes.map(c => (
                <option key={c} value={c}>{CON_QUIEN[c]} ({acuerdos.filter(a => a.conQuien === c).length})</option>
              ))}
            </select>
            <button type="button" onClick={() => setEditando({ a: VACIO(), nuevo: true })}
              className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap">
              <Plus size={15} /> Añadir acuerdo
            </button>
          </div>
        }
      />
      <Operativa titulo="Acuerdos" reglas={OPERATIVA_ACUERDOS} />

      {(error || errorCarga) && <p className="mb-4 text-sm text-red-700">{error || errorCarga}</p>}
      {cargando && <p className="text-sm text-slate-400">Cargando…</p>}
      {!cargando && vistos.length === 0 && !errorCarga && (
        <p className="text-sm text-slate-500">No hay acuerdos{filtro !== 'todos' ? ` con ${CON_QUIEN[filtro]}` : ''}.</p>
      )}

      <div className="space-y-3">
        {vigentes.map(a => <Tarjeta key={a.id} a={a} onError={setError} onEditar={() => setEditando({ a, nuevo: false })} />)}
      </div>
      {caducados.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-semibold text-slate-500">Ya no valen ({caducados.length})</summary>
          <div className="space-y-3 mt-3">
            {caducados.map(a => <Tarjeta key={a.id} a={a} onError={setError} onEditar={() => setEditando({ a, nuevo: false })} />)}
          </div>
        </details>
      )}

      {editando && <Formulario key={editando.a.id} inicial={editando.a} esNuevo={editando.nuevo} onCerrar={() => setEditando(null)} />}
    </div>
  )
}
