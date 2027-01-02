import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileDown, Printer, RefreshCw, Search, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { GwDate, GwGroup, GwInput, GwSelect, formatGw } from '../../components/gw'
import { gwConCeros } from '../../components/gw/GwListaOrdenada'
import { cargarFacturaGw, facturaGwPdf, nombrePdfFacturaGw } from './facturaGwPdf'
import { cargarFacturaResumida, facturaResumidaPdf, nombrePdfResumida } from './facturaResumidaPdf'
import { cargarAlbaranGw, cargarFacturaDavidGw, docDavidPdf, nombrePdfDavid } from './docDavidPdf'

// Facturación → Imprimir Facturas y Albaranes (Rober, 20/12/2026: «desde Geminis es bastante lento»). Busca en la
// copia de GeminisWin y saca los documentos con los formatos de GeminisWin: a la impresora o en PDF para el correo.
//   · Facturas: FACTGLO2.FRX o FACTURA_2021_DAVID.FRX.
//   · Albaranes: ALBARAN_2021_DAVID.FRX.
// «Actualizar desde GeminisWin» (Rober, 20/12/2026: «si yo modifico una factura ahora y necesito enviarla por mail, no
// quiero esperar 10 minutos»): deja una petición (fn_gw_actualizar_pedir) que el espejo del PC de la oficina atiende en
// segundos releyendo solo ese documento (espejo_geminiswin.py --peticiones); aquí se espera mirando su estado.

type Doc = 'factura' | 'albaran'
type Formato = 'factglo2' | 'david' | 'resumida'

interface Fila {
  oficina: string
  /** id_factura o id_venta. */
  id_factura: number
  numero: number
  fecha: string | null
  cliente_codigo: string | null
  nombre: string | null
  total: number | null
  estado: string | null
}

const hoy = () => new Date().toISOString().slice(0, 10)
const haceDias = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10)
const fechaEs = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const clave = (f: Fila) => `${f.oficina}/${f.id_factura}`
const FORMATO_KEY = 'erp.imprimirFacturas.formato'

/** Abre el diálogo de impresión del navegador con el PDF, sin cambiar de pestaña. */
function imprimirBlob(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const marco = document.createElement('iframe')
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  marco.src = url
  marco.onload = () => {
    setTimeout(() => {
      marco.contentWindow?.focus()
      marco.contentWindow?.print()
    }, 200)
  }
  document.body.appendChild(marco)
  // El diálogo de impresión deja el hilo parado mientras está abierto; se limpia bastante después.
  setTimeout(() => {
    marco.remove()
    URL.revokeObjectURL(url)
  }, 10 * 60 * 1000)
}

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export function ImprimirFacturasGwPage() {
  const navigate = useNavigate()
  const [docTipo, setDocTipo] = useState<Doc>('factura')
  const [formato, setFormatoState] = useState<Formato>(() => {
    const g = localStorage.getItem(FORMATO_KEY)
    return g === 'david' || g === 'resumida' ? g : 'factglo2'
  })
  const setFormato = (f: Formato) => {
    localStorage.setItem(FORMATO_KEY, f)
    setFormatoState(f)
  }
  const [numero, setNumero] = useState('')
  const [cliente, setCliente] = useState('')
  const [desde, setDesde] = useState<string | null>(haceDias(7))
  const [hasta, setHasta] = useState<string | null>(hoy())
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const [buscando, setBuscando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [actualizando, setActualizando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  async function buscar(tipo: Doc = docTipo) {
    setBuscando(true)
    setError('')
    setAviso('')
    try {
      let q =
        tipo === 'factura'
          ? supabase.from('gw_factura').select('oficina, id_factura, numero, fecha, cliente_codigo, nombre, total, estado')
          : supabase.from('gw_venta').select('oficina, id_factura:id_venta, numero:id_venta, fecha, cliente_codigo, nombre, total, factura_id')
      if (numero.trim()) q = q.eq(tipo === 'factura' ? 'numero' : 'id_venta', Number(numero.trim()))
      else {
        if (cliente.trim()) q = q.eq('cliente_codigo', gwConCeros(cliente.trim()))
        if (desde) q = q.gte('fecha', desde)
        if (hasta) q = q.lte('fecha', hasta)
      }
      const { data, error: e } = await q
        .order('fecha', { ascending: false })
        .order(tipo === 'factura' ? 'numero' : 'id_venta', { ascending: false })
        .limit(500)
      if (e) throw new Error(e.message)
      const fs = ((data ?? []) as unknown as (Fila & { factura_id?: number | null })[]).map((f) =>
        tipo === 'factura' ? f : { ...f, estado: f.factura_id ? 'Facturado' : 'Sin facturar' },
      )
      setFilas(fs)
      setMarcadas(new Set(fs.length === 1 ? [clave(fs[0])] : []))
      const elDoc = tipo === 'factura' ? 'La factura' : 'El albarán'
      if (!fs.length) setAviso(numero.trim() ? `${elDoc} ${numero.trim()} no está (todavía) en la copia de GeminisWin: pulsa «Actualizar de GeminisWin» para traerl${tipo === 'factura' ? 'a' : 'o'}.` : `No hay ${tipo === 'factura' ? 'facturas' : 'albaranes'} con esos datos.`)
      else if (fs.length === 500) setAviso('Salen solo las 500 últimas: afina la búsqueda.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBuscando(false)
    }
  }

  useEffect(() => {
    void buscar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const seleccion = () => (filas ?? []).filter((f) => marcadas.has(clave(f)))

  async function generar(fs: Fila[]): Promise<{ blob: Blob; nombres: string[]; numeros: number[] } | null> {
    if (!fs.length) {
      setError('Marca al menos una factura.')
      return null
    }
    setTrabajando(true)
    setError('')
    setAviso('')
    try {
      // Por orden de número, como saldrían de GeminisWin.
      const orden = [...fs].sort((a, b) => a.numero - b.numero)
      const fallos: string[] = []
      const cargar = async <T,>(fn: (f: Fila) => Promise<T>) => {
        const out: T[] = []
        for (const f of orden) {
          try {
            out.push(await fn(f))
          } catch (e) {
            fallos.push((e as Error).message)
          }
        }
        if (fallos.length) setError(fallos.join(' · '))
        return out
      }
      // Factura resumida (Rober, 2/1/2027): FACTGLO1, una línea por albarán.
      if (docTipo === 'factura' && formato === 'resumida') {
        const fac = await cargar((f) => cargarFacturaResumida({ oficina: f.oficina, id_factura: f.id_factura }))
        if (!fac.length) return null
        return { blob: await facturaResumidaPdf(fac), nombres: fac.map(nombrePdfResumida), numeros: fac.map((f) => f.numero) }
      }
      if (docTipo === 'factura' && formato === 'factglo2') {
        const fac = await cargar((f) => cargarFacturaGw({ oficina: f.oficina, id_factura: f.id_factura }))
        if (!fac.length) return null
        return { blob: await facturaGwPdf(fac), nombres: fac.map(nombrePdfFacturaGw), numeros: fac.map((f) => f.numero) }
      }
      const docs = await cargar((f) => (docTipo === 'factura' ? cargarFacturaDavidGw(f.oficina, f.id_factura) : cargarAlbaranGw(f.oficina, f.id_factura)))
      if (!docs.length) return null
      return { blob: await docDavidPdf(docs), nombres: docs.map(nombrePdfDavid), numeros: docs.map((d) => Number(d.numeroCorto)) }
    } catch (e) {
      setError(`No se ha podido sacar la factura: ${(e as Error).message}`)
      return null
    } finally {
      setTrabajando(false)
    }
  }

  async function aImpresora(fs = seleccion()) {
    const r = await generar(fs)
    if (!r) return
    imprimirBlob(r.blob)
    const que = docTipo === 'factura' ? ['Factura', 'facturas'] : ['Albarán', 'albaranes']
    setAviso(r.numeros.length === 1 ? `${que[0]} ${r.numeros[0]}: elige la impresora y pulsa Imprimir.` : `${r.numeros.length} ${que[1]}: elige la impresora y pulsa Imprimir.`)
  }

  async function aPdf(fs = seleccion()) {
    const r = await generar(fs)
    if (!r) return
    const nombre = r.nombres.length === 1 ? r.nombres[0] : `${docTipo === 'factura' ? 'Facturas' : 'Albaranes'} ${r.numeros[0]}-${r.numeros[r.numeros.length - 1]}.pdf`
    descargar(r.blob, nombre)
    setAviso(`Descargado «${nombre}»: ya lo puedes adjuntar al correo.`)
  }

  async function actualizar() {
    const fs = seleccion()
    const num = numero.trim()
    if (!fs.length && !num) {
      setError('Marca el documento que quieres actualizar o escribe su número.')
      return
    }
    if (fs.length > 20) {
      setError('Actualiza como mucho 20 a la vez.')
      return
    }
    setActualizando(true)
    setError('')
    setAviso('Pidiendo los datos a GeminisWin…')
    try {
      const pedidos = fs.length
        ? fs.map((f) => ({ p_tipo: docTipo, p_oficina: f.oficina, p_id: f.id_factura, p_numero: f.numero }))
        : [{ p_tipo: docTipo, p_oficina: '', p_id: null, p_numero: Number(num) }]
      const ids: number[] = []
      for (const a of pedidos) {
        const { data, error: e } = await supabase.rpc('fn_gw_actualizar_pedir', a)
        if (e) throw new Error(e.message)
        ids.push(Number(data))
      }
      const inicio = Date.now()
      let fallos: string[] = []
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500))
        const { data, error: e } = await supabase.from('gw_actualizar_peticion').select('id, estado, detalle').in('id', ids)
        if (e) throw new Error(e.message)
        const rs = (data ?? []) as { id: number; estado: string; detalle: string | null }[]
        const seg = Math.round((Date.now() - inicio) / 1000)
        if (rs.some((r) => r.estado === 'pendiente' || r.estado === 'leyendo')) {
          const leyendo = rs.some((r) => r.estado === 'leyendo')
          setAviso(`${leyendo ? 'Leyendo en GeminisWin' : 'Esperando al PC de la oficina'}… ${seg} s`)
          // Si en 45 s nadie la ha cogido, el PC de la oficina no atiende estas peticiones (Rober, 2/1/2027: esperaba sin
          // fin). Los documentos nuevos llegan igual con la copia de cada 10 minutos.
          if (!leyendo && seg > 45)
            throw new Error('El PC de la oficina no atiende la actualización. Si el documento es nuevo, llega solo con la copia de cada 10 minutos: vuelve a buscarlo en un rato.')
          if (Date.now() - inicio > 6 * 60 * 1000) throw new Error('El PC de la oficina no contesta: inténtalo en un rato.')
          continue
        }
        fallos = rs.filter((r) => r.estado === 'error').map((r) => r.detalle || 'error')
        break
      }
      await buscar()
      const hora = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
      if (fallos.length) setError(`No se pudo actualizar: ${fallos.join(' · ')}`)
      if (fallos.length < ids.length)
        setAviso(`Actualizado desde GeminisWin a las ${hora}: ya puedes imprimir o sacar el PDF con los datos de ahora.`)
    } catch (e) {
      setError((e as Error).message)
      setAviso('')
    } finally {
      setActualizando(false)
    }
  }

  const todas = !!filas?.length && filas.every((f) => marcadas.has(clave(f)))
  const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && void buscar()

  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-end gap-2">
        <GwGroup title="Documento">
          <div className="flex gap-1">
            {(['factura', 'albaran'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`gw-btn h-[30px] flex-1 text-[15px] ${docTipo === t ? '!bg-[#cce4f7] font-bold' : ''}`}
                onClick={() => {
                  setDocTipo(t)
                  setFilas(null)
                  setMarcadas(new Set())
                  void buscar(t)
                }}
              >
                {t === 'factura' ? 'Facturas' : 'Albaranes'}
              </button>
            ))}
          </div>
        </GwGroup>
        <GwGroup title="Formato de GeminisWin">
          {docTipo === 'factura' ? (
            <GwSelect className="w-full" value={formato} onChange={(e) => setFormato(e.target.value as Formato)}>
              <option value="factglo2">Factura desglosada relación</option>
              <option value="resumida">Factura resumida</option>
              <option value="david">FACTURA_2021_DAVID</option>
            </GwSelect>
          ) : (
            <GwSelect className="w-full" value="david" disabled>
              <option value="david">ALBARAN_2021_DAVID</option>
            </GwSelect>
          )}
        </GwGroup>
      </div>
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] items-end gap-2">
        <GwGroup title={docTipo === 'factura' ? 'Nº de Factura' : 'Nº de Albarán'}>
          <GwInput className="w-full" inputMode="numeric" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} onKeyDown={enter} autoFocus placeholder={docTipo === 'factura' ? 'p. ej. 1106233' : 'p. ej. 2473845'} />
        </GwGroup>
        <GwGroup title="Cliente">
          <GwInput className="w-full" value={cliente} onChange={(e) => setCliente(e.target.value)} onKeyDown={enter} disabled={!!numero.trim()} placeholder="Código" />
        </GwGroup>
        <GwGroup title="Fecha de Factura">
          <div className="flex items-center gap-2">
            <GwDate value={desde} onChange={setDesde} disabled={!!numero.trim()} />
            <GwDate value={hasta} onChange={setHasta} disabled={!!numero.trim()} />
          </div>
        </GwGroup>
        <button type="button" className="gw-btn h-[38px] w-[130px] gap-1.5 text-[16px]" onClick={() => void buscar()} disabled={buscando}>
          <Search size={15} /> {buscando ? 'Buscando…' : 'Buscar'}
        </button>
      </div>

      <div className="h-[420px] overflow-auto border border-[var(--gw-border)] bg-white">
        <table className="gw-grid w-full text-[14px]">
          <thead>
            <tr>
              <th className="w-[34px]">
                <input type="checkbox" checked={todas} onChange={() => setMarcadas(todas ? new Set() : new Set((filas ?? []).map(clave)))} aria-label="Marcar todas" />
              </th>
              <th className="w-[100px]">{docTipo === 'factura' ? 'Nº Factura' : 'Nº Albarán'}</th>
              <th className="w-[95px]">Fecha</th>
              <th className="w-[80px]">Cliente</th>
              <th>Nombre</th>
              <th className="w-[110px] text-right">Total</th>
              <th className="w-[95px]">Estado</th>
            </tr>
          </thead>
          <tbody>
            {(filas ?? []).map((f) => {
              const k = clave(f)
              return (
                <tr
                  key={k}
                  className={`cursor-pointer ${marcadas.has(k) ? 'bg-[#cce4f7]' : ''}`}
                  title="Doble clic: imprimirlo"
                  onClick={() =>
                    setMarcadas((m) => {
                      const s = new Set(m)
                      if (s.has(k)) s.delete(k)
                      else s.add(k)
                      return s
                    })
                  }
                  onDoubleClick={() => void aImpresora([f])}
                >
                  <td className="text-center">
                    <input type="checkbox" checked={marcadas.has(k)} readOnly aria-label={`Marcar factura ${f.numero}`} />
                  </td>
                  <td>{docTipo === 'factura' ? f.numero : `${f.numero}-${f.oficina}`}</td>
                  <td>{fechaEs(f.fecha)}</td>
                  <td>{f.cliente_codigo}</td>
                  <td className="truncate">{f.nombre}</td>
                  <td className="text-right">{formatGw(Number(f.total ?? 0), 2)}</td>
                  <td>{f.estado}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-stretch gap-2">
        <div className="flex flex-1 items-center border border-[var(--gw-border-light)] px-2 text-[14px] leading-tight">
          {aviso || `Marcadas: ${marcadas.size}. Salen de la copia de GeminisWin: un documento recién hecho puede tardar en aparecer.`}
        </div>
        <button
          type="button"
          className="gw-btn h-[46px] w-[190px] gap-1.5 text-[16px] leading-tight"
          onClick={() => void actualizar()}
          disabled={actualizando || trabajando || (!marcadas.size && !numero.trim())}
          title="Vuelve a leer de GeminisWin los documentos marcados (o el número escrito), sin esperar a la copia de cada 10 minutos"
        >
          <RefreshCw size={16} className={actualizando ? 'animate-spin' : ''} /> {actualizando ? 'Actualizando…' : 'Actualizar de GeminisWin'}
        </button>
        <button type="button" className="gw-btn h-[46px] w-[170px] gap-1.5 text-[18px]" onClick={() => void aImpresora()} disabled={trabajando || actualizando || !marcadas.size}>
          <Printer size={17} /> {trabajando ? 'Preparando…' : 'Imprimir'}
        </button>
        <button type="button" className="gw-btn h-[46px] w-[170px] gap-1.5 text-[18px]" onClick={() => void aPdf()} disabled={trabajando || actualizando || !marcadas.size}>
          <FileDown size={17} className="text-[#c42b1c]" /> PDF
        </button>
        <button type="button" className="gw-btn h-[46px] w-[150px] gap-1.5 text-[18px]" onClick={() => navigate('/')}>
          <X size={17} strokeWidth={3} className="text-[#c42b1c]" /> Cerrar
        </button>
      </div>
      {error && <span className="text-[13px] text-[#c42b1c]">{error}</span>}
    </div>
  )
}
