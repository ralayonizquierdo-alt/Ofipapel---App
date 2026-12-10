// Gestor de Pedidos 2.0 → Albaranes a clientes (PDF), 10/12/2026 (migración 20261210w_albaranes_pdf_clientes.sql).
// Rober (notas 434/436 de Cowork): los albaranes que no se facturan (copias de Revyrod) se mandaban escaneados. Ahora:
//  · Se eligen cliente y correo (el de la AGENDA de GeminisWin: se escribe la primera vez y se recuerda) y se sueltan los PDF.
//  · «Preparar envío» los sube (bucket privado albaranes_pdf) y deja el envío «por confirmar». No sale nada.
//  · «Enviar» (la confirmación de Rober) manda UN correo con todos los PDF desde compras@ (hasta 18 MB).
import { useCallback, useEffect, useState } from 'react'
import { FileText, Send, Upload, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'

interface Cliente {
  codigo: string
  nombre: string | null
  email: string | null
}
interface Envio {
  id: number
  cliente_codigo: string
  cliente_nombre: string | null
  para: string
  asunto: string
  archivos: { ruta: string; nombre: string; bytes: number }[]
  estado: 'por_confirmar' | 'enviado' | 'cancelado'
  creado_en: string
  enviado_en: string | null
  correo_id: number | null
}

const MAX = 18 * 1024 * 1024
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
const mesActual = () => new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })

export function AlbaranesPdf() {
  const [busca, setBusca] = useState('')
  const [opciones, setOpciones] = useState<Cliente[]>([])
  const [cliente, setCliente] = useState<Cliente | null>(null)
  const [para, setPara] = useState('')
  const [recordado, setRecordado] = useState(false)
  const [asunto, setAsunto] = useState('')
  const [texto, setTexto] = useState('Buenos días:\n\nLes adjuntamos los albaranes del mes.\n\nUn saludo.')
  const [ficheros, setFicheros] = useState<File[]>([])
  const [encima, setEncima] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [envios, setEnvios] = useState<Envio[] | null>(null)
  const [correoEstado, setCorreoEstado] = useState<Record<number, { enviado_en: string | null; error: string | null }>>({})

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('fn_albaran_pdf_lista')
    if (e) return setError(e.message)
    const ls = (data ?? []) as (Envio & { correo_enviado_en: string | null; correo_error: string | null })[]
    setEnvios(ls)
    setCorreoEstado(Object.fromEntries(ls.filter((x) => x.correo_id != null).map((x) => [x.correo_id as number, { enviado_en: x.correo_enviado_en, error: x.correo_error }])))
  }, [])
  useEffect(() => {
    void cargar()
  }, [cargar])

  // Buscador de cliente: por código exacto o por nombre.
  useEffect(() => {
    const q = busca.trim()
    if (cliente || q.length < 2) return setOpciones([])
    const t = setTimeout(async () => {
      const filtro = /^\d+$/.test(q) ? `codigo.eq.${q.padStart(5, '0')},nombre.ilike.%${q}%` : `nombre.ilike.%${q.replace(/[%,()]/g, ' ')}%`
      const { data } = await supabase.from('cliente').select('codigo, nombre, email').or(filtro).order('nombre').limit(10)
      setOpciones((data ?? []) as Cliente[])
    }, 250)
    return () => clearTimeout(t)
  }, [busca, cliente])

  async function elegir(c: Cliente) {
    setCliente(c)
    setOpciones([])
    setBusca(`${c.codigo} · ${c.nombre ?? ''}`)
    setAsunto(`Albaranes ${c.nombre ?? c.codigo} · ${mesActual()}`)
    const { data } = await supabase.from('albaran_pdf_destino').select('para').eq('cliente_codigo', c.codigo).maybeSingle()
    setRecordado(!!data?.para)
    setPara(data?.para ?? '')
  }

  function soltar(lista: FileList | null) {
    if (!lista) return
    const pdfs = [...lista].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
    if (pdfs.length < lista.length) setError('Solo se admiten PDF: lo demás se ha dejado fuera.')
    else setError(null)
    setFicheros((ant) => [...ant, ...pdfs.filter((f) => !ant.some((a) => a.name === f.name && a.size === f.size))])
  }

  const total = ficheros.reduce((s, f) => s + f.size, 0)

  async function preparar() {
    setError(null)
    setAviso(null)
    if (!cliente) return setError('Elige el cliente.')
    if (!para.trim()) return setError('Escribe el correo del cliente (el de la Agenda de su ficha en GeminisWin).')
    if (!ficheros.length) return setError('Suelta los PDF de los albaranes.')
    if (total > MAX) return setError(`Los PDF pesan ${mb(total)}: como mucho 18 MB por correo. Repártelos en dos envíos.`)
    setTrabajando(true)
    const carpeta = `${cliente.codigo}/${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`
    const archivos: { ruta: string; nombre: string; bytes: number }[] = []
    for (const f of ficheros) {
      const ruta = `${carpeta}/${f.name.replace(/[^\w.\- ]+/g, '_')}`
      const { error: e } = await supabase.storage.from('albaranes_pdf').upload(ruta, f, { contentType: 'application/pdf' })
      if (e) {
        setTrabajando(false)
        return setError(`No se ha podido subir «${f.name}»: ${e.message}`)
      }
      archivos.push({ ruta, nombre: f.name, bytes: f.size })
    }
    const { error: e } = await supabase.rpc('fn_albaran_pdf_preparar', { p_cliente: cliente.codigo, p_para: para, p_asunto: asunto, p_texto: texto, p_archivos: archivos })
    setTrabajando(false)
    if (e) return setError(e.message)
    setAviso(`Preparado: ${archivos.length} albaranes para ${cliente.nombre ?? cliente.codigo}. Todavía NO se ha enviado: revísalo abajo y pulsa «Enviar».`)
    setFicheros([])
    setCliente(null)
    setBusca('')
    setPara('')
    await cargar()
  }

  async function enviar(x: Envio) {
    if (!confirm(`¿Enviar ${x.archivos.length} albaranes a ${x.para} desde Compras?`)) return
    setError(null)
    const { error: e } = await supabase.rpc('fn_albaran_pdf_enviar', { p_id: x.id })
    if (e) return setError(e.message)
    await supabase.functions.invoke('correo-enviar').catch(() => {})
    setAviso(`Enviado a ${x.para}. Si Microsoft lo rechaza, sale aquí en rojo.`)
    await cargar()
  }

  async function cancelar(x: Envio) {
    if (!confirm('¿Cancelar este envío? No se manda nada.')) return
    const { error: e } = await supabase.rpc('fn_albaran_pdf_cancelar', { p_id: x.id })
    if (e) return setError(e.message)
    await cargar()
  }

  async function ver(ruta: string) {
    const { data, error: e } = await supabase.storage.from('albaranes_pdf').createSignedUrl(ruta, 300)
    if (e || !data) return setError(e?.message ?? 'No se ha podido abrir el PDF.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h2 className="text-[18px] font-bold">Enviar albaranes en PDF a un cliente</h2>
        <p className="text-[14px] text-[#5b6680]">Sale un solo correo desde Compras con todos los PDF (hasta 18 MB). Nada se envía hasta que pulses «Enviar» abajo.</p>

        <label className="block text-[14px] font-semibold">
          Cliente
          <div className="relative mt-1">
            <input
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value)
                setCliente(null)
              }}
              placeholder="Código o nombre (por ejemplo 01298 o Revyrod)"
              className="h-11 w-full rounded-xl border border-[#d5dcec] px-3 text-[15px] font-normal"
            />
            {opciones.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[#d5dcec] bg-white shadow-lg">
                {opciones.map((c) => (
                  <li key={c.codigo}>
                    <button type="button" onClick={() => void elegir(c)} className="w-full px-3 py-2 text-left text-[15px] font-normal hover:bg-[#f1f5fd]">
                      <span className="font-semibold">{c.codigo}</span> · {c.nombre}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </label>

        {cliente && (
          <>
            <label className="block text-[14px] font-semibold">
              Correo del cliente
              <input value={para} onChange={(e) => setPara(e.target.value)} placeholder="el de la Agenda de su ficha en GeminisWin" className="mt-1 h-11 w-full rounded-xl border border-[#d5dcec] px-3 text-[15px] font-normal" />
              <span className="mt-1 block text-[13px] font-normal text-[#5b6680]">
                {recordado
                  ? 'Es el que se usó la última vez con este cliente.'
                  : `Primera vez: pon el correo de la pestaña AGENDA de su ficha en GeminisWin (no el de la ficha principal${cliente.email ? `, ${cliente.email}` : ''}). Se recordará.`}
              </span>
            </label>
            <label className="block text-[14px] font-semibold">
              Asunto
              <input value={asunto} onChange={(e) => setAsunto(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-[#d5dcec] px-3 text-[15px] font-normal" />
            </label>
            <label className="block text-[14px] font-semibold">
              Texto
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} className="mt-1 w-full rounded-xl border border-[#d5dcec] p-3 text-[15px] font-normal" />
            </label>
          </>
        )}

        <label
          onDragOver={(e) => {
            e.preventDefault()
            setEncima(true)
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => {
            e.preventDefault()
            setEncima(false)
            soltar(e.dataTransfer.files)
          }}
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center text-[15px] ${encima ? 'border-[#1f3a93] bg-[#eef3ff]' : 'border-[#c9d3e8]'}`}
        >
          <Upload size={22} />
          Suelta aquí los PDF de los albaranes, o pulsa para buscarlos
          <input type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(e) => soltar(e.target.files)} />
        </label>

        {ficheros.length > 0 && (
          <ul className="space-y-1 text-[14px]">
            {ficheros.map((f) => (
              <li key={f.name + f.size} className="flex items-center gap-2">
                <FileText size={15} /> {f.name} <span className="text-[#7a849c]">{mb(f.size)}</span>
                <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => setFicheros(ficheros.filter((x) => x !== f))} className="ml-auto rounded-full p-1 hover:bg-[#f1f5fd]">
                  <X size={15} />
                </button>
              </li>
            ))}
            <li className={`font-semibold ${total > MAX ? 'text-[#c42b1c]' : ''}`}>
              {ficheros.length} PDF · {mb(total)} {total > MAX && '(más de 18 MB: repártelos en dos envíos)'}
            </li>
          </ul>
        )}

        <button type="button" disabled={trabajando} onClick={() => void preparar()} className="h-11 rounded-full bg-[#1f3a93] px-6 text-[15px] font-semibold text-white disabled:opacity-50">
          {trabajando ? 'Subiendo…' : 'Preparar envío'}
        </button>
        {error && <p role="alert" className="text-[14px] font-bold text-[#c42b1c]">{error}</p>}
        {aviso && <p className="text-[14px] font-semibold text-[#17773a]">{aviso}</p>}
      </section>

      <section className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h2 className="mb-2 text-[18px] font-bold">Envíos</h2>
        {envios === null && <p className="text-[14px] text-[#5b6680]">Cargando…</p>}
        {envios?.length === 0 && <p className="text-[14px] text-[#5b6680]">Todavía no hay ninguno.</p>}
        <ul className="divide-y divide-[#eef2f8]">
          {envios?.map((x) => {
            const c = x.correo_id != null ? correoEstado[x.correo_id] : undefined
            const peso = x.archivos.reduce((s, a) => s + (a.bytes ?? 0), 0)
            return (
              <li key={x.id} className="space-y-1 py-3 text-[14px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{x.cliente_nombre ?? x.cliente_codigo}</span>
                  <span className="text-[#5b6680]">→ {x.para}</span>
                  <span className="text-[#5b6680]">· {x.archivos.length} PDF · {mb(peso)}</span>
                  <span className="ml-auto">
                    {x.estado === 'por_confirmar' && <span className="rounded-full bg-[#fff4d6] px-3 py-1 font-semibold text-[#8a5a00]">Por confirmar</span>}
                    {x.estado === 'cancelado' && <span className="rounded-full bg-[#eef2f8] px-3 py-1 text-[#5b6680]">Cancelado</span>}
                    {x.estado === 'enviado' &&
                      (c?.enviado_en ? (
                        <span className="rounded-full bg-[#e3f6ea] px-3 py-1 font-semibold text-[#17773a]">Enviado {new Date(c.enviado_en).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>
                      ) : c?.error ? (
                        <span className="rounded-full bg-[#fde8e6] px-3 py-1 font-semibold text-[#c42b1c]">No ha salido</span>
                      ) : (
                        <span className="rounded-full bg-[#eef3ff] px-3 py-1 font-semibold text-[#1f3a93]">Saliendo…</span>
                      ))}
                  </span>
                </div>
                <div className="text-[#5b6680]">{x.asunto}</div>
                {c?.error && !c.enviado_en && <div className="text-[13px] font-semibold text-[#c42b1c]">{c.error}</div>}
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {x.archivos.map((a) => (
                    <button key={a.ruta} type="button" onClick={() => void ver(a.ruta)} className="text-[13px] text-[#1f3a93] underline">
                      {a.nombre}
                    </button>
                  ))}
                </div>
                {x.estado === 'por_confirmar' && (
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => void enviar(x)} className="flex h-10 items-center gap-2 rounded-full bg-[#17773a] px-5 font-semibold text-white">
                      <Send size={15} /> Enviar
                    </button>
                    <button type="button" onClick={() => void cancelar(x)} className="h-10 rounded-full border border-[#d5dcec] px-5 font-semibold hover:bg-[#f1f5fd]">
                      Cancelar
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
