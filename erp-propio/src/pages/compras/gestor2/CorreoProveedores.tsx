// Gestor 2.0 → «Correo de proveedores» (Rober, 22/11/2026): lo que E-MILIO (el agente «correo-proveedores») ha cogido del buzón de
// compras (PDF de proveedores): propuestas, facturas y albaranes, con su proveedor y su pedido (del ERP o de GeminisWin).
// Aquí se revisa: ver el PDF, abrir el pedido y marcarlo como revisado o descartarlo. El agente solo prepara: no
// contesta a nadie ni cambia pedidos ni facturas. Ver la migración 20261122_correo_proveedores.sql.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Download, FileText, RefreshCw, RotateCcw, Tag, Upload, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { descargarExcelDePedido, descargarExcelGw, type PedidoExcelGw } from '../../../lib/excelGeminiswin'
import { recalcularTotalesPedido } from '../pedidos/totales'

type Tipo = 'propuesta' | 'factura' | 'albaran' | 'tarifa' | 'plantilla' | 'desglose' | 'otro' | 'sin_clasificar'
type Decision = 'reclamar' | 'aceptar' | 'excluir'
type Filtro = 'nuevos' | 'diferencias' | 'propuesta' | 'factura' | 'albaran' | 'tarifa' | 'otros' | 'revisados' | 'descartados'

interface LineaDif {
  n: number
  articulo: string | null
  referencia: string | null
  descripcion: string
  pedido: number
  servido?: number
  precio_pedido?: number
  precio_documento?: number
  precio_bruto_documento?: number
  descuento_documento?: number
}
interface Comprobacion {
  faltan: LineaDif[]
  menos: LineaDif[]
  mas: LineaDif[]
  precio: LineaDif[]
  ajustes?: { n: number; precio_pedido: number; precio_documento: number; precio_bruto_documento?: number; descuento_documento?: number }[]
  dto_lineas?: Record<string, [number, number]>
  anadidos: {
    descripcion: string
    cantidad: number | null
    referencia: string | null
  }[]
  lineas_pedido: number
  lineas_documento: number
}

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

export function CorreoProveedores() {
  const navigate = useNavigate()
  const [docs, setDocs] = useState<Doc[] | null>(null)
  const [vig, setVig] = useState<Vigilancia | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('nuevos')
  const [error, setError] = useState<string | null>(null)
  const [subir, setSubir] = useState(false)
  const [formatoDe, setFormatoDe] = useState<Doc | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [aceptando, setAceptando] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    setError(null)
    const [d, v] = await Promise.all([
      supabase
        .from('correo_proveedor_documento')
        .select(
          'id, recibido_en, remitente, remitente_nombre, asunto, adjunto_nombre, archivo, proveedor_codigo, proveedor_por, tipo, documento_numero, documento_fecha, total, pedido_origen, pedido_tienda, pedido_numero, pedido_por, lectura, estado, error, comprobacion, diferencias, decisiones, ajustes_aplicados_en, propuesta_aplicada_en, propuesta_aplicada_por, nombre_ordenado, copiado_en, copia_ruta, tarifa_carga, proveedor:proveedor_codigo(nombre)',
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
      if (d.estado === 'revisado') c.revisados++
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
        const abierto = d.estado === 'nuevo' || d.estado === 'error'
        if (filtro === 'revisados') return d.estado === 'revisado'
        if (filtro === 'descartados') return d.estado === 'descartado'
        if (!abierto) return false
        if (filtro === 'nuevos') return true
        if (filtro === 'diferencias') return (d.diferencias ?? 0) > 0
        if (filtro === 'otros') return d.tipo === 'otro' || d.tipo === 'sin_clasificar'
        return d.tipo === filtro
      }),
    [docs, filtro],
  )

  async function decidir(d: Doc, clave: string, valor: Decision | '') {
    // Por función (la tabla solo deja leer): antes el update directo no guardaba nada y se perdía al recargar.
    const { data, error: e } = await supabase.rpc('fn_correo_decidir', { p_id: d.id, p_clave: clave, p_valor: valor })
    if (e) return setError(e.message)
    const nuevas = (data ?? {}) as Record<string, Decision>
    setDocs((ds) => (ds ?? []).map((x) => (x.id === d.id ? { ...x, decisiones: nuevas } : x)))
  }

  /** Pasa al pedido del ERP las pequeñas variaciones de precio (dentro del margen) de la propuesta y recalcula sus totales. */
  async function aplicarAlPedido(d: Doc) {
    if (d.pedido_origen !== 'ERP' || d.pedido_numero == null || !d.comprobacion?.ajustes?.length) return
    setError(null)
    const tienda = d.pedido_tienda ?? ''
    const { data: cab, error: e0 } = await supabase.from('pedido_proveedor').select('estado').eq('tienda_terminal_codigo', tienda).eq('numero', d.pedido_numero).maybeSingle()
    if (e0 || !cab) return setError(e0?.message ?? 'No encuentro el pedido del ERP.')
    if (!['pendiente', 'confirmado'].includes(String(cab.estado))) return setError(`El pedido está «${cab.estado}»: ya no se cambian sus precios.`)
    const { data: ls, error: e1 } = await supabase.from('pedido_proveedor_linea').select('linea').eq('tienda_terminal_codigo', tienda).eq('numero', d.pedido_numero).order('linea')
    if (e1) return setError(e1.message)
    const lineas = (ls ?? []).map((l) => Number(l.linea))
    for (const a of d.comprobacion.ajustes) {
      const linea = lineas[a.n - 1]
      if (linea == null) continue
      const { error: e2 } = await supabase
        .from('pedido_proveedor_linea')
        .update({ precio_compra: a.precio_bruto_documento ?? a.precio_documento, descuento_pct: a.precio_bruto_documento != null ? (a.descuento_documento ?? 0) : 0 })
        .eq('tienda_terminal_codigo', tienda)
        .eq('numero', d.pedido_numero)
        .eq('linea', linea)
      if (e2) return setError(e2.message)
    }
    try {
      await recalcularTotalesPedido(tienda, d.pedido_numero)
    } catch (e) {
      return setError(e instanceof Error ? e.message : 'No se han podido recalcular los totales del pedido.')
    }
    const ahora = new Date().toISOString()
    await supabase.rpc('fn_correo_ajustes_aplicados', { p_id: d.id })
    setDocs((ds) => (ds ?? []).map((x) => (x.id === d.id ? { ...x, ajustes_aplicados_en: ahora } : x)))
  }

  /** Propuesta de un pedido del ERP (Rober, 6/12/2026): pasa al pedido lo decidido en cada diferencia (precios, cantidades,
   *  líneas que no van), lo deja aceptado («confirmado») y pone su Excel en la cola de Gemma, sin descargarlo. */
  async function aceptarPedido(d: Doc) {
    if (d.pedido_origen !== 'ERP' || d.pedido_numero == null) return
    if (!window.confirm(`¿Aceptar el pedido ${d.pedido_numero} con estas decisiones? Se cambian sus precios y cantidades, queda aceptado y su Excel va a la cola de Gemma para subirlo a GeminisWin.`)) return
    setError(null)
    setHecho(null)
    setAceptando(d.id)
    try {
      const { data, error: e } = await supabase.rpc('fn_compras_propuesta_aceptar', { p_documento: d.id })
      if (e) return setError(e.message)
      const r = data as { tienda: string; numero: number; cambiadas: number; quitadas: number; reclamadas: number }
      try {
        await recalcularTotalesPedido(r.tienda, r.numero)
      } catch (e2) {
        return setError(`Pedido aceptado, pero no se han podido recalcular sus totales (ábrelo y guárdalo): ${e2 instanceof Error ? e2.message : ''}`)
      }
      const ahora = new Date().toISOString()
      setDocs((ds) => (ds ?? []).map((x) => (x.id === d.id ? { ...x, propuesta_aplicada_en: ahora, ajustes_aplicados_en: x.ajustes_aplicados_en ?? ahora, estado: 'revisado' } : x)))
      const cola = await descargarExcelGw(r.tienda, r.numero, { descargar: false })
      setHecho(
        `Pedido ${r.numero} aceptado: ${r.cambiadas} línea(s) cambiada(s), ${r.quitadas} quitada(s)` +
          (r.reclamadas ? `, ${r.reclamadas} reclamada(s) (quedan como se pidieron)` : '') +
          `. ${cola ?? 'Excel en la cola de Gemma.'}`,
      )
    } finally {
      setAceptando(null)
    }
  }

  /** Excel de importación de GeminisWin con el pedido tal como queda tras las decisiones de cada diferencia. */
  async function exportar(d: Doc) {
    if (d.pedido_numero == null || !d.pedido_origen || !d.comprobacion) return
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_correo_pedido_excel_gw', {
      p_origen: d.pedido_origen,
      p_tienda: d.pedido_tienda ?? '',
      p_numero: d.pedido_numero,
    })
    if (e) return setError(e.message)
    const ped = data as (PedidoExcelGw & { lineas: (PedidoExcelGw['lineas'][number] & { n: number })[] }) | null
    if (!ped?.lineas?.length) return setError('No encuentro las líneas del pedido.')
    const c = d.comprobacion
    const dec = d.decisiones ?? {}
    const lineas: PedidoExcelGw['lineas'] = []
    for (const l of ped.lineas) {
      const de = (t: string) => dec[`${t}:${l.n}`]
      const tipos = ['faltan', 'menos', 'mas', 'precio']
      if (tipos.some((t) => de(t) === 'excluir')) continue
      let unidades = Number(l.unidades) || 0
      let precio = Number(l.precio) || 0
      let descuento = Number(l.descuento) || 0
      // El descuento que trae el documento va siempre al Excel (el precio de la copia de GeminisWin es el de tarifa).
      const dl = c.dto_lineas?.[String(l.n)]
      if (dl) descuento = dl[1]
      let fuera = false
      if (de('faltan') === 'aceptar') fuera = true
      const m = c.menos.find((x) => x.n === l.n) ?? c.mas.find((x) => x.n === l.n)
      const tm = c.menos.some((x) => x.n === l.n) ? 'menos' : 'mas'
      if (m && de(tm) === 'aceptar' && m.servido != null) unidades = m.servido
      const p = c.precio.find((x) => x.n === l.n)
      if (p && de('precio') === 'aceptar' && p.precio_documento != null) {
        precio = p.precio_bruto_documento ?? p.precio_documento
        descuento = p.precio_bruto_documento != null ? (p.descuento_documento ?? 0) : 0
      }
      // Variación pequeña (no es incidencia): el Excel sale con el precio del documento.
      const aj = c.ajustes?.find((x) => x.n === l.n)
      if (aj && !p) {
        precio = aj.precio_bruto_documento ?? aj.precio_documento
        descuento = aj.precio_bruto_documento != null ? (aj.descuento_documento ?? 0) : 0
      }
      if (fuera || unidades <= 0) continue
      const ud = l.uds_caja ?? 0
      const cajas = ud > 1 && unidades % ud === 0 ? unidades / ud : null
      lineas.push({
        ...l,
        unidades,
        precio,
        descuento,
        cajas,
        uds_caja: cajas == null ? null : ud,
        importe: Math.round(unidades * precio * (1 - descuento / 100) * 100) / 100,
      })
    }
    if (!lineas.length) return setError('Con esas decisiones no queda ninguna línea en el pedido.')
    const fallo = await descargarExcelDePedido({ ...ped, lineas })
    if (fallo) setError(fallo)
  }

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
  async function marcar(d: Doc, estado: 'nuevo' | 'revisado' | 'descartado') {
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', {
      p_id: d.id,
      p_estado: estado,
    })
    if (e) return setError(e.message)
    setDocs((l) => (l ?? []).map((x) => (x.id === d.id ? { ...x, estado } : x)))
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
          onClick={() => setSubir(true)}
          className="flex h-8 items-center gap-1 rounded-full bg-[#5b2a86] px-3 text-[13px] font-semibold text-white hover:bg-[#4a2270]"
          title="Para las tarifas que no llegan por correo (descargadas de la web del proveedor…)"
        >
          <Upload size={14} /> Subir tarifa
        </button>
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
      {subir && (
        <SubirTarifa
          onClose={() => setSubir(false)}
          onSubida={() => {
            setSubir(false)
            setFiltro('tarifa')
            void cargar()
          }}
        />
      )}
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
                  {d.error && <div className="text-[12px] font-semibold text-[#c42b1c]">{d.error}</div>}
                  {d.comprobacion && (
                    <DetalleComprobacion
                      c={d.comprobacion}
                      diferencias={d.diferencias ?? 0}
                      tipo={d.tipo}
                      decisiones={d.decisiones ?? {}}
                      onDecidir={(clave, valor) => void decidir(d, clave, valor)}
                      onExportar={d.pedido_numero != null && !(d.tipo === 'propuesta' && d.pedido_origen === 'ERP') ? () => void exportar(d) : undefined}
                      onAceptar={d.tipo === 'propuesta' && d.pedido_origen === 'ERP' && d.pedido_numero != null && !d.propuesta_aplicada_en ? () => void aceptarPedido(d) : undefined}
                      aceptando={aceptando === d.id}
                      aceptada={d.propuesta_aplicada_en ? `${fechaHora(d.propuesta_aplicada_en)}${d.propuesta_aplicada_por ? ` por ${d.propuesta_aplicada_por}` : ''}` : null}
                      onGemma={d.propuesta_aplicada_en && d.pedido_numero != null ? () => void descargarExcelGw(d.pedido_tienda ?? '', d.pedido_numero!, { descargar: false }).then((m) => setHecho(m ?? 'Excel en la cola de Gemma.')) : undefined}
                      onAplicar={d.pedido_origen === 'ERP' && !d.ajustes_aplicados_en ? () => void aplicarAlPedido(d) : undefined}
                      aplicados={d.ajustes_aplicados_en}
                    />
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
                    </>
                  ) : (
                    <span className="text-[#7a849c]">Sin pedido emparejado</span>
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

/** La última comprobación de la factura o albarán contra su pedido: lo que falta, cambia o sobra. En cada diferencia
 *  se elige qué hacer (reclamar, aceptar lo del proveedor o excluir la línea) y se exporta el pedido para GeminisWin. */
function DetalleComprobacion({
  c,
  diferencias,
  tipo,
  decisiones,
  onDecidir,
  onExportar,
  onAplicar,
  aplicados,
  onAceptar,
  aceptando,
  aceptada,
  onGemma,
}: {
  c: Comprobacion
  diferencias: number
  tipo: string
  decisiones: Record<string, Decision>
  onDecidir: (clave: string, valor: Decision | '') => void
  onExportar?: () => void
  onAplicar?: () => void
  aplicados?: string | null
  onAceptar?: () => void
  aceptando?: boolean
  aceptada?: string | null
  onGemma?: () => void
}) {
  const doc = tipo === 'albaran' ? 'el albarán' : tipo === 'propuesta' ? 'la propuesta' : 'la factura'
  const exportar = onExportar && (
    <button
      type="button"
      onClick={onExportar}
      className="mt-1 flex h-8 items-center gap-1 self-start rounded-full bg-[#1A5C1A] px-3 text-[13px] font-semibold text-white hover:bg-[#144a14]"
      title="Descarga el pedido en la plantilla de Excel de GeminisWin, con lo que has decidido en cada línea"
    >
      <Download size={14} /> Exportar a Excel (GeminisWin)
    </button>
  )
  // Propuesta de un pedido del ERP: «Aceptar el pedido» pasa las decisiones al pedido y manda el Excel a Gemma.
  const aceptar = (onAceptar || aceptada) && (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {onAceptar && (
        <button
          type="button"
          onClick={onAceptar}
          disabled={aceptando}
          className="flex h-8 items-center gap-1 rounded-full bg-[#1A5C1A] px-3 text-[13px] font-semibold text-white hover:bg-[#144a14] disabled:opacity-50"
          title="Pasa al pedido del ERP lo decidido en cada diferencia, lo deja aceptado y pone su Excel en la cola de Gemma para subirlo a GeminisWin"
        >
          <Check size={14} /> {aceptando ? 'Aceptando…' : 'Aceptar el pedido y mandarlo a Gemma'}
        </button>
      )}
      {aceptada && (
        <>
          <span className="text-[13px] font-semibold text-[#185a18]">✓ Pedido aceptado el {aceptada}. Su Excel está en la cola de Gemma.</span>
          {onGemma && (
            <button type="button" onClick={onGemma} className="h-8 rounded-full border border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
              title="Vuelve a preparar el Excel del pedido tal como está ahora y lo deja en la cola de Gemma (sustituye al anterior si aún no se ha subido)">
              Volver a mandar a Gemma
            </button>
          )}
        </>
      )}
    </div>
  )
  if (!diferencias)
    return (
      <div className="flex flex-col">
        <div className="mt-1 text-[13px] font-semibold text-[#185a18]">
          ✓ Cuadra con el pedido: las {c.lineas_pedido} líneas vienen completas en {doc}.
        </div>
        {exportar}
        {aceptar}
      </div>
    )
  const art = (l: LineaDif) => `${l.descripcion}${l.referencia ? ` (ref. ${l.referencia})` : ''}`
  const pr = (v: number | undefined) =>
    (v ?? 0).toLocaleString('de-DE', {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    })
  const n = (v: number | undefined) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })
  const elegir = (t: string, l: LineaDif) => {
    const clave = `${t}:${l.n}`
    return (
      <select
        value={decisiones[clave] ?? ''}
        onChange={(e) => onDecidir(clave, e.target.value as Decision | '')}
        className="ml-2 h-7 rounded-md border border-[#d5b0ab] bg-white px-1.5 text-[12px] font-semibold text-[#3b4660]"
        aria-label="Qué hacer con esta línea"
      >
        <option value="">Sin decidir</option>
        <option value="reclamar">A. Reclamar al proveedor</option>
        <option value="aceptar">B. Aceptar propuesta</option>
        <option value="excluir">C. Excluir línea</option>
      </select>
    )
  }
  const decididas = Object.keys(decisiones).length
  const nAjustes = c.ajustes?.length ?? 0
  return (
    <details className="mt-1 rounded-lg border border-[#f3b4ad] bg-[#fdeceb] px-3 py-1.5 text-[13px] text-[#8a1c12]" open={diferencias <= 4}>
      <summary className="cursor-pointer font-bold">
        ⚠ {diferencias} {diferencias === 1 ? 'diferencia' : 'diferencias'} con el pedido
        {c.faltan.length ? ` · faltan ${c.faltan.length}` : ''}
        {c.menos.length ? ` · ${c.menos.length} con menos cantidad` : ''}
        {c.precio.length ? ` · ${c.precio.length} de precio` : ''}
        {decididas ? ` · ${decididas} decididas` : ''}
      </summary>
      <ul className="mt-1 list-none pl-0">
        {c.faltan.map((l) => (
          <li key={`f${l.n}`} className="py-0.5">
            <b>Falta:</b> {art(l)}, pedidas {n(l.pedido)}
            {elegir('faltan', l)}
          </li>
        ))}
        {c.menos.map((l) => (
          <li key={`m${l.n}`} className="py-0.5">
            <b>Menos:</b> {art(l)}, pedidas {n(l.pedido)} y vienen {n(l.servido)}
            {elegir('menos', l)}
          </li>
        ))}
        {c.mas.map((l) => (
          <li key={`x${l.n}`} className="py-0.5">
            <b>Más:</b> {art(l)}, pedidas {n(l.pedido)} y vienen {n(l.servido)}
            {elegir('mas', l)}
          </li>
        ))}
        {c.precio.map((l) => (
          <li key={`p${l.n}`} className="py-0.5">
            <b>Precio:</b> {art(l)}, en el pedido {pr(l.precio_pedido)} € y en {doc} {pr(l.precio_documento)} €{(l.descuento_documento ?? 0) > 0 ? ` (dto. ${n(l.descuento_documento)} %)` : ''}{' '}
            {(l.precio_documento ?? 0) < (l.precio_pedido ?? 0) ? '(más barato)' : '(más caro)'}
            {elegir('precio', l)}
          </li>
        ))}
        {c.anadidos.map((l, i) => (
          <li key={`a${i}`} className="py-0.5">
            <b>No estaba en el pedido:</b> {l.descripcion}
            {l.cantidad != null ? `, ${n(l.cantidad)} uds.` : ''} <span className="text-[12px]">(no entra en el Excel; da de alta o añádela a mano)</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[12px] text-[#6b3a35]">
        {nAjustes > 0 && (
          <>
            {nAjustes} {nAjustes === 1 ? 'línea tiene' : 'líneas tienen'} una pequeña variación de precio dentro del margen: en el Excel salen con el precio del documento.{' '}
          </>
        )}
      {nAjustes > 0 && onAplicar && (
        <button
          type="button"
          onClick={onAplicar}
          className="mt-1 mr-2 flex h-8 items-center gap-1 self-start rounded-full border border-[#1d3a8a] px-3 text-[13px] font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
          title="Cambia en el pedido del ERP el precio de esas líneas por el de la propuesta y recalcula sus totales"
        >
          Pasar los precios nuevos al pedido del ERP
        </button>
      )}
      {nAjustes > 0 && aplicados && <p className="mt-1 text-[12px] font-semibold text-[#185a18]">✓ Precios nuevos ya pasados al pedido del ERP.</p>}
        En el Excel: <b>Sin decidir</b> y <b>Reclamar</b> dejan la línea como se pidió; <b>Aceptar</b> usa la cantidad o el precio del documento
        (si falta, la línea sale); <b>Excluir</b> la quita.
        {onAceptar && <> Para aceptar el pedido tienen que estar todas decididas.</>}
      </p>
      {exportar}
      {aceptar}
    </details>
  )
}

/** «Subir tarifa» (28/11/2026): las tarifas que no llegan por correo. Queda igual que las de E-milio: en el ERP, con su
 *  nombre ordenado, y el programa del PC la copia a la carpeta de red «Tarifas proveedores». */
function SubirTarifa({ onClose, onSubida }: { onClose: () => void; onSubida: () => void }) {
  const [proveedores, setProveedores] = useState<{ codigo: string; nombre: string }[]>([])
  const [texto, setTexto] = useState('')
  const [fichero, setFichero] = useState<File | null>(null)
  const [fechaTarifa, setFechaTarifa] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void supabase
      .from('proveedor')
      .select('codigo, nombre')
      .order('nombre')
      .limit(2000)
      .then(({ data }) =>
        setProveedores(((data ?? []) as { codigo: string; nombre: string | null }[]).map((p) => ({ codigo: p.codigo, nombre: p.nombre ?? '' }))),
      )
  }, [])

  // «00123 · NOMBRE» de la lista, o el código tal cual.
  const proveedor = useMemo(() => {
    const t = texto.trim()
    if (!t) return null
    const cod = t.split(' · ')[0].trim()
    return proveedores.find((p) => p.codigo === cod) ?? proveedores.find((p) => p.nombre.toLowerCase() === t.toLowerCase()) ?? null
  }, [texto, proveedores])

  async function enviar() {
    setError(null)
    if (!proveedor) return setError('Elige el proveedor de la lista.')
    if (!fichero) return setError('Elige el fichero de la tarifa.')
    if (!/\.(pdf|xlsx|xlsm|xls|csv|ods)$/i.test(fichero.name)) return setError('La tarifa tiene que ser PDF, Excel, CSV u ODS.')
    if (fichero.size > 25_000_000) return setError('El fichero pesa más de 25 MB: divídelo en varios o guárdalo como CSV.')
    setEnviando(true)
    const ext = (fichero.name.match(/\.([A-Za-z0-9]{2,5})$/)?.[1] ?? 'bin').toLowerCase()
    const ruta = `tarifas/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`
    const sube = await supabase.storage.from('correo_proveedores').upload(ruta, fichero, {
      contentType: fichero.type || 'application/octet-stream',
    })
    if (sube.error) {
      setEnviando(false)
      return setError(`No se ha podido subir el fichero: ${sube.error.message}`)
    }
    const { error: e } = await supabase.rpc('fn_correo_tarifa_subir', {
      p_archivo: ruta,
      p_nombre: fichero.name,
      p_proveedor: proveedor.codigo,
      p_fecha: fechaTarifa || null,
      p_tamano: fichero.size,
    })
    setEnviando(false)
    if (e) return setError(e.message)
    onSubida()
  }

  return (
    <div className="fixed inset-0 z-[400] flex items-start justify-center bg-black/25 pt-24" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-label="Subir tarifa" className="flex w-[520px] max-w-[95vw] flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl">
        <h2 className="text-[17px] font-bold">Subir tarifa de proveedor</h2>
        <p className="text-[13px] text-[#5b6680]">
          Para las tarifas que no llegan por correo. Se guarda en el ERP y se copia a la carpeta de tarifas en red como las que coge E-milio. Si es Excel o CSV, E-milio carga sus precios en el ERP (desactivada).
        </p>
        <label className="flex flex-col gap-1 text-[14px] font-semibold">
          Proveedor
          <input
            list="tarifa-proveedores"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe el nombre o el código"
            className="h-9 rounded-lg border border-[#d5dcec] px-2 font-normal"
            autoFocus
          />
          <datalist id="tarifa-proveedores">
            {proveedores.map((p) => (
              <option key={p.codigo} value={`${p.codigo} · ${p.nombre}`} />
            ))}
          </datalist>
          {texto && !proveedor && <span className="text-[12px] font-normal text-[#a3123f]">Elige uno de la lista.</span>}
        </label>
        <label className="flex flex-col gap-1 text-[14px] font-semibold">
          Fichero (PDF, Excel o CSV)
          <input type="file" accept=".pdf,.xlsx,.xlsm,.xls,.csv,.ods" onChange={(e) => setFichero(e.target.files?.[0] ?? null)} className="font-normal" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] font-semibold">
          Fecha de la tarifa (si no, hoy)
          <input
            type="date"
            value={fechaTarifa}
            onChange={(e) => setFechaTarifa(e.target.value)}
            className="h-9 w-[180px] rounded-lg border border-[#d5dcec] px-2 font-normal"
          />
        </label>
        {error && <p className="text-[13px] font-bold text-[#c42b1c]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 rounded-full border border-[#d5dcec] px-4 text-[14px] font-semibold hover:bg-[#f1f5fd]">
            Cancelar
          </button>
          <button
            type="button"
            disabled={enviando}
            onClick={() => void enviar()}
            className="flex h-9 items-center gap-1 rounded-full bg-[#5b2a86] px-4 text-[14px] font-semibold text-white hover:bg-[#4a2270] disabled:opacity-50"
          >
            <Upload size={15} /> {enviando ? 'Subiendo…' : 'Subir'}
          </button>
        </div>
      </div>
    </div>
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
