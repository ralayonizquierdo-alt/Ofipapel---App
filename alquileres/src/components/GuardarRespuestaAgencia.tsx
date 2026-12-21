import { useState } from 'react'
import { MailOpen, X } from 'lucide-react'
import { useData } from '../contexts/DataContext'

/**
 * Guardar en el Registro un correo o WhatsApp que **contesta la agencia**.
 *
 * Luis, 21/12/2026: las respuestas de Nazaret a las conformidades y cuadres
 * no tenían sitio; el Registro solo apuntaba lo que la aplicación prepara o
 * envía. Esto guarda el texto tal cual, con el apartamento y la fecha del
 * correo, y **no toca reservas ni cobros**: lo que diga la agencia se decide
 * y se corrige aparte. A diferencia de la Entrada rápida, aquí no se lee nada.
 */
export default function GuardarRespuestaAgencia() {
  const { apartments, anotaVolcado } = useData()
  const [abierto, setAbierto] = useState(false)
  const [apto, setApto] = useState('')
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))
  const [asunto, setAsunto] = useState('')
  const [texto, setTexto] = useState('')
  const [hecho, setHecho] = useState('')

  const aptos = [...apartments].filter(a => a.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
  const listo = texto.trim().length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fecha)

  function limpia() {
    setApto(''); setAsunto(''); setTexto('')
    setFecha(new Date().toISOString().slice(0, 10))
  }

  function guardar() {
    if (!listo) return
    const [a, m, d] = fecha.split('-')
    const nombre = apartments.find(x => x.id === apto)?.name
    const partes = [
      `Respuesta de la agencia del ${d}/${m}/${a}`,
      nombre ? `— ${nombre}` : '',
      asunto.trim() ? `· ${asunto.trim()}` : '',
    ].filter(Boolean)
    anotaVolcado({
      origen: 'respuesta-agencia',
      year: Number(a),
      resumen: partes.join(' '),
      texto: texto.trim(),
    })
    setHecho(nombre ? `Guardada la respuesta de ${nombre}.` : 'Guardada la respuesta.')
    limpia()
  }

  if (!abierto) {
    return (
      <div className="mb-5 flex items-center gap-3 flex-wrap">
        <button type="button" onClick={() => { setAbierto(true); setHecho('') }}
          className="flex items-center gap-2 px-4 py-2 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-sm font-medium hover:bg-teal-100">
          <MailOpen size={16} /> Guardar respuesta de la agencia
        </button>
        {hecho && <span className="text-sm text-teal-700">{hecho}</span>}
      </div>
    )
  }

  return (
    <div className="mb-5 bg-white rounded-xl border border-teal-300 p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-slate-800 flex items-center gap-2">
          <MailOpen size={17} className="text-teal-700" /> Respuesta de la agencia
        </h3>
        <button type="button" onClick={() => { setAbierto(false); limpia() }} aria-label="Cerrar"
          className="p-1 rounded hover:bg-slate-100 text-slate-500"><X size={18} /></button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 mb-3">
        <label className="text-sm text-slate-600">
          Apartamento
          <select value={apto} onChange={e => setApto(e.target.value)}
            className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
            <option value="">— Varios o ninguno —</option>
            {aptos.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          Fecha del correo
          <input type="date" value={fecha} onChange={e => setFecha(e.target.value)}
            className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
        </label>
        <label className="text-sm text-slate-600">
          Asunto
          <input value={asunto} onChange={e => setAsunto(e.target.value)} placeholder="Opcional"
            className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
        </label>
      </div>

      <label className="text-sm text-slate-600 block mb-3">
        Texto del correo
        <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={10}
          placeholder="Pega aquí el correo entero"
          className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono" />
      </label>

      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={guardar} disabled={!listo}
          className="px-4 py-2 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 disabled:opacity-40">
          Guardar en el registro
        </button>
        <span className="text-xs text-slate-500">Solo se guarda el texto: no cambia reservas ni cobros.</span>
      </div>
    </div>
  )
}
