import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, FileCheck2, FileUp, Mail, RefreshCw } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwWindow } from '../../../components/gw'
import { cargarLogoPdf } from '../../compras/pedidos/pedidoProveedorPdf'
import { EMPRESA, eurEs, fechaEs, pdfCertificado, pdfDeclaracion, type CategoriaConcurso, type LineaCert } from './certificadoPdf'

/**
 * Ventas → Licitaciones → Certificados de buena ejecución (Rober, 24/12/2026). Para no tener que pedirlos con prisa cuando
 * llega un requerimiento: cada año (enero) el ERP propone un certificado por cliente con lo que se le vendió el año
 * anterior por grupo de CPV, se le manda por correo para que lo firme, se sube firmado y queda guardado. «Preparar
 * concurso» junta los firmados de los últimos 3 años y hace la declaración responsable de principales suministros.
 */

interface Cert {
  id: number
  anio: number
  cliente_nif: string
  cliente_nombre: string
  publico: boolean
  lineas: LineaCert[]
  importe: number
  estado: 'propuesto' | 'enviado' | 'firmado' | 'rechazado' | 'descartado'
  email: string | null
  enviado_en: string | null
  envios: number
  firmado_en: string | null
  archivo_ruta: string | null
  nota: string | null
}
interface Categoria {
  codigo: string
  nombre: string
  cpv: string
  objeto: string
  orden: number
}

const ESTADOS: Record<Cert['estado'], { t: string; c: string }> = {
  propuesto: { t: 'Propuesto', c: '#555' },
  enviado: { t: 'Enviado', c: '#1a4fd0' },
  firmado: { t: 'Firmado', c: '#127a12' },
  rechazado: { t: 'No lo firma', c: '#c42b1c' },
  descartado: { t: 'Descartado', c: '#999' },
}
const DIAS_INSISTIR = 15
const anioAnterior = new Date().getFullYear() - 1
const diasDesde = (f: string | null) => (f ? Math.floor((Date.now() - new Date(f).getTime()) / 86400000) : null)
const nombreArchivo = (c: Cert) => `Certificado buena ejecucion ${c.anio} - ${c.cliente_nombre}`.normalize('NFD').replace(/[^A-Za-z0-9 .-]+/g, '').slice(0, 90) + '.pdf'

function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function CertificadosPage() {
  const [modo, setModo] = useState<'lista' | 'concurso'>('lista')
  const [anio, setAnio] = useState(anioAnterior)
  const [lista, setLista] = useState<Cert[] | null>(null)
  const [cats, setCats] = useState<Categoria[]>([])
  const [estado, setEstado] = useState<string>('')
  const [filtro, setFiltro] = useState('')
  const [minimo, setMinimo] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState<Cert | null>(null)
  const [subiendo, setSubiendo] = useState<Cert | null>(null)
  const fichero = useRef<HTMLInputElement>(null)

  const cargar = useCallback(async () => {
    setError(null)
    const [r, k, p] = await Promise.all([
      supabase.from('certificado_buena_ejecucion').select('*').eq('anio', anio).order('importe', { ascending: false }),
      supabase.from('certificado_categoria').select('*').order('orden'),
      supabase.from('parametro').select('valor').eq('clave', 'certificados.minimo').maybeSingle(),
    ])
    if (r.error) return setError(r.error.message)
    setLista((r.data ?? []) as Cert[])
    setCats((k.data ?? []) as Categoria[])
    setMinimo((m) => m || String(p.data?.valor ?? 3000))
  }, [anio])
  useEffect(() => {
    void cargar()
  }, [cargar])

  const filas = useMemo(() => {
    const q = filtro.trim().toLowerCase()
    return (lista ?? []).filter(
      (c) =>
        (!estado || c.estado === estado || (estado === 'insistir' && c.estado === 'enviado' && (diasDesde(c.enviado_en) ?? 0) >= DIAS_INSISTIR)) &&
        (!q || `${c.cliente_nombre} ${c.cliente_nif} ${c.email ?? ''}`.toLowerCase().includes(q)),
    )
  }, [lista, estado, filtro])
  const cuenta = (e: Cert['estado']) => (lista ?? []).filter((c) => c.estado === e).length
  const insistir = (lista ?? []).filter((c) => c.estado === 'enviado' && (diasDesde(c.enviado_en) ?? 0) >= DIAS_INSISTIR).length

  async function proponer() {
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_certificado_proponer', { p_anio: anio, p_minimo: Number(minimo) || null })
    if (e) return setError(e.message)
    const x = data as { nuevos: number; actualizados: number; minimo: number }
    setAviso(`${anio}: ${x.nuevos} certificados nuevos y ${x.actualizados} puestos al día (clientes con más de ${eurEs(x.minimo)} en algún grupo de CPV).`)
    void cargar()
  }

  async function cambiar(c: Cert, campos: { p_estado?: string; p_email?: string; p_nota?: string; p_publico?: boolean }) {
    const { error: e } = await supabase.rpc('fn_certificado_cambiar', { p_id: c.id, ...campos })
    if (e) return setError(e.message)
    void cargar()
  }

  async function verFirmado(c: Cert) {
    if (!c.archivo_ruta) return
    const { data, error: e } = await supabase.storage.from('certificados').createSignedUrl(c.archivo_ruta, 300)
    if (e || !data) return setError(e?.message ?? 'No se puede abrir el certificado firmado.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function subirFirmado(c: Cert, f: File) {
    setError(null)
    const ext = (f.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '')
    const ruta = `${c.anio}/${c.id}/firmado-${Date.now()}.${ext}`
    const sube = await supabase.storage.from('certificados').upload(ruta, f, { contentType: f.type || 'application/pdf' })
    if (sube.error) return setError(`No se ha podido subir: ${sube.error.message}`)
    const { error: e } = await supabase.rpc('fn_certificado_firmado', { p_id: c.id, p_ruta: sube.data.path })
    if (e) return setError(e.message)
    setAviso(`Certificado de ${c.cliente_nombre} guardado como firmado.`)
    void cargar()
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex border border-[var(--gw-border)]">
          {(
            [
              ['lista', 'Certificados'],
              ['concurso', 'Preparar concurso'],
            ] as const
          ).map(([v, t]) => (
            <button key={v} type="button" className={`px-3 py-0.5 ${modo === v ? 'bg-[#cfe3f7] font-bold' : 'bg-white'}`} onClick={() => setModo(v)}>
              {t}
            </button>
          ))}
        </div>
        {modo === 'lista' && (
          <>
            <select className="gw-input w-auto" value={anio} onChange={(e) => setAnio(Number(e.target.value))} aria-label="Año">
              {[0, 1, 2, 3].map((i) => (
                <option key={i} value={anioAnterior - i}>
                  Ventas de {anioAnterior - i}
                </option>
              ))}
            </select>
            <select className="gw-input w-auto" value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Estado">
              <option value="">Todos ({lista?.length ?? 0})</option>
              {(Object.keys(ESTADOS) as Cert['estado'][]).map((e) => (
                <option key={e} value={e}>
                  {ESTADOS[e].t} ({cuenta(e)})
                </option>
              ))}
              <option value="insistir">Hay que insistir ({insistir})</option>
            </select>
            <input className="gw-input w-56" placeholder="Buscar cliente, NIF o correo" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
            <span className="ml-auto flex items-center gap-1">
              Mínimo por grupo
              <input className="gw-input w-20 text-right" value={minimo} onChange={(e) => setMinimo(e.target.value.replace(/[^0-9]/g, ''))} aria-label="Mínimo" /> €
              <button type="button" className="gw-btn" onClick={() => void proponer()} title="Propone un certificado a cada cliente que pasa del mínimo en algún grupo de CPV (los ya enviados o firmados no se tocan)">
                Proponer {anio}
              </button>
            </span>
          </>
        )}
        <button type="button" className="gw-btn" onClick={() => void cargar()} title="Recargar">
          <RefreshCw size={14} />
        </button>
      </div>
      {aviso && <div className="border border-[var(--gw-border)] bg-white px-2 py-0.5 text-[#1a4fd0]">{aviso}</div>}
      {error && <div className="border border-[#c42b1c] bg-[#fdecea] px-2 py-0.5 text-[#c42b1c]">{error}</div>}
      {insistir > 0 && modo === 'lista' && (
        <div className="border border-[#e0a800] bg-[#fff6c2] px-2 py-0.5">
          {insistir} certificado{insistir === 1 ? '' : 's'} enviado{insistir === 1 ? '' : 's'} hace más de {DIAS_INSISTIR} días sin volver firmado: conviene insistir (botón «Recordar»).
        </div>
      )}

      {modo === 'lista' && (
        <div className="max-h-[calc(100vh-210px)] overflow-auto border border-[var(--gw-border)] bg-white">
          {!lista ? (
            <div className="p-2">Cargando…</div>
          ) : !lista.length ? (
            <div className="p-2">No hay certificados de {anio}. Pulsa «Proponer {anio}».</div>
          ) : (
            <table className="gw-grid">
              <thead className="sticky top-0">
                <tr>
                  <th>Cliente</th>
                  <th>NIF</th>
                  <th title="Administración Pública: firma su órgano competente">Púb.</th>
                  <th>Grupos de CPV</th>
                  <th className="text-right">Importe</th>
                  <th>Estado</th>
                  <th>Correo</th>
                  <th>Nota</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filas.map((c) => {
                  const dias = diasDesde(c.enviado_en)
                  const tarde = c.estado === 'enviado' && (dias ?? 0) >= DIAS_INSISTIR
                  return (
                    <tr key={c.id} className={c.estado === 'descartado' ? 'opacity-50' : ''}>
                      <td className="max-w-[260px] truncate" title={c.cliente_nombre}>
                        {c.cliente_nombre}
                      </td>
                      <td className="font-mono">{c.cliente_nif}</td>
                      <td className="text-center">
                        <input type="checkbox" checked={c.publico} onChange={(e) => void cambiar(c, { p_publico: e.target.checked })} aria-label="Administración Pública" />
                      </td>
                      <td>
                        {c.lineas.map((l) => (
                          <span key={l.categoria} className="mr-1 inline-block border border-[var(--gw-border-light)] px-1 text-[11px]" title={`${l.cpv} · ${l.objeto} · ${eurEs(Number(l.importe))}`}>
                            {cats.find((k) => k.codigo === l.categoria)?.nombre ?? l.categoria} {eurEs(Number(l.importe))}
                          </span>
                        ))}
                      </td>
                      <td className="text-right">{eurEs(Number(c.importe))}</td>
                      <td style={{ color: ESTADOS[c.estado].c }} className={tarde ? 'font-bold' : ''}>
                        {ESTADOS[c.estado].t}
                        {c.estado === 'enviado' && c.enviado_en && ` ${fechaEs(c.enviado_en)}${c.envios > 1 ? ` (${c.envios}ª vez)` : ''}${tarde ? ` · ${dias} días` : ''}`}
                        {c.estado === 'firmado' && c.firmado_en && ` ${fechaEs(c.firmado_en)}`}
                      </td>
                      <td>
                        <input
                          className="gw-input w-44"
                          defaultValue={c.email ?? ''}
                          placeholder="sin correo"
                          onBlur={(e) => e.target.value.trim() !== (c.email ?? '') && void cambiar(c, { p_email: e.target.value })}
                          aria-label="Correo"
                        />
                      </td>
                      <td>
                        <input className="gw-input w-36" defaultValue={c.nota ?? ''} onBlur={(e) => e.target.value.trim() !== (c.nota ?? '') && void cambiar(c, { p_nota: e.target.value })} aria-label="Nota" />
                      </td>
                      <td className="whitespace-nowrap">
                        <button type="button" className="gw-btn" title="Descargar el certificado para firmar (PDF)" onClick={() => descargar(pdfCertificado({ anio: c.anio, cliente: c.cliente_nombre, nif: c.cliente_nif, publico: c.publico, lineas: c.lineas }), nombreArchivo(c))}>
                          <Download size={13} />
                        </button>
                        {c.estado !== 'firmado' && c.estado !== 'descartado' && (
                          <button type="button" className="gw-btn" title={c.estado === 'enviado' ? 'Volver a mandarlo (recordatorio)' : 'Mandárselo por correo para que lo firme'} onClick={() => setEnviando(c)}>
                            <Mail size={13} /> {c.estado === 'enviado' ? 'Recordar' : 'Enviar'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="gw-btn"
                          title="Subir el certificado firmado que ha devuelto el cliente (PDF o foto)"
                          onClick={() => {
                            setSubiendo(c)
                            fichero.current?.click()
                          }}
                        >
                          <FileUp size={13} />
                        </button>
                        {c.archivo_ruta && (
                          <button type="button" className="gw-btn" title="Ver el certificado firmado" onClick={() => void verFirmado(c)}>
                            <FileCheck2 size={13} />
                          </button>
                        )}
                        <select
                          className="gw-input w-auto"
                          value=""
                          onChange={(e) => e.target.value && void cambiar(c, { p_estado: e.target.value })}
                          aria-label="Cambiar estado"
                          title="Cambiar el estado a mano"
                        >
                          <option value="">…</option>
                          <option value="rechazado">No lo firma</option>
                          <option value="descartado">Descartar</option>
                          <option value="propuesto">Volver a propuesto</option>
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
      <input
        ref={fichero}
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f && subiendo) void subirFirmado(subiendo, f)
        }}
      />
      {modo === 'concurso' && <PrepararConcurso cats={cats} />}
      {enviando && (
        <EnviarCertificado
          cert={enviando}
          onCerrar={() => setEnviando(null)}
          onAviso={(t) => {
            setAviso(t)
            void cargar()
          }}
        />
      )}
    </div>
  )
}

function textoCorreo(c: Cert) {
  const recordatorio = c.estado === 'enviado'
  return {
    asunto: `${recordatorio ? 'Recordatorio: ' : ''}Certificado de buena ejecución ${c.anio} - Ofipapel`,
    texto: [
      'Estimados señores/as:',
      '',
      recordatorio
        ? `Les recordamos nuestra solicitud del certificado de buena ejecución de los suministros de ${c.anio}, que les adjuntamos de nuevo.`
        : `Les agradecemos la confianza depositada en ${EMPRESA} durante ${c.anio}. Para poder acreditar nuestra experiencia en los concursos públicos a los que nos presentamos, les solicitamos que nos firmen el certificado de buena ejecución que adjuntamos, con los suministros que les hemos realizado ese año.`,
      '',
      c.publico
        ? 'Al tratarse de una Administración Pública, debe expedirlo o visarlo el órgano competente. Si lo prefieren, pueden emitirlo en su propio modelo con los mismos datos (código CPV, importe y fechas).'
        : 'Basta con imprimirlo en papel con su membrete (o firmarlo electrónicamente), firmarlo, sellarlo y devolvérnoslo escaneado respondiendo a este correo.',
      '',
      'Muchas gracias de antemano. Un saludo,',
    ].join('\n'),
  }
}

function EnviarCertificado({ cert, onCerrar, onAviso }: { cert: Cert; onCerrar: () => void; onAviso: (t: string) => void }) {
  const t = textoCorreo(cert)
  const [para, setPara] = useState(cert.email ?? '')
  const [asunto, setAsunto] = useState(t.asunto)
  const [texto, setTexto] = useState(t.texto)
  const [estado, setEstado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function enviar() {
    setError(null)
    try {
      setEstado('Preparando el PDF…')
      const nombre = nombreArchivo(cert)
      const blob = pdfCertificado({ anio: cert.anio, cliente: cert.cliente_nombre, nif: cert.cliente_nif, publico: cert.publico, lineas: cert.lineas })
      const sube = await supabase.storage.from('certificados').upload(`${cert.anio}/${cert.id}/${Date.now()}-certificado.pdf`, blob, { contentType: 'application/pdf' })
      if (sube.error) throw new Error(`No se ha podido subir el PDF: ${sube.error.message}`)
      setEstado('Enviando…')
      const { data, error: e } = await supabase.rpc('fn_certificado_enviar', { p_id: cert.id, p_para: para, p_asunto: asunto, p_texto: texto, p_ruta: sube.data.path, p_nombre: nombre })
      if (e) throw new Error(e.message)
      const id = (data as { correo_id: number }).correo_id
      await supabase.functions.invoke('correo-enviar').catch(() => null)
      for (let i = 0; i < 8; i++) {
        const { data: st } = await supabase.rpc('fn_certificado_correo_estado', { p_id: id })
        const s = st as { enviado_en: string | null; error: string | null } | null
        if (s?.enviado_en) {
          onAviso(`Certificado enviado a ${para}.`)
          return onCerrar()
        }
        if (s?.error) throw new Error(`No ha salido: ${s.error}`)
        await new Promise((r) => setTimeout(r, 1500))
      }
      onAviso(`Certificado de ${cert.cliente_nombre}: el correo está en la cola y saldrá en unos minutos.`)
      onCerrar()
    } catch (e) {
      setError((e as Error).message)
      setEstado(null)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-start justify-center bg-black/30 py-10" onClick={onCerrar}>
      <div onClick={(e) => e.stopPropagation()} className="w-[640px] max-w-[96vw]">
        <GwWindow title={`Enviar certificado · ${cert.cliente_nombre}`} onClose={onCerrar}>
          <div className="flex flex-col gap-1.5 bg-[#f6f8f6] p-2 text-[13px]">
            <label className="flex items-center gap-2">
              Para
              <input className="gw-input flex-1" value={para} onChange={(e) => setPara(e.target.value)} placeholder="correo@cliente.com (varios separados por ;)" />
            </label>
            <label className="flex items-center gap-2">
              Asunto
              <input className="gw-input flex-1" value={asunto} onChange={(e) => setAsunto(e.target.value)} />
            </label>
            <textarea className="gw-input h-56 w-full" value={texto} onChange={(e) => setTexto(e.target.value)} />
            <div className="text-[12px] text-[#555]">Va adjunto el certificado en PDF y sale desde tu correo de Ofipapel, con tu firma.</div>
            {error && <div className="text-[#c42b1c]">{error}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" className="gw-btn" onClick={onCerrar}>
                Cancelar
              </button>
              <button type="button" className="gw-btn font-bold" disabled={!!estado || !para.trim()} onClick={() => void enviar()}>
                {estado ?? 'Enviar'}
              </button>
            </div>
          </div>
        </GwWindow>
      </div>
    </div>,
    document.body,
  )
}

/** Con los certificados FIRMADOS de los últimos 3 años: por categoría, el año de mayor importe y si llega al mínimo. */
function PrepararConcurso({ cats }: { cats: Categoria[] }) {
  const [hasta, setHasta] = useState(anioAnterior)
  const [elegidas, setElegidas] = useState<Record<string, string>>({}) // categoría → mínimo exigido
  const [expediente, setExpediente] = useState('')
  const [organo, setOrgano] = useState('')
  const [certs, setCerts] = useState<Cert[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void supabase
      .from('certificado_buena_ejecucion')
      .select('*')
      .gte('anio', hasta - 2)
      .lte('anio', hasta)
      .in('estado', ['firmado', 'enviado', 'propuesto'])
      .then(({ data, error: e }) => {
        if (e) setError(e.message)
        setCerts((data ?? []) as Cert[])
      })
  }, [hasta])

  const resultado = useMemo(() => {
    return Object.entries(elegidas).map(([cod, min]) => {
      const k = cats.find((x) => x.codigo === cod)!
      const minimo = Number(min) || 0
      const porAnio = [hasta - 2, hasta - 1, hasta].map((a) => {
        const filas = (certs ?? [])
          .filter((c) => c.anio === a)
          .flatMap((c) => c.lineas.filter((l) => l.categoria === cod).map((l) => ({ c, l })))
          .sort((x, y) => Number(y.l.importe) - Number(x.l.importe))
        const firmado = filas.filter((f) => f.c.estado === 'firmado').reduce((s, f) => s + Number(f.l.importe), 0)
        const pendiente = filas.filter((f) => f.c.estado !== 'firmado').reduce((s, f) => s + Number(f.l.importe), 0)
        return { a, filas, firmado, pendiente }
      })
      const mejor = porAnio.reduce((m, x) => (x.firmado > m.firmado ? x : m), porAnio[0])
      return { k, minimo, porAnio, mejor, cumple: mejor.firmado >= minimo && mejor.firmado > 0 }
    })
  }, [elegidas, cats, certs, hasta])

  async function declaracion() {
    const categorias: CategoriaConcurso[] = resultado.map((r) => ({
      nombre: r.k.nombre,
      cpv: r.k.cpv,
      objeto: r.k.objeto,
      minimo: r.minimo,
      anio: r.mejor.a,
      filas: r.mejor.filas
        .filter((f) => f.c.estado === 'firmado')
        .map((f) => ({ cliente: f.c.cliente_nombre, nif: f.c.cliente_nif, publico: f.c.publico, importe: Number(f.l.importe), desde: f.l.desde, hasta: f.l.hasta })),
    }))
    const blob = pdfDeclaracion({ expediente, organo, anios: `${hasta - 2}, ${hasta - 1} y ${hasta}`, categorias, logo: await cargarLogoPdf() })
    descargar(blob, `Declaracion principales suministros${expediente ? ` ${expediente.replace(/[^A-Za-z0-9-]+/g, '_')}` : ''}.pdf`)
  }

  async function descargarFirmados() {
    for (const r of resultado) {
      for (const f of r.mejor.filas.filter((x) => x.c.estado === 'firmado' && x.c.archivo_ruta)) {
        const { data } = await supabase.storage.from('certificados').createSignedUrl(f.c.archivo_ruta!, 300, { download: true })
        if (data) window.open(data.signedUrl, '_blank', 'noopener')
      }
    }
  }

  return (
    <div className="flex flex-col gap-2 border border-[var(--gw-border)] bg-white p-2">
      <div className="flex flex-wrap items-center gap-2">
        <label>
          Expediente <input className="gw-input w-40" value={expediente} onChange={(e) => setExpediente(e.target.value)} />
        </label>
        <label>
          Organismo <input className="gw-input w-72" value={organo} onChange={(e) => setOrgano(e.target.value)} />
        </label>
        <label>
          Últimos 3 años hasta
          <select className="gw-input ml-1 w-auto" value={hasta} onChange={(e) => setHasta(Number(e.target.value))}>
            {[0, 1].map((i) => (
              <option key={i} value={anioAnterior + 1 - i}>
                {anioAnterior + 1 - i}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        {cats.map((k) => (
          <label key={k.codigo} className="flex items-center gap-1 border border-[var(--gw-border-light)] px-1.5 py-0.5">
            <input
              type="checkbox"
              checked={k.codigo in elegidas}
              onChange={(e) =>
                setElegidas((m) => {
                  const n = { ...m }
                  if (e.target.checked) n[k.codigo] = ''
                  else delete n[k.codigo]
                  return n
                })
              }
            />
            {k.nombre} <span className="text-[11px] text-[#666]">({k.cpv})</span>
            {k.codigo in elegidas && (
              <>
                · mínimo
                <input className="gw-input w-20 text-right" value={elegidas[k.codigo]} onChange={(e) => setElegidas((m) => ({ ...m, [k.codigo]: e.target.value.replace(/[^0-9]/g, '') }))} /> €
              </>
            )}
          </label>
        ))}
      </div>
      {error && <div className="text-[#c42b1c]">{error}</div>}
      {!resultado.length ? (
        <div className="text-[#555]">Marca las categorías a las que te presentas y el importe mínimo que pide el pliego para cada una.</div>
      ) : (
        <>
          <table className="gw-grid">
            <thead>
              <tr>
                <th>Categoría</th>
                <th className="text-right">Mínimo</th>
                {[hasta - 2, hasta - 1, hasta].map((a) => (
                  <th key={a} className="text-right">
                    Firmado {a}
                  </th>
                ))}
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {resultado.map((r) => (
                <tr key={r.k.codigo}>
                  <td>
                    {r.k.nombre} <span className="text-[11px] text-[#666]">{r.k.cpv}</span>
                  </td>
                  <td className="text-right">{r.minimo ? eurEs(r.minimo) : '—'}</td>
                  {r.porAnio.map((x) => (
                    <td key={x.a} className={`text-right ${x.a === r.mejor.a ? 'font-bold' : ''}`} title={`${x.filas.filter((f) => f.c.estado === 'firmado').length} certificados firmados`}>
                      {eurEs(x.firmado)}
                      {x.pendiente > 0 && <div className="text-[11px] font-normal text-[#999]">+{eurEs(x.pendiente)} sin firmar</div>}
                    </td>
                  ))}
                  <td className={r.cumple ? 'font-bold text-[#127a12]' : 'font-bold text-[#c42b1c]'}>
                    {r.cumple ? `CUMPLE con ${r.mejor.a}` : r.mejor.firmado > 0 ? `Faltan ${eurEs(r.minimo - r.mejor.firmado)}` : 'Sin certificados firmados'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex gap-2">
            <button type="button" className="gw-btn font-bold" disabled={!resultado.some((r) => r.mejor.firmado > 0)} onClick={() => void declaracion()}>
              <Download size={13} /> Declaración responsable (PDF)
            </button>
            <button type="button" className="gw-btn" disabled={!resultado.some((r) => r.mejor.firmado > 0)} onClick={() => void descargarFirmados()}>
              Descargar los certificados firmados
            </button>
            <span className="self-center text-[12px] text-[#555]">La declaración lleva, por categoría, los certificados firmados del año de mayor importe.</span>
          </div>
        </>
      )}
    </div>
  )
}
