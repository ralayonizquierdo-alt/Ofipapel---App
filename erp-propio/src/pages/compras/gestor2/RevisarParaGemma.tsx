// Revisión antes de mandar el Excel a Gemma (Rober, 6/12/2026: «antes de enviar el Excel a Gemma habría que revisar las
// descripciones si están correctas»; campos: descripción y referencia). Enseña las líneas tal como irán en el Excel
// (expositores ya desglosados, descripciones propuestas por la IA), deja corregir descripción y referencia de cada una
// (se guarda al salir del campo) y solo entonces lo pone en la cola de Gemma. Todos los botones que mandaban el Excel a
// Gemma pasan por aquí.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Check, Download, Loader2, Send } from 'lucide-react'
import { Modal } from '../../../components/Modal'
import { supabase } from '../../../lib/supabase'
import { descargarExcelGw, lineasParaRevisarGw, type LineaExcelGw, type PedidoExcelGw } from '../../../lib/excelGeminiswin'

type Fila = LineaExcelGw & { clave: string; tipo: 'linea' | 'sin_alta' | 'expositor' | null }

function tipoDe(l: LineaExcelGw): Fila['tipo'] {
  if (l.linea_sin_alta != null) return 'sin_alta'
  if (l.expositor_id != null) return l.nuevo && l.expositor_linea != null ? 'expositor' : null
  return l.linea != null ? 'linea' : null
}

/** Uso: const { abrir, modal } = useRevisarGemma((texto) => setAviso(texto)); … abrir(tienda, numero); … {modal} */
export function useRevisarGemma(alTerminar?: (texto: string) => void): { abrir: (tienda: string, numero: number) => void; modal: ReactNode } {
  const [pedido, setPedido] = useState<{ tienda: string; numero: number } | null>(null)
  const abrir = useCallback((tienda: string, numero: number) => setPedido({ tienda, numero }), [])
  const modal = pedido ? (
    <RevisarParaGemma
      key={`${pedido.tienda}-${pedido.numero}`}
      tienda={pedido.tienda}
      numero={pedido.numero}
      onCerrar={() => setPedido(null)}
      onHecho={(t) => {
        setPedido(null)
        alTerminar?.(t)
      }}
    />
  ) : null
  return { abrir, modal }
}

function RevisarParaGemma({ tienda, numero, onCerrar, onHecho }: { tienda: string; numero: number; onCerrar: () => void; onHecho: (texto: string) => void }) {
  const [p, setP] = useState<PedidoExcelGw | null>(null)
  const [filas, setFilas] = useState<Fila[]>([])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState<string | null>(null)
  const [guardadas, setGuardadas] = useState<Set<string>>(new Set())
  const [todas, setTodas] = useState(false)
  const [enviando, setEnviando] = useState(false)
  // Artículos nuevos cuya referencia empieza igual que la de una ficha que ya existe (Rober, 30/12/2026).
  // Descripción web de cada artículo nuevo (por línea): es otro campo que el nombre y también se corrige aquí (Rober, 30/12/2026).
  const [web, setWeb] = useState<Record<number, string>>({})
  const [posibles, setPosibles] = useState<{ linea: number; articulo: string; descripcion: string | null; codigo_compra: string | null }[]>([])

  useEffect(() => {
    let vivo = true
    void supabase.rpc('fn_pedido_nuevos_posibles', { p_tienda: tienda, p_numero: numero }).then(({ data, error: e }) => {
      if (!vivo) return
      if (e) return setError(`No se ha podido comprobar si los artículos nuevos ya existen: ${e.message}`)
      setPosibles((data ?? []) as typeof posibles)
    })
    return () => {
      vivo = false
    }
  }, [tienda, numero])

  useEffect(() => {
    let vivo = true
    void lineasParaRevisarGw(tienda, numero).then((r) => {
      if (!vivo) return
      if (typeof r === 'string') return setError(r)
      setP(r)
      setFilas(r.lineas.map((l, i) => ({ ...l, clave: String(i), tipo: tipoDe(l) })))
      // Después de preparar las líneas, que es cuando la IA escribe los textos web que faltan.
      void supabase.from('pedido_proveedor_linea_sin_alta').select('linea, web_observaciones').eq('tienda_terminal_codigo', tienda).eq('numero', numero)
        .then(({ data, error: e }) => {
          if (!vivo) return
          if (e) return setError(`No se han podido leer las descripciones web: ${e.message}`)
          setWeb(Object.fromEntries((data ?? []).map((x) => [x.linea as number, (x.web_observaciones as string | null) ?? ''])))
        })
    })
    return () => {
      vivo = false
    }
  }, [tienda, numero])

  const cambiar = (clave: string, campo: 'descripcion' | 'ref', valor: string) =>
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, [campo]: valor } : f)))

  async function guardar(f: Fila) {
    const orig = p?.lineas[Number(f.clave)]
    if (!f.tipo || !orig || (orig.descripcion === f.descripcion && orig.ref === f.ref)) return
    setGuardando(f.clave)
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras_gw_revisar_linea', {
      p_tienda: tienda,
      p_numero: numero,
      p_tipo: f.tipo,
      p_linea: f.tipo === 'linea' ? f.linea : f.tipo === 'sin_alta' ? f.linea_sin_alta : f.expositor_linea,
      p_descripcion: f.descripcion,
      p_referencia: f.ref,
      p_expositor: f.tipo === 'expositor' ? f.expositor_id : null,
    })
    setGuardando(null)
    if (e) return setError(`${f.ref || 'Línea'}: ${e.message}`)
    const desc = f.descripcion.trim().toUpperCase().slice(0, 60)
    setFilas((fs) => fs.map((x) => (x.clave === f.clave ? { ...x, descripcion: desc, ref: f.ref.trim() } : x)))
    setP((pp) => (pp ? { ...pp, lineas: pp.lineas.map((l, i) => (String(i) === f.clave ? { ...l, descripcion: desc, ref: f.ref.trim() } : l)) } : pp))
    setGuardadas((s) => new Set(s).add(f.clave))
  }

  async function guardarWeb(f: Fila, texto: string) {
    const linea = f.linea_sin_alta
    if (linea == null || (web[linea] ?? '').trim() === texto.trim()) return
    setGuardando(f.clave)
    setError(null)
    const { error: e } = await supabase.rpc('fn_compras_sin_alta_web', { p_tienda: tienda, p_numero: numero, p_linea: linea, p_texto: texto, p_por: 'manual' })
    setGuardando(null)
    if (e) return setError(`${f.ref || 'Línea'}: ${e.message}`)
    setWeb((w) => ({ ...w, [linea]: texto.trim() }))
    setGuardadas((s) => new Set(s).add(f.clave))
  }

  async function mandar(aGemma: boolean) {
    setEnviando(true)
    setError(null)
    const r = await descargarExcelGw(tienda, numero, aGemma ? { descargar: false } : { encolar: false })
    setEnviando(false)
    onHecho(r ?? (aGemma ? 'Queda en la cola de Gemma para subirlo a GeminisWin.' : 'Excel descargado (no va a Gemma).'))
  }

  // Lo que más falla al subir a GeminisWin: artículos nuevos (los da de alta con esta descripción) y líneas sin referencia.
  const aMirar = (f: Fila) => !!f.nuevo || !f.ref?.trim() || !f.descripcion?.trim()
  const visibles = todas ? filas : filas.filter(aMirar)
  const nAMirar = filas.filter(aMirar).length
  const sinAceptar = p?.estado === 'pendiente'

  return (
    <Modal title={`Revisar antes de mandar a Gemma · pedido ${numero}`} onClose={onCerrar} widthClass="max-w-3xl">
      {!p && !error && (
        <p className="flex items-center gap-2 text-[14px] text-[#5b6680]">
          <Loader2 size={16} className="animate-spin" /> Preparando las líneas (expositores desglosados y descripciones propuestas)…
        </p>
      )}
      {p && (
        <div className="flex flex-col gap-3 text-[14px]">
          <p className="text-[#33415f]">
            {p.proveedor_nombre ?? p.proveedor} · {filas.length} líneas en el Excel.{' '}
            {nAMirar ? (
              <>
                <b>{nAMirar}</b> para mirar: artículos nuevos (GeminisWin los dará de alta con esta descripción) o sin referencia.
              </>
            ) : (
              'Ninguna línea nueva ni sin referencia.'
            )}
          </p>
          {sinAceptar && (
            <p className="flex items-start gap-2 rounded-xl border border-[#f1d18a] bg-[#fff8e6] px-3 py-2 text-[13px] text-[#6b4a00]">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              Este pedido aún está pendiente. Si espera la propuesta del proveedor, mándalo a Gemma cuando lo aceptes en «Correo de proveedores». Si es de un proveedor local o del comercial, adelante.
            </p>
          )}
          <label className="flex items-center gap-2 text-[13px] text-[#5b6680]">
            <input type="checkbox" className="h-4 w-4" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
            Ver todas las líneas
          </label>
          {visibles.length > 0 && (
            <div className="max-h-[50vh] overflow-auto rounded-xl border border-[#e3e9f4]">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-[#f4f7fc] text-left text-[12px] uppercase tracking-wide text-[#5b6680]">
                  <tr>
                    <th className="w-[150px] px-2 py-2">Referencia</th>
                    <th className="px-2 py-2">Descripción (máx. 60)</th>
                    <th className="w-[60px] px-2 py-2 text-right">Uds</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((f) => (
                    <tr key={f.clave} className={`border-t border-[#eef2f8] ${f.nuevo ? 'bg-[#fffbe0]' : ''}`}>
                      <td className="px-2 py-1.5 align-top">
                        <input
                          aria-label="Referencia del proveedor"
                          disabled={!f.tipo}
                          value={f.ref ?? ''}
                          onChange={(e) => cambiar(f.clave, 'ref', e.target.value)}
                          onBlur={() => void guardar(f)}
                          className={`h-8 w-full rounded-lg border px-2 tabular-nums disabled:bg-transparent disabled:text-[#33415f] ${!f.ref?.trim() ? 'border-[#e8a39b]' : 'border-[#c9d3e8]'}`}
                          placeholder="Falta"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            aria-label="Descripción para GeminisWin"
                            disabled={!f.tipo}
                            maxLength={60}
                            value={f.descripcion ?? ''}
                            onChange={(e) => cambiar(f.clave, 'descripcion', e.target.value)}
                            onBlur={() => void guardar(f)}
                            className="h-8 w-full rounded-lg border border-[#c9d3e8] px-2 uppercase disabled:border-transparent disabled:bg-transparent disabled:text-[#33415f]"
                          />
                          <span className="w-4 shrink-0" aria-live="polite">
                            {guardando === f.clave ? <Loader2 size={14} className="animate-spin text-[#5b6680]" /> : guardadas.has(f.clave) ? <Check size={14} className="text-[#15803d]" aria-label="Guardado" /> : null}
                          </span>
                        </div>
                        {f.linea_sin_alta != null && web[f.linea_sin_alta] != null && (
                          <label className="mt-1 block text-[12px] text-[#5b6680]">
                            Descripción para la web (no cambia sola al cambiar el nombre)
                            <textarea
                              rows={2}
                              maxLength={2000}
                              defaultValue={web[f.linea_sin_alta]}
                              onBlur={(e) => void guardarWeb(f, e.target.value)}
                              className="mt-0.5 w-full rounded-lg border border-[#c9d3e8] bg-white px-2 py-1 text-[13px] text-[#1c2741]"
                            />
                          </label>
                        )}
                        <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] font-semibold">
                          {f.nuevo && <span className="rounded-full bg-[#fde68a] px-1.5 text-[#6b4a00]">Nuevo</span>}
                          {f.tipo === 'sin_alta' && posibles.filter((x) => x.linea === f.linea_sin_alta).map((x) => (
                            <span key={x.articulo} className="rounded bg-[#fdecea] px-1.5 text-[#9b1c10]">
                              OJO, puede ser el {x.articulo} «{x.descripcion}» (ref. {x.codigo_compra}): compruébalo antes de darlo de alta
                            </span>
                          ))}
                          {f.desglose && <span className="rounded-full bg-[#e6ecfb] px-1.5 text-[#1d3a8a]">Expositor {f.desglose}</span>}
                          {!f.tipo && <span className="text-[#5b6680]">Artículo dado de alta: se cambia en su ficha</span>}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right align-top tabular-nums">{Number(f.unidades).toLocaleString('de-DE')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[12px] text-[#5b6680]">Cada cambio se guarda al salir del campo. Sin tildes ni Ñ en el Excel: se quitan solas.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 rounded-xl border border-[#f2c0bb] bg-[#fdf0ee] px-3 py-2 text-[13px] text-[#9b1c10]">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCerrar} className="h-10 rounded-full px-4 text-[14px] text-[#5b6680] hover:bg-[#f1f4fa]">
          Cancelar
        </button>
        <button
          type="button"
          disabled={!p || enviando || guardando != null}
          onClick={() => void mandar(false)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#c9d3e8] px-4 text-[14px] font-semibold text-[#33415f] hover:bg-[#f1f4fa] disabled:opacity-50"
        >
          <Download size={15} /> Solo descargar
        </button>
        <button
          type="button"
          disabled={!p || enviando || guardando != null}
          onClick={() => void mandar(true)}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#15803d] px-4 text-[14px] font-semibold text-white hover:bg-[#126b33] disabled:opacity-50"
        >
          {enviando ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Revisado, mandar a Gemma
        </button>
      </div>
    </Modal>
  )
}
