import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileCode2, FolderOpen, Search, Send, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { GwDate, GwGroup, formatGw } from '../../components/gw'
import { generarFacturae } from './facturae'

// Facturación → Facturas electrónicas (Rober, 2/1/2027: «tengo que ir una por una»). Saca de golpe los ficheros
// Facturae de las facturas de clientes con códigos de FACe, iguales a los de GeminisWin (botón derecho → Generar
// Factura Electrónica), y los deja en la carpeta que lee B2Brouter (C:\IMPORTXML\IMPORTXML). La carpeta se elige la
// primera vez y el navegador la recuerda. Queda apuntado cuáles se han generado (factura_electronica_generada).
// Con la clave de la API de B2Brouter puesta en Supabase (función «b2brouter»), en vez de la carpeta se suben directas
// a B2Brouter; «Enviarlas ya» hace que B2Brouter las mande a FACe sin entrar en su web.

interface Fila {
  oficina: string
  id_factura: number
  numero: number
  fecha: string | null
  cliente_codigo: string | null
  nombre: string | null
  total: number | null
  generada_en?: string | null
  b2b_estado?: string | null
  b2b_error?: string | null
}

// Estados de B2Brouter, en castellano.
const ESTADO_B2B: Record<string, string> = {
  new: 'Subida, sin enviar',
  draft: 'Subida, sin enviar',
  sending: 'Enviándose',
  sent: 'Enviada',
  registered: 'Registrada en FACe',
  accepted: 'Aceptada',
  paid: 'Pagada',
  refused: 'Rechazada',
  rejected: 'Rechazada',
  annulled: 'Anulada',
  error: 'Error',
  invalid: 'No válida',
}

const hoy = () => new Date().toISOString().slice(0, 10)
const fechaEs = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const clave = (f: Fila) => `${f.oficina}/${f.id_factura}`

// La carpeta elegida se guarda en el navegador (IndexedDB) para no pedirla cada vez.
type Carpeta = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: string }) => Promise<string>
  requestPermission?: (o: { mode: string }) => Promise<string>
}
const BD = 'erp-facturae'
function bd(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const p = indexedDB.open(BD, 1)
    p.onupgradeneeded = () => p.result.createObjectStore('kv')
    p.onsuccess = () => ok(p.result)
    p.onerror = () => mal(p.error)
  })
}
async function carpetaGuardada(): Promise<Carpeta | null> {
  try {
    const db = await bd()
    return await new Promise((ok) => {
      const r = db.transaction('kv').objectStore('kv').get('carpeta')
      r.onsuccess = () => ok((r.result as Carpeta) ?? null)
      r.onerror = () => ok(null)
    })
  } catch {
    return null
  }
}
async function guardarCarpeta(c: Carpeta) {
  const db = await bd()
  db.transaction('kv', 'readwrite').objectStore('kv').put(c, 'carpeta')
}
const puedeCarpeta = typeof window !== 'undefined' && 'showDirectoryPicker' in window

async function pedirCarpeta(): Promise<Carpeta> {
  const c = (await (window as unknown as { showDirectoryPicker: (o: object) => Promise<Carpeta> }).showDirectoryPicker({ id: 'importxml', mode: 'readwrite' })) as Carpeta
  await guardarCarpeta(c)
  return c
}
async function carpetaLista(): Promise<Carpeta> {
  const c = await carpetaGuardada()
  if (c) {
    const p = (await c.queryPermission?.({ mode: 'readwrite' })) ?? 'granted'
    if (p === 'granted' || (await c.requestPermission?.({ mode: 'readwrite' })) === 'granted') return c
  }
  return pedirCarpeta()
}

function descargar(texto: string, nombre: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: 'application/xml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export function FacturasElectronicasPage() {
  const navigate = useNavigate()
  // De entrada, solo las de hoy (2/1/2027): las anteriores ya se presentaron desde GeminisWin y el ERP no lo sabe.
  const [desde, setDesde] = useState<string | null>(hoy())
  const [hasta, setHasta] = useState<string | null>(hoy())
  const [soloPendientes, setSoloPendientes] = useState(true)
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const [nombreCarpeta, setNombreCarpeta] = useState('')
  const [buscando, setBuscando] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')
  const [api, setApi] = useState<boolean | null>(null)
  const [enviarYa, setEnviarYa] = useState(false)

  useEffect(() => {
    void carpetaGuardada().then((c) => setNombreCarpeta(c?.name ?? ''))
    void supabase.functions
      .invoke('b2brouter', { body: { accion: 'estado' } })
      .then(({ data, error: e }) => {
        setApi(!e && data?.ok === true && data.configurada === true)
        if (e) setError(`B2Brouter: ${e.message}`)
        else if (data && !data.ok) setError(`B2Brouter no conecta: ${data.error}. Mientras, se guardan en la carpeta.`)
      })
      .catch(() => setApi(false))
  }, [])

  async function buscar(pend = soloPendientes) {
    setBuscando(true)
    setError('')
    setAviso('')
    try {
      // Clientes con códigos de FACe (en la ficha o en alguna sucursal).
      const [c1, c2] = await Promise.all([
        supabase.from('cliente').select('codigo').not('face_organo_gestor', 'is', null).neq('face_organo_gestor', ''),
        supabase.from('cliente_sucursal').select('cliente_codigo').not('face_organo_gestor', 'is', null).neq('face_organo_gestor', ''),
      ])
      if (c1.error) throw new Error(c1.error.message)
      const clientes = [...new Set([...(c1.data ?? []).map((c) => c.codigo as string), ...(c2.data ?? []).map((c) => c.cliente_codigo as string)])]
      if (!clientes.length) {
        setFilas([])
        setAviso('Ningún cliente tiene códigos de FACe en su ficha.')
        return
      }
      let q = supabase.from('gw_factura').select('oficina, id_factura, numero, fecha, cliente_codigo, nombre, total').in('cliente_codigo', clientes)
      if (desde) q = q.gte('fecha', desde)
      if (hasta) q = q.lte('fecha', hasta)
      const { data, error: e } = await q.order('fecha', { ascending: false }).order('numero', { ascending: false }).limit(500)
      if (e) throw new Error(e.message)
      const fs = (data ?? []) as Fila[]
      const ids = fs.map((f) => f.id_factura)
      const { data: gen } = ids.length ? await supabase.from('factura_electronica_generada').select('oficina, id_factura, generada_en, b2b_estado, b2b_error').in('id_factura', ids) : { data: [] }
      const g = new Map((gen ?? []).map((x) => [`${x.oficina}/${x.id_factura}`, x]))
      const todas = fs.map((f) => {
        const x = g.get(clave(f))
        return { ...f, generada_en: (x?.generada_en as string) ?? null, b2b_estado: (x?.b2b_estado as string) ?? null, b2b_error: (x?.b2b_error as string) ?? null }
      })
      const vis = pend ? todas.filter((f) => !f.generada_en) : todas
      setFilas(vis)
      // Nada marcado de entrada (2/1/2027: con todo marcado se subieron 73 de golpe): se marca lo que se quiere.
      setMarcadas(new Set())
      if (!vis.length) setAviso(pend ? 'No hay facturas electrónicas pendientes en esas fechas.' : 'No hay facturas de clientes de FACe en esas fechas.')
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

  async function generar() {
    const sel = (filas ?? []).filter((f) => marcadas.has(clave(f))).sort((a, b) => a.numero - b.numero)
    if (!sel.length) return
    setTrabajando(true)
    setError('')
    setAviso('')
    try {
      let carpeta: Carpeta | null = null
      if (!api && puedeCarpeta) {
        carpeta = await carpetaLista()
        setNombreCarpeta(carpeta.name)
      }
      const hechas: Fila[] = []
      const fallos: string[] = []
      for (const f of sel) {
        setAviso(`Generando ${hechas.length + 1} de ${sel.length}…`)
        try {
          const r = await generarFacturae({ oficina: f.oficina, id_factura: f.id_factura })
          if (api) {
            const { data, error: e } = await supabase.functions.invoke('b2brouter', {
              body: { accion: 'importar', oficina: f.oficina, id_factura: f.id_factura, numero: f.numero, xml: r.xml, enviar: enviarYa },
            })
            if (e || !data?.ok) throw new Error(`Factura ${f.numero}: ${data?.error ?? e?.message ?? 'B2Brouter no la ha aceptado.'}`)
            if (data.errores) fallos.push(`Factura ${f.numero}: B2Brouter avisa: ${data.errores}`)
          } else if (carpeta) {
            const fh = await carpeta.getFileHandle(r.nombreFichero, { create: true })
            const w = await fh.createWritable()
            await w.write(r.xml)
            await w.close()
          } else descargar(r.xml, r.nombreFichero)
          hechas.push(f)
        } catch (e) {
          fallos.push((e as Error).message)
        }
      }
      if (hechas.length) {
        const { error: e } = await supabase.rpc('fn_factura_electronica_apuntar', {
          p: hechas.map((f) => ({ oficina: f.oficina, id_factura: f.id_factura, numero: f.numero, total: f.total })),
        })
        if (e) fallos.push(`No se pudo apuntar como generadas: ${e.message}`)
      }
      if (fallos.length) setError(fallos.join(' · '))
      setAviso(
        hechas.length
          ? api
            ? `${hechas.length} factura${hechas.length === 1 ? '' : 's'} subida${hechas.length === 1 ? '' : 's'} a B2Brouter${enviarYa ? ' y enviándose a FACe' : '. Envíalas desde su web'}.`
            : `${hechas.length} factura${hechas.length === 1 ? '' : 's'} electrónica${hechas.length === 1 ? '' : 's'} ${carpeta ? `guardada${hechas.length === 1 ? '' : 's'} en «${carpeta.name}»` : 'descargada(s)'}. Ya puedes enviarlas desde B2Brouter.`
          : 'No se ha generado ninguna.',
      )
      await buscar()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
      setAviso('')
    } finally {
      setTrabajando(false)
    }
  }

  async function quitar() {
    const sel = (filas ?? []).filter((f) => marcadas.has(clave(f)) && f.b2b_estado && ['new', 'draft'].includes(f.b2b_estado))
    if (!sel.length) {
      setError('Marca facturas que estén «Subida, sin enviar» en B2Brouter.')
      return
    }
    if (!window.confirm(`¿Quitar de B2Brouter ${sel.length} factura${sel.length === 1 ? '' : 's'} en borrador? Vuelven a quedar pendientes en el ERP.`)) return
    setTrabajando(true)
    setError('')
    const fallos: string[] = []
    let hechas = 0
    for (const f of sel) {
      setAviso(`Quitando ${hechas + 1} de ${sel.length}…`)
      const { data, error: e } = await supabase.functions.invoke('b2brouter', { body: { accion: 'borrar', oficina: f.oficina, id_factura: f.id_factura } })
      if (e || !data?.ok) fallos.push(`Factura ${f.numero}: ${data?.error ?? e?.message}`)
      else hechas++
    }
    if (fallos.length) setError(fallos.join(' · '))
    setTrabajando(false)
    await buscar()
    setAviso(`${hechas} factura${hechas === 1 ? '' : 's'} quitada${hechas === 1 ? '' : 's'} de B2Brouter.`)
  }

  const todas = !!filas?.length && filas.every((f) => marcadas.has(clave(f)))
  const sumaMarcadas = (filas ?? []).filter((f) => marcadas.has(clave(f))).reduce((t, f) => t + Number(f.total ?? 0), 0)

  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] items-end gap-2">
        <GwGroup title="Fecha de Factura">
          <div className="flex items-center gap-2">
            <GwDate value={desde} onChange={setDesde} />
            <GwDate value={hasta} onChange={setHasta} />
          </div>
        </GwGroup>
        <GwGroup title="Mostrar">
          <label className="flex h-[30px] items-center gap-2 text-[15px]">
            <input
              type="checkbox"
              checked={soloPendientes}
              onChange={(e) => {
                setSoloPendientes(e.target.checked)
                void buscar(e.target.checked)
              }}
            />
            Solo las pendientes de generar
          </label>
        </GwGroup>
        <GwGroup title={api ? 'B2Brouter' : 'Carpeta de B2Brouter'}>
          {api ? (
            <label className="flex h-[30px] items-center gap-2 text-[15px]" title="Sin marcar, quedan subidas en B2Brouter para revisarlas y enviarlas desde su web">
              <input type="checkbox" checked={enviarYa} onChange={(e) => setEnviarYa(e.target.checked)} />
              Conectado. Enviarlas ya a FACe
            </label>
          ) : (
          <div className="flex items-center gap-2">
            <span className="flex-1 truncate text-[14px]">{puedeCarpeta ? nombreCarpeta || 'Sin elegir (se pide al generar)' : 'Este navegador no guarda en carpeta: se descargan'}</span>
            {puedeCarpeta && (
              <button
                type="button"
                className="gw-btn h-[30px] gap-1 px-2 text-[14px]"
                onClick={() =>
                  void pedirCarpeta()
                    .then((c) => setNombreCarpeta(c.name))
                    .catch(() => undefined)
                }
                title="Elige C:\IMPORTXML\IMPORTXML, la carpeta que lee B2Brouter"
              >
                <FolderOpen size={15} /> Cambiar
              </button>
            )}
          </div>
          )}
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
              <th className="w-[100px]">Nº Factura</th>
              <th className="w-[95px]">Fecha</th>
              <th className="w-[80px]">Cliente</th>
              <th>Nombre</th>
              <th className="w-[110px] text-right">Total</th>
              <th className="w-[150px]">Generada</th>
              <th className="w-[170px]">B2Brouter</th>
            </tr>
          </thead>
          <tbody>
            {(filas ?? []).map((f) => {
              const k = clave(f)
              return (
                <tr
                  key={k}
                  className={`cursor-pointer ${marcadas.has(k) ? 'bg-[#cce4f7]' : ''}`}
                  onClick={() =>
                    setMarcadas((m) => {
                      const s = new Set(m)
                      if (s.has(k)) s.delete(k)
                      else s.add(k)
                      return s
                    })
                  }
                >
                  <td className="text-center">
                    <input type="checkbox" checked={marcadas.has(k)} readOnly aria-label={`Marcar factura ${f.numero}`} />
                  </td>
                  <td>{f.numero}</td>
                  <td>{fechaEs(f.fecha)}</td>
                  <td>{f.cliente_codigo}</td>
                  <td className="truncate">{f.nombre}</td>
                  <td className="text-right">{formatGw(Number(f.total ?? 0), 2)}</td>
                  <td>{f.generada_en ? `Sí, ${fechaEs(f.generada_en)}` : ''}</td>
                  <td className={`truncate ${f.b2b_error ? 'text-[#c42b1c]' : ''}`} title={f.b2b_error ?? ''}>
                    {f.b2b_estado ? (ESTADO_B2B[f.b2b_estado] ?? f.b2b_estado) : ''}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-stretch gap-2">
        <div className="flex flex-1 items-center border border-[var(--gw-border-light)] px-2 text-[14px] leading-tight">
          {aviso || `Marcadas: ${marcadas.size} · ${formatGw(sumaMarcadas, 2)} €. Solo salen clientes con códigos de FACe en su ficha.`}
        </div>
        <button type="button" className="gw-btn h-[46px] w-[260px] gap-1.5 text-[17px]" onClick={() => void generar()} disabled={trabajando || buscando || !marcadas.size}>
          {api ? <Send size={17} /> : <FileCode2 size={17} />} {trabajando ? 'Generando…' : api ? (enviarYa ? 'Subir y enviar a FACe' : 'Subir a B2Brouter') : 'Generar facturas electrónicas'}
        </button>
        {api && (filas ?? []).some((f) => marcadas.has(clave(f)) && f.b2b_estado && ['new', 'draft'].includes(f.b2b_estado)) && (
          <button type="button" className="gw-btn h-[46px] w-[190px] gap-1.5 text-[16px]" onClick={() => void quitar()} disabled={trabajando}>
            <X size={16} /> Quitar de B2Brouter
          </button>
        )}
        <button type="button" className="gw-btn h-[46px] w-[150px] gap-1.5 text-[18px]" onClick={() => navigate('/')}>
          <X size={17} strokeWidth={3} className="text-[#c42b1c]" /> Cerrar
        </button>
      </div>
      {error && <span className="text-[13px] text-[#c42b1c]">{error}</span>}
    </div>
  )
}
