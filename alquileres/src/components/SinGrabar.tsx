import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Copy } from 'lucide-react'
import { useColeccion } from '../lib/useColeccion'
import { COL_SIN_GRABAR, queHay, type SinGrabar } from '../lib/sinGrabar'
import { copiarTexto } from '../lib/copiarTexto'
import { rolDe, usuarioActual } from '../lib/auth'

const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

/** Los mensajes pegados y sin grabar que no están ahora en la caja (Luis, 30/12/2026). */
export function MensajesSinGrabar({ mensajes, onAbrir, onDescartar }: {
  mensajes: SinGrabar[]
  onAbrir: (m: SinGrabar) => void
  onDescartar: (m: SinGrabar) => void
}) {
  return [...mensajes].sort((a, b) => b.at.localeCompare(a.at)).map(m => (
    <div key={m.id} className="border-2 border-red-500 bg-red-50 rounded-lg p-3 space-y-2">
      <p className="flex items-center gap-2 text-sm font-bold text-red-700">
        <AlertTriangle size={16} className="shrink-0" />
        SIN GRABAR: {queHay(m.texto) || 'mensaje sin reconocer'}
      </p>
      <p className="text-xs text-red-800">Pegado el {cuando(m.at)}{m.by ? ` · ${m.by}` : ''}</p>
      <pre className="text-xs font-mono whitespace-pre-wrap break-words text-slate-700 max-h-32 overflow-y-auto">{m.texto}</pre>
      <div className="flex justify-end gap-2 flex-wrap">
        <button type="button" onClick={() => onDescartar(m)}
          className="px-3 py-2 border border-red-300 rounded-lg text-xs font-medium text-red-700 bg-white hover:bg-red-50">
          Descartar
        </button>
        <button type="button" onClick={() => onAbrir(m)}
          className="px-3 py-2 rounded-lg text-xs font-medium text-white bg-red-600 hover:bg-red-700">
          Abrir para grabar
        </button>
      </div>
    </div>
  ))
}

/** La respuesta al grupo de Reservas, ya copiada; el botón la vuelve a copiar. */
export function RespuestaReservas({ texto, copiada }: { texto: string; copiada: boolean }) {
  const [ok, setOk] = useState(copiada)
  const [fallo, setFallo] = useState(false)
  /** Al pulsar se tiene que ver que ha hecho algo, también la segunda vez. */
  const [recien, setRecien] = useState(false)
  const textoRef = useRef<HTMLPreElement>(null)
  async function copia() {
    const bien = await copiarTexto(texto)
    setOk(bien); setFallo(!bien); setRecien(bien)
    if (bien) { window.setTimeout(() => setRecien(false), 2500); return }
    // Queda seleccionado: con Ctrl + C se copia a mano.
    if (textoRef.current) window.getSelection()?.selectAllChildren(textoRef.current)
  }
  return (
    <div className="border-2 border-green-400 bg-green-50 rounded-lg p-3 space-y-2">
      <p className="flex items-center gap-2 text-sm font-bold text-green-800">
        <CheckCircle2 size={16} className="shrink-0" />
        {ok ? 'Respuesta copiada: pégala en el grupo de Reservas (Ctrl + V y Enter)' : 'Copia la respuesta y pégala en el grupo de Reservas'}
      </p>
      <pre ref={textoRef} className="text-xs font-mono whitespace-pre-wrap break-words text-slate-700" translate="no">{texto}</pre>
      {fallo && (
        <p className="text-sm font-semibold text-red-700">El navegador no ha dejado copiar. El texto está seleccionado: pulsa Ctrl + C.</p>
      )}
      <div className="flex justify-end">
        <button type="button" onClick={copia}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-white bg-green-700 hover:bg-green-800">
          {recien ? <CheckCircle2 size={14} /> : <Copy size={14} />} {recien ? '¡Copiada!' : ok ? 'Copiar otra vez' : 'Copiar respuesta'}
        </button>
      </div>
    </div>
  )
}

/**
 * Arriba del Dashboard: lo que quedó sin grabar de antes. Lo que se acaba de
 * pegar no sale aquí, para que la caja no se mueva mientras se trabaja en ella.
 */
export function FranjaSinGrabar() {
  const [desde] = useState(() => new Date().toISOString())
  const { datos } = useColeccion<SinGrabar>(COL_SIN_GRABAR, rolDe(usuarioActual()) === 'gestion')
  const viejos = datos.filter(m => m.at < desde)
  if (!viejos.length) return null
  const que = viejos.map(m => queHay(m.texto) || 'mensaje sin reconocer').join(' · ')
  return (
    <button type="button"
      onClick={() => document.getElementById('entrada-rapida')?.scrollIntoView({ behavior: 'smooth' })}
      className="mb-4 w-full flex items-center gap-3 rounded-lg px-4 py-3 text-left bg-red-700 text-white hover:bg-red-800">
      <AlertTriangle size={18} className="shrink-0" />
      <span className="flex-1 text-sm font-semibold">SIN GRABAR: {que}</span>
      <span className="text-sm underline">Ver</span>
    </button>
  )
}
