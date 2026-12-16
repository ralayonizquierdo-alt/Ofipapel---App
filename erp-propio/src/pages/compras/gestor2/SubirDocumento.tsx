// Gestor 2.0 → «Propuestas de proveedor» → subir a mano una factura, albarán o propuesta que NO llegó por correo
// (Rober, 16/12/2026: «un pedido pendiente que se grabó en Géminis, ¿podría compararlo con la factura final?»).
// Se elige el pedido (del ERP o de GeminisWin) y se sube el PDF (función documento-subir): E-milio lo compara con ese
// pedido, igual que lo que llega al buzón, y las diferencias salen en la lista de abajo para decidirlas y sacar el Excel.
// No escribe nada en GeminisWin. Los proveedores que nunca se comparan (Inforpor, UFP, Exadi) siguen sin compararse.

import { useState } from 'react'
import { Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { aBase64 } from './Expositores'

interface Leido { tipo: string | null; lectura: unknown; error: string | null; pedido_origen: string | null; pedido_tienda: string | null; pedido_numero: number | null; comprobacion: unknown; diferencias: number | null }
interface Candidato { origen: 'ERP' | 'GW'; tienda: string; numero: number; proveedor: string; nombre: string | null }

export function SubirDocumento({ onSubido }: { onSubido: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const [numero, setNumero] = useState('')
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null)
  const [elegido, setElegido] = useState<Candidato | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)

  async function buscar() {
    setError(null)
    setHecho(null)
    setElegido(null)
    setCandidatos(null)
    const n = Number(numero.trim().replace(/^\d+-/, ''))
    if (!Number.isInteger(n) || n <= 0) return setError('Escribe el número del pedido.')
    const [gw, erp] = await Promise.all([
      supabase.from('gw_pedido_proveedor').select('oficina, numero, proveedor_codigo').eq('numero', n).limit(10),
      supabase.from('pedido_proveedor').select('tienda_terminal_codigo, numero, proveedor_codigo').eq('numero', n).limit(10),
    ])
    if (gw.error || erp.error) return setError((gw.error ?? erp.error)?.message ?? 'No se pudo buscar el pedido.')
    const lista: Candidato[] = [
      ...((gw.data ?? []) as { oficina: string; numero: number; proveedor_codigo: string }[]).map((p) => ({ origen: 'GW' as const, tienda: p.oficina, numero: p.numero, proveedor: p.proveedor_codigo, nombre: null })),
      ...((erp.data ?? []) as { tienda_terminal_codigo: string; numero: number; proveedor_codigo: string }[]).map((p) => ({ origen: 'ERP' as const, tienda: p.tienda_terminal_codigo, numero: p.numero, proveedor: p.proveedor_codigo, nombre: null })),
    ]
    if (!lista.length) return setError(`No hay ningún pedido con el número ${n}.`)
    const { data: provs } = await supabase.from('proveedor').select('codigo, nombre').in('codigo', [...new Set(lista.map((c) => c.proveedor))])
    const nombres = new Map(((provs ?? []) as { codigo: string; nombre: string | null }[]).map((p) => [p.codigo, p.nombre]))
    const conNombre = lista.map((c) => ({ ...c, nombre: nombres.get(c.proveedor) ?? null }))
    setCandidatos(conNombre)
    if (conNombre.length === 1) setElegido(conNombre[0])
  }

  async function subir(f: File | undefined) {
    setError(null)
    setHecho(null)
    if (!f || !elegido) return
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return setError('Sube el documento en PDF.')
    if (f.size > 12_000_000) return setError('El PDF pesa demasiado (máximo 12 MB).')
    setLeyendo(true)
    try {
      const { data, error: e } = await supabase.functions.invoke('documento-subir', {
        body: { nombre: f.name, pdf_base64: await aBase64(f), origen: elegido.origen, tienda: elegido.tienda, numero: elegido.numero },
      })
      if (e) throw new Error(e.message)
      if (!data?.ok) throw new Error(data?.error ?? 'No se ha podido subir el documento.')
      // E-milio lo lee y lo compara por su cuenta: se mira el documento cada 5 segundos, hasta 3 minutos.
      let d: Leido | null = null
      for (let i = 0; i < 36; i++) {
        await new Promise((ok) => setTimeout(ok, 5000))
        const { data: fila } = await supabase
          .from('correo_proveedor_documento')
          .select('tipo, lectura, error, pedido_origen, pedido_tienda, pedido_numero, comprobacion, diferencias')
          .eq('id', data.id)
          .maybeSingle()
        const x = fila as Leido | null
        if (x && (x.lectura != null || x.error)) {
          d = x
          break
        }
      }
      const que = d?.tipo === 'factura' ? 'Factura' : d?.tipo === 'albaran' ? 'Albarán' : d?.tipo === 'propuesta' ? 'Propuesta' : 'Documento'
      const esElPedido = d != null && d.pedido_origen === elegido.origen && d.pedido_tienda === elegido.tienda && Number(d.pedido_numero) === elegido.numero
      if (!d) setHecho('El PDF está guardado, pero E-milio todavía no lo ha leído. Lo hará en su próxima pasada (cada 10 minutos): vuelve a mirar aquí en un rato.')
      else if (d.error) setError(`${que} guardado, pero con un aviso: ${d.error}`)
      else if (d.pedido_numero == null) setHecho(`${que} guardado, pero no se ha enlazado con el pedido (puede ser un proveedor que nunca se compara, o que E-milio no lo reconoce). Míralo en «Correo de proveedores».`)
      else if (!esElPedido) setError(`${que} guardado, pero E-milio lo ha enlazado con el pedido ${d.pedido_tienda}-${d.pedido_numero} y no con el que has elegido. Míralo en «Correo de proveedores».`)
      else if (d.comprobacion == null) setHecho(`${que} guardado y enlazado con el pedido, pero no se ha comparado (E-milio no lo ve como factura, albarán ni propuesta). Míralo en «Correo de proveedores».`)
      else if (Number(d.diferencias ?? 0) > 0) setHecho(`${que} comparado: ${d.diferencias} ${Number(d.diferencias) === 1 ? 'diferencia' : 'diferencias'} con el pedido. Está aquí debajo para decidir.`)
      else setHecho(`${que} comparado: cuadra con el pedido, no hay nada que decidir.${d.tipo === 'propuesta' ? '' : ' Queda guardado en «Correo de proveedores».'}`)
      onSubido()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido leer el documento.')
    } finally {
      setLeyendo(false)
    }
  }

  if (!abierto)
    return (
      <button type="button" onClick={() => setAbierto(true)} className="mt-2 inline-flex h-9 items-center gap-1.5 self-start rounded-full border border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]">
        <Upload size={14} /> Subir una factura o albarán que no llegó por correo
      </button>
    )
  return (
    <div className="mt-2 rounded-xl border border-[#c9d3e8] bg-[#f6f8fd] p-3">
      <div className="text-[14px] font-bold">Subir una factura, albarán o propuesta (PDF)</div>
      <p className="text-[13px] text-[#5b6680]">Escribe el número del pedido (del ERP o de GeminisWin), elige cuál es y sube el PDF. Se compara con ese pedido y las diferencias salen aquí debajo.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="text-[13px] font-semibold" htmlFor="subir-doc-numero">Nº de pedido</label>
        <input
          id="subir-doc-numero"
          value={numero}
          onChange={(e) => setNumero(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void buscar()}
          inputMode="numeric"
          placeholder="95845"
          className="h-9 w-[130px] rounded-lg border border-[#c9d3e8] bg-white px-2 text-[14px]"
        />
        <button type="button" onClick={() => void buscar()} className="h-9 rounded-full bg-[#1d3a8a] px-3 text-[13px] font-semibold text-white hover:bg-[#16306f]">Buscar</button>
        <button type="button" onClick={() => setAbierto(false)} className="h-9 rounded-full border border-[#c9d3e8] bg-white px-3 text-[13px] font-semibold text-[#3b4660]">Cerrar</button>
      </div>
      {candidatos && (
        <div className="mt-2 flex flex-col gap-1">
          {candidatos.map((c) => {
            const marcado = elegido?.origen === c.origen && elegido.tienda === c.tienda && elegido.numero === c.numero
            return (
              <button
                key={`${c.origen}-${c.tienda}-${c.numero}`}
                type="button"
                onClick={() => setElegido(c)}
                aria-pressed={marcado}
                className={`rounded-lg border px-3 py-1.5 text-left text-[13px] ${marcado ? 'border-[#1d3a8a] bg-[#e6ecfb] font-semibold' : 'border-[#d5dcec] bg-white'}`}
              >
                {marcado ? '● ' : '○ '}Pedido {c.tienda}-{c.numero} ({c.origen === 'GW' ? 'GeminisWin' : 'ERP'}) · {c.nombre ?? c.proveedor}
              </button>
            )
          })}
        </div>
      )}
      {elegido && (
        <label className={`mt-2 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold ${leyendo ? 'bg-[#c9d3e8] text-[#33415f]' : 'bg-[#1A5C1A] text-white hover:bg-[#144a14]'}`}>
          <Upload size={15} /> {leyendo ? 'Leyendo y comparando… (uno o dos minutos)' : 'Elegir el PDF y comparar'}
          <input type="file" accept=".pdf,application/pdf" className="hidden" disabled={leyendo} onChange={(e) => (void subir(e.target.files?.[0]), (e.target.value = ''))} />
        </label>
      )}
      {error && <p className="mt-2 text-[14px] font-bold text-[#c42b1c]">{error}</p>}
      {hecho && <p className="mt-2 text-[14px] font-semibold text-[#185a18]">{hecho}</p>}
    </div>
  )
}
