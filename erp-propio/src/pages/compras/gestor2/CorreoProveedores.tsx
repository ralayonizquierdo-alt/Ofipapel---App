// Gestor 2.0 → «Correo de proveedores» (Rober, 22/11/2026): lo que E-MILIO (el agente «correo-proveedores») ha cogido del buzón de
// compras (PDF de proveedores): propuestas, facturas y albaranes, con su proveedor y su pedido (del ERP o de GeminisWin).
// Aquí se revisa: ver el PDF, abrir el pedido y marcarlo como revisado o descartarlo. El agente solo prepara: no
// contesta a nadie ni cambia pedidos ni facturas. Ver la migración 20261122_correo_proveedores.sql.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, FilePlus2, FileText, RefreshCw, RotateCcw, Send, Tag, X } from 'lucide-react'
import type { DocumentoCorreo } from './ImportarPedido'
import { supabase } from '../../../lib/supabase'
import { avisarDocumentos } from './documentosAtendidos'
import { useRevisarGemma } from './RevisarParaGemma'
import { type Comprobacion, type Decision } from './Comprobacion'

type Tipo = 'propuesta' | 'factura' | 'albaran' | 'tarifa' | 'plantilla' | 'desglose' | 'otro' | 'sin_clasificar'
type Filtro = 'nuevos' | 'diferencias' | 'propuesta' | 'factura' | 'albaran' | 'tarifa' | 'otros' | 'revisados' | 'descartados'

interface Doc {
  id: number
  recibido_en: string | null
  remitente: string | null
  remitente_nombre: string | null
  asunto: string | null
  adjunto_nombre: string
  archivo: string | null
  proveedor_codigo: string | null
  proveedor_por: string | null
  tipo: Tipo
  documento_numero: string | null
  documento_fecha: string | null
  total: number | null
  pedido_origen: 'ERP' | 'GW' | null
  pedido_tienda: string | null
  pedido_numero: number | null
  pedido_por: string | null
  lectura: { resumen?: string; proveedor_nombre?: string | null; avisos?: { referencia: string | null; descripcion: string | null; motivo: string }[] } | null
  estado: 'nuevo' | 'revisado' | 'descartado' | 'error'
  error: string | null
  comprobacion: Comprobacion | null
  diferencias: number | null
  decisiones: Record<string, Decision> | null
  ajustes_aplicados_en: string | null
  propuesta_aplicada_en: string | null
  propuesta_aplicada_por: string | null
  reclamada_en: string | null
  revisado_por: string | null
  nombre_ordenado: string | null
  copiado_en: string | null
  copia_ruta: string | null
  tarifa_carga: TarifaCarga | null
  proveedor: { nombre: string | null } | null
}
interface TarifaCarga {
  estado: 'en_cola' | 'por_confirmar' | 'cargada' | 'error'
  en?: string
  tarifa?: number
  guardadas?: number
  emparejadas?: number
  sin_emparejar?: number
  mensaje?: string
  auto?: boolean
  contraste?: { veredicto?: 'bruto' | 'neto' | 'pvp' | 'plantilla' | null; comparados?: number; descuento_pct?: number; aviso?: string | null }
}
interface Vigilancia {
  ultima_pasada: string | null
  ultimo_error: string | null
  documentos_total: number
}

const TIPOS: Record<Tipo, { texto: string; color: string; fondo: string }> = {
  propuesta: { texto: 'Propuesta', color: '#1d3a8a', fondo: '#e6ecfb' },
  factura: { texto: 'Factura', color: '#1A5C1A', fondo: '#e3f3e3' },
  albaran: { texto: 'Albarán', color: '#8a4b00', fondo: '#fdf0dc' },
  tarifa: { texto: 'Tarifa', color: '#5b2a86', fondo: '#f0e7fa' },
  plantilla: { texto: 'Plantilla', color: '#0b5c6b', fondo: '#dff3f6' },
  desglose: { texto: 'Desglose de expositor', color: '#7a3e00', fondo: '#fbeedd' },
  otro: { texto: 'Otro', color: '#4b5563', fondo: '#eceef1' },
  sin_clasificar: {
    texto: 'Sin clasificar',
    color: '#a3123f',
    fondo: '#fde6ee',
  },
}
const fechaHora = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-ES', {
        timeZone: 'Atlantic/Canary',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}` : '')
const eur = (n: number | null) =>
  n == null
    ? ''
    : n.toLocaleString('de-DE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }) + ' €'

/** El ERP creó el pedido desde este documento, sin que nadie lo pidiera (Integral por la factura, Cial-Sur por el albarán). */
const creadoSolo = (d: Doc) => d.pedido_origen === 'ERP' && d.pedido_numero != null && /^creado desde /.test(d.pedido_por ?? '')

export function CorreoProveedores({ onIrAPropuestas, onCrearPedido }: { onIrAPropuestas?: () => void; onCrearPedido?: (d: DocumentoCorreo) => void } = {}) {
  const navigate = useNavigate()
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [vig, setVig] = useState<Vigilancia | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('nuevos')
  const [error, setError] = useState<string | null>(null)
  const [formatoDe, setFormatoDe] = useState<Doc | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  // Pedidos que ya se han mandado a Gemma («01/77»): deja de avisar de que falta hacerlo.
  const [mandados, setMandados] = useState<Set<string>>(new Set())
  const revision = useRevisarGemma((texto) => {
    setHecho(texto)
    avisarDocumentos()
    void cargar()
  })

  const cargar = useCallback(async () => {
    setError(null)
    const [d, v] = await Promise.all([
      supabase
        .from('correo_proveedor_documento')
        .select(
          'id, recibido_en, remitente, remitente_nombre, asunto, adjunto_nombre, archivo, proveedor_codigo, proveedor_por, tipo, documento_numero, documento_fecha, total, pedido_origen, pedido_tienda, pedido_numero, pedido_por, lectura, estado, error, comprobacion, diferencias, decisiones, ajustes_aplicados_en, propuesta_aplicada_en, propuesta_aplicada_por, reclamada_en, revisado_por, nombre_ordenado, copiado_en, copia_ruta, tarifa_carga, proveedor:proveedor_codigo(nombre)',
        )
        .order('recibido_en', { ascending: false })
        .limit(500),
      supabase
        .from('correo_vigilancia')
        .select('ultima_pasada, ultimo_error, documentos_total')
        .order('ultima_pasada', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])
    if (d.error) return setError(d.error.message)
    setDocs(
      ((d.data ?? []) as unknown[]).map((x) => {
        const r = x as Doc & {
          proveedor: { nombre: string | null } | { nombre: string | null }[] | null
        }
        return {
          ...r,
          proveedor: Array.isArray(r.proveedor) ? (r.proveedor[0] ?? null) : r.proveedor,
        }
      }),
    )
    setVig((v.data ?? null) as Vigilancia | null)
    const creados = [...new Set(((d.data ?? []) as unknown as Doc[]).filter(creadoSolo).map((x) => Number(x.pedido_numero)))]
    if (creados.length) {
      const { data: env, error: e } = await supabase.from('compra_pedido_gw_envio').select('tienda_terminal_codigo, numero').in('numero', creados)
      if (e) return setError(e.message)
      setMandados(new Set((env ?? []).map((x) => `${x.tienda_terminal_codigo}/${Number(x.numero)}`)))
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const cuenta = useMemo(() => {
    const c: Record<Filtro, number> = {
      nuevos: 0,
      diferencias: 0,
      propuesta: 0,
      factura: 0,
      albaran: 0,
      tarifa: 0,
      otros: 0,
      revisados: 0,
      descartados: 0,
    }
    for (const d of docs ?? []) {
      if (d.estado === 'revisado' || (d.reclamada_en && d.estado !== 'descartado')) c.revisados++
      else if (d.estado === 'descartado') c.descartados++
      else {
        c.nuevos++
        if ((d.diferencias ?? 0) > 0) c.diferencias++
        if (d.tipo === 'propuesta' || d.tipo === 'factura' || d.tipo === 'albaran' || d.tipo === 'tarifa') c[d.tipo]++
        else c.otros++
      }
    }
    return c
  }, [docs])

  const vista = useMemo(
    () =>
      (docs ?? []).filter((d) => {
        // Reclamado al proveedor = atendido: se sigue en «Propuestas de proveedor».
        const abierto = (d.estado === 'nuevo' || d.estado === 'error') && !d.reclamada_en
        if (filtro === 'revisados') return d.estado === 'revisado' || (!!d.reclamada_en && d.estado !== 'descartado')
        if (filtro === 'descartados') return d.estado === 'descartado'
        if (!abierto) return false
        if (filtro === 'nuevos') return true
        if (filtro === 'diferencias') return (d.diferencias ?? 0) > 0
        if (filtro === 'otros') return d.tipo === 'otro' || d.tipo === 'sin_clasificar'
        return d.tipo === filtro
      }),
    [docs, filtro],
  )

  async function verPdf(d: Doc) {
    if (!d.archivo) return
    // Excel/CSV: se descarga con su nombre (el navegador no los abre).
    if (!/\.pdf$/i.test(d.archivo)) {
      const { data, error: e } = await supabase.storage.from('correo_proveedores').createSignedUrl(d.archivo, 600, {
        download: d.nombre_ordenado ?? d.adjunto_nombre,
      })
      if (e || !data) return setError(e?.message ?? 'No se ha podido descargar el fichero.')
      window.location.assign(data.signedUrl)
      return
    }
    const { data, error: e } = await supabase.storage.from('correo_proveedores').createSignedUrl(d.archivo, 600)
    if (e || !data) return setError(e?.message ?? 'No se ha podido abrir el PDF.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }
  // Las facturas de informática se guardan sin comparar por norma (Rober): Inforpor, Exadi y UFP.
  const sinComparar = (d: Doc) => d.pedido_numero == null && ['propuesta', 'albaran', 'factura'].includes(d.tipo ?? '') && !['04030', '04062', '04075'].includes(d.proveedor_codigo ?? '')
  async function marcar(d: Doc, estado: 'nuevo' | 'revisado' | 'descartado') {
    // Un documento sin pedido no lo ha comprobado nadie: no se da por revisado sin decirlo (Poessa, 22/12/2026: faltaron
    // artículos y no se vio porque la factura quedó sin pedido y se marcó revisada).
    if (estado === 'revisado' && sinComparar(d) && !window.confirm('Este documento NO se ha comparado con ningún pedido: nadie ha comprobado si faltan artículos o cambian precios.\n\nLo correcto es ponerle antes su pedido para que se compare.\n\n¿Darlo por revisado igualmente, sin comparar?')) return
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', {
      p_id: d.id,
      p_estado: estado,
    })
    if (e) return setError(e.message)
    setDocs((l) => (l ?? []).map((x) => (x.id === d.id ? { ...x, estado } : x)))
    avisarDocumentos()
    void cargar() // sus copias se cierran con él
  }
  async function esTarifa(d: Doc) {
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', {
      p_id: d.id,
      p_estado: 'nuevo',
      p_tipo: 'tarifa',
    })
    if (e) return setError(e.message)
    await cargar()
  }
  const abrirPedido = (d: Doc) =>
    d.pedido_numero != null &&
    navigate(`/${d.pedido_origen === 'GW' ? 'pedidos-geminiswin' : 'pedidos-proveedor'}/${encodeURIComponent(d.pedido_tienda ?? '')}/${d.pedido_numero}`)

  const sinClaves = !vig || (vig.ultimo_error ?? '').startsWith('Sin claves')
  const boton = (k: Filtro, texto: string) => (
    <button
      key={k}
      type="button"
      onClick={() => setFiltro(k)}
      aria-pressed={filtro === k}
      className={`h-8 rounded-full px-3 text-[13px] font-semibold ${filtro === k ? 'bg-[#1b2540] text-white' : 'border border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}
    >
      {texto} · {cuenta[k]}
    </button>
  )

  return (
    <section className="flex flex-col gap-3">
      {revision.modal}
      {sinClaves ? (
        <p className="rounded-xl border border-[#f1d58a] bg-[#fff8e1] px-4 py-2 text-[14px] text-[#6b4a00]">
          <b>E-milio está esperando la conexión de Microsoft.</b> Vigilará el buzón de compras cada 10 minutos (solo lee: no borra, no mueve ni contesta) en
          cuanto estén puestas las claves de la app de solo lectura (secretos AZURE_LECTURA_CLIENT_ID y AZURE_LECTURA_CLIENT_SECRET).
        </p>
      ) : (
        <p
          className={`rounded-xl border px-4 py-2 text-[14px] ${vig?.ultimo_error ? 'border-[#f3b4ad] bg-[#fdeceb] text-[#8a1c12]' : 'border-[#cfe8cf] bg-[#f0f9f0] text-[#185a18]'}`}
        >
          {vig?.ultimo_error ? (
            <>
              <b>La última pasada dio un error:</b> {vig.ultimo_error}
            </>
          ) : (
            <>
              <b>E-milio está vigilando el buzón de compras.</b> Última pasada: {fechaHora(vig?.ultima_pasada ?? null)} · {vig?.documentos_total ?? 0}{' '}
              documentos cogidos en total.
            </>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {boton('nuevos', 'Por revisar')}
        {boton('diferencias', 'Con diferencias')}
        {boton('propuesta', 'Propuestas')}
        {boton('factura', 'Facturas')}
        {boton('albaran', 'Albaranes')}
        {boton('tarifa', 'Tarifas')}
        {boton('otros', 'Otros / sin clasificar')}
        {boton('revisados', 'Revisados')}
        {boton('descartados', 'Descartados')}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => void cargar()}
          className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] bg-white px-3 text-[13px] font-semibold hover:bg-[#f1f5fd]"
        >
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>

      {error && <p className="font-bold text-[#c42b1c]">{error}</p>}
      {hecho && <p role="status" className="rounded-xl border border-[#b7dfc0] bg-[#effaf1] px-3 py-2 font-semibold text-[#185a18]">{hecho}</p>}
      {formatoDe && (
        <FormatoTarifaDialogo
          doc={formatoDe}
          onClose={() => setFormatoDe(null)}
          onHecho={() => {
            setFormatoDe(null)
            void cargar()
          }}
        />
      )}
      {docs === null && !error && <p className="text-[15px] text-[#5b6680]">Cargando…</p>}

      {docs !== null && (
        <div className="flex flex-col gap-2">
          {vista.map((d) => {
            const t = TIPOS[d.tipo] ?? TIPOS.sin_clasificar
            const nombre = d.proveedor?.nombre ?? d.lectura?.proveedor_nombre ?? d.remitente_nombre ?? d.remitente ?? ''
            return (
              <article
                key={d.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-[#e1e7f3] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(20,40,90,0.08)]"
              >
                <div className="flex min-w-[260px] flex-1 flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold" style={{ color: t.color, background: t.fondo }}>
                      {t.texto}
                    </span>
                    <b className="text-[15px]">{nombre}</b>
                    {d.proveedor_codigo ? (
                      <span className="text-[12px] text-[#7a849c]">{d.proveedor_codigo}</span>
                    ) : (
                      <span className="text-[12px] font-semibold text-[#a3123f]">proveedor sin reconocer</span>
                    )}
                  </div>
                  <div className="text-[13px] text-[#3b4660]">{d.lectura?.resumen ?? d.asunto}</div>
                  {!!d.lectura?.avisos?.length && (
                    <div className="mt-1 rounded-lg border border-[#f0d48a] bg-[#fff8e1] px-3 py-1.5 text-[13px] text-[#6b4e00]">
                      <b>Avisa el correo:</b>
                      {d.lectura.avisos.map((a, i) => (
                        <div key={i}>
                          · {a.referencia ? `Ref. ${a.referencia}` : ''}
                          {a.descripcion ? ` ${a.descripcion}` : ''}: {a.motivo}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="text-[12px] text-[#7a849c]">
                    Recibido {fechaHora(d.recibido_en)} · {d.remitente} · {d.adjunto_nombre}
                  </div>
                  {d.estado === 'revisado' && d.revisado_por?.startsWith('automático') && <div className="text-[12px] text-[#5b6680]">Revisado {d.revisado_por}</div>}
                  {d.error && <div className="text-[12px] font-semibold text-[#c42b1c]">{d.error}</div>}
                  {d.comprobacion && (
                    // Propuestas, albaranes y facturas se deciden en «Propuestas de proveedor» (Rober, 10/12/2026): aquí solo el aviso.
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
                      <span className={`font-semibold ${(d.diferencias ?? 0) > 0 && !d.propuesta_aplicada_en ? 'text-[#8a1c12]' : 'text-[#185a18]'}`}>
                        {d.propuesta_aplicada_en
                          ? '✓ Decidido y aplicado al pedido.'
                          : d.reclamada_en
                          ? `Reclamado al proveedor el ${fechaHora(d.reclamada_en)}: se espera su respuesta.`
                          : (d.diferencias ?? 0) > 0
                            ? `⚠ ${d.diferencias} ${d.diferencias === 1 ? 'diferencia' : 'diferencias'} con el pedido.`
                            : '✓ Cuadra con el pedido.'}
                      </span>
                      {!d.propuesta_aplicada_en && (d.tipo === 'propuesta' || (d.diferencias ?? 0) > 0) && onIrAPropuestas && (
                        <button type="button" onClick={onIrAPropuestas} className="h-8 rounded-full border border-[#1d3a8a] px-3 font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]">
                          Decidir en «Propuestas de proveedor»
                        </button>
                      )}
                    </div>
                  )}
                  {(d.tipo === 'factura' || d.tipo === 'albaran') && (d.total ?? 0) < 0 && d.estado === 'nuevo' && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="font-semibold text-[#1d3a8a]">Abono: no se compara con el pedido, se cuadra con su reclamación.</span>
                      {onIrAPropuestas && (
                        <button type="button" onClick={onIrAPropuestas} className="h-8 rounded-full border border-[#1d3a8a] px-3 font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]">
                          Cuadrar en «Propuestas de proveedor»
                        </button>
                      )}
                    </div>
                  )}
                  {d.tipo === 'tarifa' && d.nombre_ordenado && (
                    <div className="text-[12px] text-[#7a849c]">
                      Carpeta de tarifas en red:{' '}
                      {d.copiado_en ? (
                        <b className="text-[#185a18]" title={d.copia_ruta ?? ''}>
                          copiada como «{d.nombre_ordenado}» ({fechaHora(d.copiado_en)})
                        </b>
                      ) : (
                        <>pendiente de copiar como «{d.nombre_ordenado}» (lo hace el programa del PC)</>
                      )}
                    </div>
                  )}
                  {d.tipo === 'tarifa' && d.archivo && (
                    <EstadoCargaTarifa
                      d={d}
                      onConfirmar={() => setFormatoDe(d)}
                      onCargar={() =>
                        void supabase.rpc('fn_tarifa_cargar', { p_documento: d.id }).then(({ error: e }) => (e ? setError(e.message) : void cargar()))
                      }
                    />
                  )}
                  {d.tipo === 'factura' && d.nombre_ordenado && (
                    <div className="text-[12px] text-[#7a849c]">
                      Carpeta de facturas:{' '}
                      {d.copiado_en ? (
                        <b className="text-[#185a18]">copiada como «{d.nombre_ordenado}»</b>
                      ) : (
                        <>pendiente de copiar como «{d.nombre_ordenado}»</>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex min-w-[150px] flex-col text-[13px]">
                  <span>
                    Doc. <b>{d.documento_numero ?? '—'}</b> {d.documento_fecha && `· ${fecha(d.documento_fecha)}`}
                  </span>
                  <span className="font-semibold tabular-nums">{eur(d.total)}</span>
                </div>
                <div className="flex min-w-[170px] flex-col text-[13px]">
                  {d.pedido_numero != null ? (
                    <>
                      <button type="button" onClick={() => abrirPedido(d)} className="text-left font-bold text-[#1d3a8a] underline">
                        Pedido {d.pedido_tienda}-{d.pedido_numero} {d.pedido_origen === 'GW' ? '(GeminisWin)' : '(ERP)'}
                      </button>
                      <span className="text-[12px] text-[#7a849c]">{d.pedido_por}</span>
                      {creadoSolo(d) && d.estado === 'nuevo' && (
                        // Rober, 30/12/2026: el pedido se creaba solo y no se veía que faltaba revisarlo.
                        mandados.has(`${d.pedido_tienda}/${Number(d.pedido_numero)}`)
                          ? <span className="mt-1 w-fit rounded bg-[#e3f3e3] px-1.5 py-0.5 font-bold text-[#185a18]">Pedido creado y mandado a Gemma</span>
                          : <span className="mt-1 w-fit rounded bg-[#fff1d6] px-1.5 py-0.5 font-bold text-[#7a4a00]">PEDIDO CREADO: falta revisarlo y mandarlo a Gemma</span>
                      )}
                    </>
                  ) : (
                    sinComparar(d)
                      ? <span className="rounded bg-[#fdecea] px-1.5 py-0.5 font-bold text-[#b3261e]">⚠ SIN COMPARAR: no sé de qué pedido es. Ponle su pedido.</span>
                      : <span className="text-[#7a849c]">Sin pedido emparejado</span>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={!d.archivo}
                    onClick={() => void verPdf(d)}
                    className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd] disabled:opacity-40"
                  >
                    <FileText size={14} /> {d.archivo && !/\.pdf$/i.test(d.archivo) ? 'Fichero' : 'PDF'}
                  </button>
                  {onCrearPedido && (d.tipo === 'factura' || d.tipo === 'albaran') && sinComparar(d) && d.estado !== 'descartado' && d.archivo && (
                    <>
                      {[false, true].map((gemma) => (
                        <button
                          key={String(gemma)}
                          type="button"
                          onClick={() => onCrearPedido({ id: d.id, archivo: d.archivo!, nombre: d.adjunto_nombre, proveedor: d.proveedor_codigo, estado: d.estado, gemma })}
                          className={`flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] font-semibold ${gemma ? 'border-[#1A5C1A] text-[#1A5C1A] hover:bg-[#e8f3e8]' : 'border-[#1d3a8a] text-[#1d3a8a] hover:bg-[#e6ecfb]'}`}
                          title={gemma
                            ? 'Lee el documento, te enseña las líneas y, al crear el pedido, abre el envío a Gemma (GeminisWin)'
                            : 'Lee el documento y te enseña las líneas para crear su pedido en el ERP. Lo que no esté dado de alta entra como artículo nuevo'}
                        >
                          {gemma ? <Send size={14} /> : <FilePlus2 size={14} />} {gemma ? 'Crear pedido y enviar a Gemma' : 'Crear pedido en el ERP'}
                        </button>
                      ))}
                    </>
                  )}
                  {creadoSolo(d) && d.estado === 'nuevo' && !mandados.has(`${d.pedido_tienda}/${Number(d.pedido_numero)}`) && (
                    <button
                      type="button"
                      onClick={() => revision.abrir(d.pedido_tienda ?? '01', Number(d.pedido_numero))}
                      className="flex h-8 items-center gap-1 rounded-full border border-[#1A5C1A] px-3 text-[13px] font-semibold text-[#1A5C1A] hover:bg-[#e8f3e8]"
                      title="Abre la revisión del pedido antes de mandarlo a Gemma (GeminisWin)"
                    >
                      <Send size={14} /> Revisar y mandar a Gemma
                    </button>
                  )}
                  {(d.tipo === 'otro' || d.tipo === 'sin_clasificar') && d.estado !== 'descartado' && (
                    <button
                      type="button"
                      onClick={() => void esTarifa(d)}
                      className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold text-[#5b2a86] hover:bg-[#f0e7fa]"
                      title="Marcarlo como tarifa de precios: se guarda con su nombre ordenado y se copia a la carpeta de tarifas en red"
                    >
                      <Tag size={14} /> Es tarifa
                    </button>
                  )}
                  {d.estado === 'nuevo' || d.estado === 'error' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void marcar(d, 'revisado')}
                        className="flex h-8 items-center gap-1 rounded-full bg-[#1d3a8a] px-3 text-[13px] font-semibold text-white hover:bg-[#16306f]"
                      >
                        <Check size={14} /> Revisado
                      </button>
                      <button
                        type="button"
                        onClick={() => void marcar(d, 'descartado')}
                        className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd]"
                        title="No es de un proveedor o no interesa"
                      >
                        <X size={14} /> Descartar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void marcar(d, 'nuevo')}
                      className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd]"
                    >
                      <RotateCcw size={14} /> Volver a «por revisar»
                    </button>
                  )}
                </div>
              </article>
            )
          })}
          {!vista.length && (
            <p className="rounded-2xl border border-dashed border-[#c9d3e8] bg-white p-8 text-center text-[15px] text-[#5b6680]">
              {sinClaves ? 'Todavía no ha llegado nada: E-milio empezará en cuanto tenga la conexión de Microsoft.' : 'No hay documentos con este filtro.'}
            </p>
          )}
        </div>
      )}
    </section>
  )
}


/** Estado de la carga automática de una tarifa en el ERP (3/12/2026). */
function EstadoCargaTarifa({ d, onConfirmar, onCargar }: { d: Doc; onConfirmar: () => void; onCargar: () => void }) {
  const hoja = /\.(xlsx|xlsm|xls|csv|ods)$/i.test(d.archivo ?? '')
  const c = d.tarifa_carga
  const boton = 'rounded-full border border-[#d5dcec] px-2.5 py-0.5 text-[12px] font-semibold hover:bg-[#f1f5fd]'
  if (!hoja) return <div className="text-[12px] text-[#7a849c]">Precios en el ERP: las tarifas en PDF no se cargan solas; pide la tarifa en Excel al proveedor.</div>
  if (!d.proveedor_codigo) return <div className="text-[12px] text-[#a76300]">Precios en el ERP: asigna antes el proveedor.</div>
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px]">
      <span className="text-[#7a849c]">Precios en el ERP:</span>
      {!c && <span className="text-[#7a849c]">sin cargar</span>}
      {c?.estado === 'en_cola' && <span className="text-[#1d3a8a]">en cola: E-milio la carga en unos minutos</span>}
      {c?.estado === 'por_confirmar' && (
        <b className="text-[#a76300]">
          falta confirmar el formato{c.mensaje && c.mensaje !== 'Falta confirmar qué columna es cada dato (solo la primera vez para este proveedor).' ? `: ${c.mensaje}` : ' (solo la primera vez de este proveedor)'}
        </b>
      )}
      {c?.estado === 'cargada' && (
        <b className="text-[#185a18]">
          cargada desactivada: {c.guardadas?.toLocaleString('es-ES')} artículos, {c.emparejadas?.toLocaleString('es-ES')} con su artículo del ERP
          {c.contraste?.veredicto && (
            <span className="font-normal">
              {' '}·{' '}
              {c.contraste.veredicto === 'pvp'
                ? `precio de venta recomendado: nuestro neto, un ${c.contraste.descuento_pct?.toLocaleString('es-ES')} % menos (sale de ${c.contraste.comparados?.toLocaleString('es-ES')} artículos ya comprados)`
                : c.contraste.veredicto === 'plantilla'
                  ? `precio bruto: nuestro neto, con el ${c.contraste.descuento_pct?.toLocaleString('es-ES')} % de la plantilla`
                  : `precio ${c.contraste.veredicto}, cuadra con ${c.contraste.comparados?.toLocaleString('es-ES')} artículos ya comprados`}
              {c.auto ? ' · formato confirmado solo' : ''}
            </span>
          )}
        </b>
      )}
      {c?.contraste?.aviso && <b className="text-[#c42b1c]">⚠ {c.contraste.aviso}</b>}
      {c?.estado === 'error' && <b className="text-[#c42b1c]">{c.mensaje}</b>}
      {(c?.estado === 'por_confirmar' || c?.estado === 'error' || c?.estado === 'cargada') && (
        <button type="button" className={boton} onClick={onConfirmar}>
          {c.estado === 'cargada' ? 'Ver formato' : 'Confirmar formato'}
        </button>
      )}
      {c?.estado !== 'en_cola' && c?.estado !== 'por_confirmar' && (
        <button type="button" className={boton} onClick={onCargar}>
          {c ? 'Volver a cargar' : 'Cargar en el ERP'}
        </button>
      )}
    </div>
  )
}

type Campo = 'referencia' | 'ean' | 'descripcion' | 'precio' | 'unidad_precio' | 'embalaje'
const CAMPOS: { campo: Campo; texto: string; obligatorio?: boolean }[] = [
  { campo: 'referencia', texto: 'Referencia del proveedor', obligatorio: true },
  { campo: 'ean', texto: 'Código de barras (EAN)' },
  { campo: 'descripcion', texto: 'Descripción' },
  { campo: 'precio', texto: 'Precio de compra', obligatorio: true },
  { campo: 'unidad_precio', texto: 'Precio por (unidades)' },
  { campo: 'embalaje', texto: 'Unidades por caja' },
]
interface FormatoGuardado {
  hoja: string
  fila_cabecera: number
  columnas: Record<Campo, string | null>
  tipo_precio: 'bruto' | 'neto' | 'dudoso'
  unidad_precio: number | null
  motivo?: string
}
// Muestra de la hoja: antes, las primeras filas (string[][]); desde el 3/12/2026, filas sueltas con su número real
// (el principio y el trozo donde empieza la lista), para tarifas con portada o índice delante.
type FilaMuestra = { fila: number; celdas: string[] }
type Muestra = { hoja: string; filas_total: number; filas: (string[] | FilaMuestra)[] }[]
const filasDe = (filas: (string[] | FilaMuestra)[] | undefined): FilaMuestra[] =>
  (filas ?? []).map((r, i) => (Array.isArray(r) ? { fila: i + 1, celdas: r } : r))

const letra = (i: number) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** Confirmar qué columna es cada dato en la tarifa en Excel de un proveedor. Se hace una vez: luego E-milio la carga sola. */
function FormatoTarifaDialogo({ doc, onClose, onHecho }: { doc: Doc; onClose: () => void; onHecho: () => void }) {
  const [f, setF] = useState<FormatoGuardado | null>(null)
  const [muestra, setMuestra] = useState<Muestra>([])
  const [confirmado, setConfirmado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    void supabase
      .from('compra_tarifa_formato')
      .select('formato, estado, muestra, confirmado_por, confirmado_en')
      .eq('proveedor_codigo', doc.proveedor_codigo ?? '')
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (e) return setError(e.message)
        if (!data) return setError('E-milio todavía no ha propuesto el formato de este proveedor: pulsa «Cargar en el ERP» y vuelve en unos minutos.')
        setF(data.formato as FormatoGuardado)
        setMuestra((data.muestra as Muestra) ?? [])
        if (data.estado === 'confirmado') setConfirmado(`Confirmado${data.confirmado_en ? ` el ${new Date(data.confirmado_en).toLocaleDateString('es-ES')}` : ''}.`)
      })
  }, [doc.proveedor_codigo])

  const hoja = muestra.find((m) => m.hoja === f?.hoja) ?? muestra[0]
  const filas = filasDe(hoja?.filas)
  const columnas = Math.max(0, ...filas.map((r) => r.celdas.length))
  const cabecera = filas.find((r) => r.fila === (f?.fila_cabecera ?? 1))?.celdas ?? []
  const cambiar = (cambios: Partial<FormatoGuardado>) => setF((x) => (x ? { ...x, ...cambios } : x))

  async function confirmar() {
    if (!f) return
    setError(null)
    if (!f.columnas.precio) return setError('Elige la columna del precio de compra.')
    if (!f.columnas.referencia && !f.columnas.ean) return setError('Elige la columna de la referencia (o la del código de barras).')
    setEnviando(true)
    const { error: e } = await supabase.rpc('fn_tarifa_formato_confirmar', { p_proveedor: doc.proveedor_codigo, p_formato: f, p_documento: doc.id })
    setEnviando(false)
    if (e) return setError(e.message)
    onHecho()
  }

  return (
    <div className="fixed inset-0 z-[400] flex items-start justify-center bg-black/25 pt-12" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-label="Formato de la tarifa" className="flex max-h-[85vh] w-[980px] max-w-[96vw] flex-col gap-3 overflow-auto rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="text-[17px] font-bold">Formato de la tarifa · {doc.proveedor?.nombre ?? doc.proveedor_codigo}</h2>
        <p className="text-[13px] text-[#5b6680]">
          <b>Operativa:</b> E-milio ha propuesto qué columna es cada dato. Compruébalo con la muestra y confirma: se hace <b>una sola vez</b> por proveedor y
          desde entonces sus tarifas en Excel se cargan solas, <b>siempre desactivadas</b>. Si el proveedor cambia el Excel, E-milio avisa y se vuelve a confirmar aquí.
        </p>
        {confirmado && <p className="text-[13px] font-semibold text-[#185a18]">{confirmado}</p>}
        {f && (
          <>
            {f.motivo && <p className="text-[12px] text-[#7a849c]">Según E-milio: {f.motivo}</p>}
            <div className="flex flex-wrap gap-3 text-[13px]">
              {muestra.length > 1 && (
                <label className="flex flex-col gap-1 font-semibold">
                  Hoja
                  <select className="rounded border border-[#d5dcec] px-2 py-1 font-normal" value={f.hoja} onChange={(e) => cambiar({ hoja: e.target.value })}>
                    {muestra.map((m) => (
                      <option key={m.hoja}>{m.hoja}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1 font-semibold">
                Fila de los títulos
                <input
                  type="number"
                  min={1}
                  className="w-20 rounded border border-[#d5dcec] px-2 py-1 font-normal"
                  value={f.fila_cabecera}
                  onChange={(e) => cambiar({ fila_cabecera: Math.max(1, Number(e.target.value) || 1) })}
                />
              </label>
              {CAMPOS.map(({ campo, texto, obligatorio }) => (
                <label key={campo} className="flex flex-col gap-1 font-semibold">
                  {texto}
                  {obligatorio ? ' *' : ''}
                  <select
                    className="rounded border border-[#d5dcec] px-2 py-1 font-normal"
                    value={f.columnas[campo] ?? ''}
                    onChange={(e) => cambiar({ columnas: { ...f.columnas, [campo]: e.target.value || null } })}
                  >
                    <option value="">— no hay —</option>
                    {Array.from({ length: columnas }, (_, i) => (
                      <option key={i} value={letra(i)}>
                        {letra(i)}
                        {cabecera[i] ? ` · ${cabecera[i]}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="flex flex-col gap-1 font-semibold">
                El precio es
                <select
                  className="rounded border border-[#d5dcec] px-2 py-1 font-normal"
                  value={f.tipo_precio}
                  onChange={(e) => cambiar({ tipo_precio: e.target.value as FormatoGuardado['tipo_precio'] })}
                >
                  <option value="bruto">bruto (falta nuestro descuento)</option>
                  <option value="neto">neto (ya es nuestro precio)</option>
                  <option value="dudoso">no lo sé</option>
                </select>
              </label>
            </div>
            {hoja && (
              <div className="overflow-auto rounded border border-[#e2e7f1]">
                <table className="text-[12px]">
                  <thead>
                    <tr className="bg-[#eef2fa]">
                      <th className="px-1.5 py-1 text-right text-[#7a849c]">Fila</th>
                      {Array.from({ length: columnas }, (_, i) => {
                        const campo = CAMPOS.find((c) => f.columnas[c.campo] === letra(i))
                        return (
                          <th key={i} className={`px-1.5 py-1 text-left ${campo ? 'bg-[#dff3e4] text-[#185a18]' : ''}`}>
                            {letra(i)}
                            {campo ? ` · ${campo.texto}` : ''}
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((r, i) => (
                      <tr
                        key={r.fila}
                        className={`${r.fila === f.fila_cabecera ? 'bg-[#fff6dc] font-semibold' : 'border-t border-[#eef1f6]'} ${i > 0 && r.fila !== filas[i - 1].fila + 1 ? 'border-t-2 border-t-[#9aa6c4]' : ''}`}
                      >
                        <td className="px-1.5 py-0.5 text-right text-[#7a849c]">{r.fila}</td>
                        {Array.from({ length: columnas }, (_, j) => (
                          <td key={j} className="max-w-[180px] truncate px-1.5 py-0.5">
                            {r.celdas[j] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-2 py-1 text-[11px] text-[#7a849c]">Muestra de {hoja.filas_total.toLocaleString('es-ES')} filas leídas (la raya separa el principio de la hoja del trozo donde empieza la lista).</p>
              </div>
            )}
          </>
        )}
        {error && <p className="text-[13px] font-semibold text-[#c42b1c]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 rounded-full border border-[#d5dcec] px-4 text-[14px] font-semibold">
            Cerrar
          </button>
          {f && (
            <button
              type="button"
              disabled={enviando}
              onClick={() => void confirmar()}
              className="h-9 rounded-full bg-[#1d3a8a] px-4 text-[14px] font-semibold text-white disabled:opacity-50"
            >
              {enviando ? 'Guardando…' : 'Confirmar formato y cargar'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
