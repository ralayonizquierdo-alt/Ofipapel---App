import { useState } from 'react'
import { Check, ClipboardList, Plus, Undo2 } from 'lucide-react'
import { anadePendiente, marcaHecho, usePendientes } from '../lib/pendientes'

/** «17/12». */
const diaMes = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '')

/**
 * La tarjeta «Pendientes» del Dashboard: lo que queda por hacer, compartido
 * entre Luis y Claude. «Hecho» lo pasa abajo; «Deshacer» lo devuelve.
 */
export default function Pendientes() {
  const { pendientes, hechos, error } = usePendientes()
  const [nuevo, setNuevo] = useState('')
  const [fallo, setFallo] = useState('')

  async function anade() {
    if (!nuevo.trim()) return
    try { await anadePendiente(nuevo); setNuevo(''); setFallo('') } catch { setFallo('No se ha podido guardar. Mira la conexión.') }
  }
  async function marca(id: string, hecho: boolean) {
    const p = [...pendientes, ...hechos].find(x => x.id === id)
    if (!p) return
    try { await marcaHecho(p, hecho); setFallo('') } catch { setFallo('No se ha podido guardar. Mira la conexión.') }
  }

  return (
    <div className="mb-6 bg-white rounded-xl shadow-sm border border-amber-200 overflow-hidden">
      <div className="px-4 py-3 bg-amber-50 border-b border-amber-200 flex items-center gap-2">
        <ClipboardList size={18} className="text-amber-700" />
        <h2 className="font-semibold text-amber-900">Pendientes{pendientes.length ? ` (${pendientes.length})` : ''}</h2>
      </div>
      {error && <p className="px-4 py-2 text-sm text-red-600">{error}</p>}
      {pendientes.length === 0 && !error
        ? <p className="px-4 py-3 text-sm text-slate-500">✅ No queda nada pendiente.</p>
        : (
          <ul className="divide-y divide-slate-100">
            {pendientes.map((p, i) => (
              <li key={p.id} className="px-4 py-2.5 flex items-start gap-3">
                <span className="text-sm font-semibold text-amber-700 w-5 shrink-0">{i + 1}.</span>
                <span className="flex-1 text-sm text-slate-800">{p.texto}</span>
                <button onClick={() => marca(p.id, true)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-green-300 text-green-700 hover:bg-green-50">
                  <Check size={14} /> Hecho
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className="px-4 py-3 border-t border-slate-100 flex gap-2">
        <input value={nuevo} onChange={e => setNuevo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') anade() }}
          placeholder="Escribe algo que quede por hacer…"
          className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-slate-300 rounded-lg" />
        <button onClick={anade} disabled={!nuevo.trim()}
          className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40">
          <Plus size={15} /> Añadir
        </button>
      </div>
      {fallo && <p className="px-4 pb-2 text-sm text-red-600">{fallo}</p>}
      {hechos.length > 0 && (
        <details className="border-t border-slate-100">
          <summary className="px-4 py-2 text-xs text-slate-500 cursor-pointer select-none">Hechos ({hechos.length})</summary>
          <ul className="divide-y divide-slate-50">
            {hechos.map(p => (
              <li key={p.id} className="px-4 py-2 flex items-start gap-3">
                <span className="flex-1 text-sm text-slate-400 line-through">{p.texto}</span>
                <span className="shrink-0 text-xs text-slate-400">{diaMes(p.hecho)}{p.hechoPor ? ` · ${p.hechoPor}` : ''}</span>
                <button onClick={() => marca(p.id, false)}
                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded border border-slate-300 text-slate-600 hover:bg-slate-50">
                  <Undo2 size={12} /> Deshacer
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
