// Gestor de Pedidos 2.0 → Importar pedido, 4/12/2026 (migración 20261204d_compras_importar_pedido.sql).
//
// Rober: «en el caso de que nos llegara un pedido que no estuviese metido en compras… lo estamos haciendo desde otra aplicación
// externa que nos pasa los PDFs a Excel, y ese Excel lo subimos a Gemini. Pero no tiene la opción esa del desglose». «Sí, que cree
// el pedido en el ERP».
//  · PDF: el lector de «PDF a Excel» con los perfiles homologados (lectorPdf.ts); si no reconoce al proveedor, lo lee la IA
//    (expositor-imagen-ia, modo «pedido»). Foto: la IA. Excel: por columnas (también el de la app externa / el de GeminisWin).
//  · Vista previa: qué artículo nuestro casa con cada línea (por referencia del proveedor o EAN) y cuáles son expositores.
//  · «Crear pedido»: fn_compras_importar_pedido. Lo que no está dado de alta se guarda aparte y sale en amarillo en el Excel.
//  · El Excel para GeminisWin se descarga como siempre (con los expositores desglosados).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { leerConLector, lineasDelPdf } from '../../../lib/lectorPdf'
import { leerFacturaIntegral, type FacturaLeida } from '../../../lib/lectorFacturaIntegral'
import { descargarExcelSinDesglose, leerExcelConLibreria } from '../../../lib/excelGeminiswin'
import { avisarDocumentos } from './documentosAtendidos'
import { useRevisarGemma } from './RevisarParaGemma'
import { aBase64, esImagen, esPdf, fotoReducida } from './Expositores'

const TIENDA = '01'

interface Prov { codigo: string; nombre: string; nif: string | null }
interface LineaImp { ref: string | null; ean: string | null; descripcion: string | null; cantidad: number; precio: number | null; descuento: number | null; canon?: number }
interface Casada { n: number; articulo: string | null; descripcion: string | null; expositor: string | null; tipo?: string }
interface Lectura { lineas: LineaImp[]; origen: string; proveedor?: string | null; cif?: string | null; nombre?: string | null; total?: number | null; factura?: FacturaLeida
  /** Líneas del documento sin referencia ni código de barras (el canon LPI…): no entran en el pedido, pero sí en su total. */
  sinRef?: { descripcion: string; importe: number }[] }
interface Creado { tienda: string; numero: number; lineas: number; sin_alta: { ref: string | null }[]; total: number; nota?: string }
interface CreadoFactura { ok: boolean; repetida?: boolean; descuadre?: boolean; mensaje?: string; tienda?: string; numero?: number; lineas?: number; sobrepedidos?: number; nuevos?: number; gastos?: number; total?: number; avisos?: { ref?: string; aviso: string }[] }
// CIF de Integral Informática (mandatelo.com): dato público que va impreso en su factura; sirve para elegir al proveedor.
const CIF_INTEGRAL = 'B76539642'

const nif = (v: string | null | undefined) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const eur = (n: number | null | undefined) => (n == null ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' €')
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

/** «1.234,50» / «1234.5» / «12,5%» → número. */
function num(v: unknown): number | null {
  let s = String(v ?? '').replace(/[€%\s]/g, '')
  if (!s) return null
  if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.')
  else s = s.replace(/,/g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
/** Varios descuentos en cascada → el equivalente. */
const ES_CANON = /^\s*CANON\s*(DIGITAL|LPI|L\.P\.I)/i
const dtoTotal = (...ds: number[]) => Math.round((1 - ds.reduce((k, d) => k * (1 - (Number(d) || 0) / 100), 1)) * 10000) / 100

/** Excel por columnas: busca la fila de títulos (cantidad y referencia o EAN) y lee debajo hasta que se acaban las líneas. */
function leerExcelPedido(filas: string[][]): Lectura | null {
  const t = (c: string) => sinTildes(String(c ?? '')).trim()
  // GeminisWin / app de Importación: «PROVEEDOR;» con el código al lado.
  let proveedor: string | null = null
  for (const f of filas.slice(0, 15)) {
    const i = f.findIndex((c) => /^PROVEEDOR;?$/.test(t(c)))
    if (i >= 0 && f[i + 1]) proveedor = String(f[i + 1]).trim()
  }
  for (let h = 0; h < Math.min(filas.length, 40); h++) {
    const cab = filas[h].map(t)
    const col = (re: RegExp, no?: RegExp) => cab.findIndex((c) => re.test(c) && !(no && no.test(c)))
    const ean = col(/EAN|I\.?S\.?B\.?N|BARRAS/)
    let ref = col(/REF|RFE?CIA|CODIGO|^COD|^ARTICULO$/, /EAN|I\.?S\.?B\.?N|BARRAS|FAMILIA/)
    // El Excel del ERP para GeminisWin lleva vacía la celda de la referencia en los títulos (GeminisWin la tomaba por una
    // línea); su rótulo está en la fila de encima («Rfecia. Compra»).
    if (ref < 0 && h > 0) ref = filas[h - 1].map(t).findIndex((c) => /RFE?CIA/.test(c))
    const cant = col(/CANT|UDES|UNIDADES|^UDS\.?$|^UD\.?$/, /CAJA/)
    if (cant < 0 || (ref < 0 && ean < 0)) continue
    const desc = col(/DESCRIP|CONCEPTO|DENOMINA/)
    const precio = col(/PRECIO|P\.?\s*UNIT|TARIFA|PVD/, /TOTAL/)
    const dtos = cab.map((c, i) => (/^D(C)?TO|DESCUENTO|^%/.test(c) ? i : -1)).filter((i) => i >= 0)
    const lineas: LineaImp[] = []
    for (const f of filas.slice(h + 1)) {
      const r = ref >= 0 ? String(f[ref] ?? '').trim() : ''
      const e = ean >= 0 ? String(f[ean] ?? '').replace(/\D/g, '') : ''
      const c = num(f[cant])
      if (!r && !e) {
        if (lineas.length && f.some((x) => /TOTAL/i.test(String(x)))) break
        continue
      }
      if (!c || c <= 0) continue
      lineas.push({
        ref: r || null, ean: e || null, descripcion: desc >= 0 ? String(f[desc] ?? '').trim() || null : null, cantidad: c,
        precio: precio >= 0 ? num(f[precio]) : null, descuento: dtos.length ? dtoTotal(...dtos.map((i) => num(f[i]) ?? 0)) : null,
      })
    }
    if (lineas.length) return { lineas, origen: 'Excel', proveedor }
  }
  return null
}

async function leerConIaPedido(f: File): Promise<Lectura> {
  const pdf = esPdf(f)
  const { data, error } = await supabase.functions.invoke('expositor-imagen-ia', {
    body: { modo: 'pedido', archivo: f.name, tipo: pdf ? 'application/pdf' : 'image/jpeg', base64: pdf ? await aBase64(f) : await fotoReducida(f) },
  })
  if (error) throw new Error(error.message)
  if (!data?.ok) throw new Error(data?.error ?? 'La IA no ha contestado.')
  const p = data.pedido as { proveedor: string | null; cif: string | null; lineas: LineaImp[] }
  return { lineas: p.lineas, origen: 'IA (revísalo)', cif: p.cif, nombre: p.proveedor }
}

async function leerDocumento(f: File): Promise<Lectura> {
  if (esPdf(f)) {
    // Factura de Integral Informática: lector propio, que además da el IGIC, el PVP recomendado, la base y el total.
    try {
      const fac = leerFacturaIntegral(await lineasDelPdf(f))
      if (fac) {
        return {
          origen: 'lector de la factura de Integral Informática', cif: CIF_INTEGRAL, total: fac.total, factura: fac,
          lineas: fac.lineas.map((x) => ({ ref: x.ref, ean: x.ean, descripcion: x.descripcion, cantidad: x.cantidad, precio: x.precio, descuento: dtoTotal(x.dto1, x.dto2) })),
        }
      }
    } catch {
      // sin lector propio: sigue con el de siempre
    }
    try {
      const l = await leerConLector(f)
      if (l.perfil && l.filas.length) {
        return {
          origen: `lector «${l.perfil.nombre}»${l.perfil.baja_confianza ? ' (revísalo)' : ''}`, nombre: l.perfil.nombre, total: l.total,
          sinRef: l.filas.filter((x) => !(x.codigo || x.ean) && x.cantidad > 0).map((x) => ({
            descripcion: x.descripcion?.trim() || 'línea sin referencia',
            importe: x.cantidad * (x.precioUnitario || 0) * (1 - dtoTotal(x.dto1, x.dto2, x.dto3, x.dto4) / 100),
          })),
          lineas: l.filas.filter((x) => (x.codigo || x.ean) && x.cantidad > 0).map((x) => ({
            ref: x.codigo?.trim() || null, ean: (x.ean ?? '').replace(/\D/g, '') || null, descripcion: x.descripcion?.trim() || null,
            cantidad: x.cantidad, precio: x.precioUnitario || null, descuento: dtoTotal(x.dto1, x.dto2, x.dto3, x.dto4),
          })),
        }
      }
    } catch {
      // sin lector: lo lee la IA
    }
    return leerConIaPedido(f)
  }
  if (esImagen(f)) return leerConIaPedido(f)
  const l = leerExcelPedido(await leerExcelConLibreria(f))
  if (!l) throw new Error('no encuentro las columnas (referencia o EAN, y cantidad).')
  return l
}

/** Proveedor del documento: código (Excel de GeminisWin), CIF (IA) o nombre (perfil del lector). */
function adivinarProveedor(l: Lectura, provs: Prov[]): string {
  if (l.proveedor && provs.some((p) => p.codigo === l.proveedor)) return l.proveedor
  if (l.cif) {
    const p = provs.find((x) => nif(x.nif) === nif(l.cif))
    if (p) return p.codigo
  }
  if (l.nombre) {
    const palabras = sinTildes(l.nombre).split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 && !/^(S\.?L|SA|SLU|DE|LOS|LAS|DEL)$/.test(w))
    const p = provs.find((x) => palabras.length && palabras.every((w) => sinTildes(x.nombre).includes(w))) ??
      provs.find((x) => palabras[0] && sinTildes(x.nombre).includes(palabras[0]))
    if (p) return p.codigo
  }
  return ''
}

/** Documento del correo de proveedores (factura o albarán sin pedido) del que se quiere crear el pedido (Rober, 29/12/2026). */
export interface DocumentoCorreo { id: number; archivo: string; nombre: string; proveedor: string | null; estado: string; gemma: boolean }

export function ImportarPedido({ documento, onDocumentoHecho }: { documento?: DocumentoCorreo | null; onDocumentoHecho?: () => void } = {}) {
  const navigate = useNavigate()
  const [provs, setProvs] = useState<Prov[]>([])
  const [prov, setProv] = useState('')
  const [archivo, setArchivo] = useState('')
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [casadas, setCasadas] = useState<Casada[]>([])
  const [quitar, setQuitar] = useState<Set<number>>(new Set())
  const [leyendo, setLeyendo] = useState(false)
  const [creando, setCreando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [creado, setCreado] = useState<Creado | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const revision = useRevisarGemma(setAviso)
  const [encima, setEncima] = useState(false)
  const [conReglas, setConReglas] = useState<Set<string>>(new Set())
  const [regalos, setRegalos] = useState(false)
  // El documento del correo que se está convirtiendo en pedido (se enlaza con el pedido al crearlo).
  const [delCorreo, setDelCorreo] = useState<DocumentoCorreo | null>(null)

  useEffect(() => {
    supabase.from('proveedor').select('codigo, nombre, nif').order('nombre').limit(2000).then(({ data }) => setProvs((data ?? []) as Prov[]))
    // Proveedores cuyo pedido se crea desde la factura, con reglas propias (hoy, Integral Informática).
    supabase.from('compra_proveedor_factura_pedido').select('proveedor_codigo').eq('activo', true)
      .then(({ data }) => setConReglas(new Set((data ?? []).map((x) => String((x as { proveedor_codigo: string }).proveedor_codigo)))))
  }, [])

  // Factura de un proveedor con reglas propias: el pedido se crea con ellas y no con la importación de siempre.
  const factura = lectura?.factura && conReglas.has(prov) ? lectura.factura : null

  // Vista previa: cada vez que cambian las líneas o el proveedor.
  useEffect(() => {
    if (!lectura || !prov) return setCasadas([])
    if (lectura.factura && conReglas.has(prov)) {
      void supabase.rpc('fn_compras_factura_casar', { p_proveedor: prov, p_lineas: lectura.factura.lineas })
        .then(({ data }) => setCasadas(((data ?? []) as Casada[]).map((c) => ({ ...c, expositor: null }))))
      return
    }
    void supabase.rpc('fn_compras_importar_casar', { p_proveedor: prov, p_lineas: lectura.lineas }).then(({ data }) => setCasadas((data ?? []) as Casada[]))
  }, [lectura, prov, conReglas])

  // El canon digital no es una línea (Rober, 29/12/2026): su importe pasa a la casilla «Canon» del artículo de encima.
  const elegidas = useMemo(() => {
    const res: LineaImp[] = []
    ;(lectura?.lineas ?? []).forEach((l, i) => {
      if (quitar.has(i)) return
      const anterior = res[res.length - 1]
      if (ES_CANON.test(l.descripcion ?? '') || ES_CANON.test(l.ref ?? '')) {
        if (anterior && anterior.cantidad > 0) {
          const imp = l.cantidad * (l.precio ?? 0) * (1 - (l.descuento ?? 0) / 100)
          anterior.canon = Math.round(((anterior.canon ?? 0) + imp / anterior.cantidad) * 1000) / 1000
          return
        }
      }
      res.push({ ...l })
    })
    return res
  }, [lectura, quitar])
  const suma = elegidas.reduce((s, l) => s + l.cantidad * ((l.precio ?? 0) * (1 - (l.descuento ?? 0) / 100) + (l.canon ?? 0)), 0)
  const sinRef = lectura?.sinRef ?? []
  const sumaSinRef = sinRef.reduce((s, x) => s + x.importe, 0)
  const sinAlta = casadas.filter((c, i) => !c.articulo && !quitar.has(i) && (!factura || c.tipo === 'nuevo')).length

  async function subir(f: File | undefined) {
    if (!f) return
    setError(null)
    setCreado(null)
    setAviso(null)
    setLectura(null)
    setQuitar(new Set())
    setRegalos(false)
    setArchivo(f.name)
    if (f.size > 8_000_000) return setError('El fichero pesa demasiado (máximo 8 MB).')
    setLeyendo(true)
    try {
      const l = await leerDocumento(f)
      if (!l.lineas.length) throw new Error('no trae líneas de artículos.')
      setLectura(l)
      const p = adivinarProveedor(l, provs)
      if (p) setProv(p)
    } catch (e) {
      setError(`${f.name}: ${e instanceof Error ? e.message : 'no se pudo leer'}`)
    } finally {
      setLeyendo(false)
    }
  }

  // Llega desde «Correo de proveedores»: se baja su PDF y se lee como si se hubiera subido aquí (lector homologado; la
  // IA solo si no se reconoce al proveedor).
  useEffect(() => {
    if (!documento || !provs.length) return
    let vivo = true
    void (async () => {
      setDelCorreo(documento)
      setError(null)
      setLeyendo(true)
      const { data, error: e } = await supabase.storage.from('correo_proveedores').download(documento.archivo)
      if (!vivo) return
      if (e || !data) { setLeyendo(false); return setError(`No se ha podido abrir el documento del correo: ${e?.message ?? ''}`) }
      const tipo = /\.pdf$/i.test(documento.archivo) ? 'application/pdf' : data.type
      await subir(new File([data], documento.nombre || 'documento.pdf', { type: tipo }))
      // El proveedor ya lo sabe E-milio: manda sobre lo que se deduzca del PDF.
      if (vivo && documento.proveedor && provs.some((p) => p.codigo === documento.proveedor)) setProv(documento.proveedor)
      onDocumentoHecho?.()
    })()
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documento?.id, provs.length])

  /** Pedido creado desde un documento del correo: se enlaza el documento con él y, si se pidió, se abre el envío a Gemma. */
  // Con el pedido creado, el documento está atendido: sale de «Correo de proveedores» y de «Propuestas» (Rober, 30/12/2026).
  // Si el pedido queda sin mandar a Gemma, lo recuerda «Pedidos», no el correo.
  async function trasCrear(tienda: string, numero: number, yaExistia = false) {
    const d = delCorreo
    if (!d) return
    setDelCorreo(null)
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', { p_id: d.id, p_estado: 'revisado', p_pedido_origen: 'ERP', p_pedido_tienda: tienda, p_pedido_numero: numero })
    if (e) setError(`Pedido creado, pero no se ha podido enlazar con el documento del correo: ${e.message}`)
    // El proveedor a veces manda la misma factura en dos correos: la otra copia se enlaza con el mismo pedido.
    const { data: yo } = await supabase.from('correo_proveedor_documento').select('proveedor_codigo, tipo, documento_numero').eq('id', d.id).maybeSingle()
    if (yo?.proveedor_codigo && yo.documento_numero) {
      const { data: copias } = await supabase.from('correo_proveedor_documento').select('id, estado')
        .eq('proveedor_codigo', yo.proveedor_codigo).eq('tipo', yo.tipo).eq('documento_numero', yo.documento_numero).is('pedido_numero', null).neq('id', d.id).neq('estado', 'descartado')
      for (const c of (copias ?? []) as { id: number; estado: string }[]) {
        await supabase.rpc('fn_correo_proveedor_marcar', { p_id: c.id, p_estado: c.estado, p_pedido_origen: 'ERP', p_pedido_tienda: tienda, p_pedido_numero: numero })
      }
    }
    avisarDocumentos()
    if (d.gemma && !yaExistia) revision.abrir(tienda, numero)
  }

  /** Factura de un proveedor con reglas propias (Integral): sobrepedidos, precios de venta, portes y familias. */
  async function crearDesdeFactura(fac: FacturaLeida) {
    setCreando(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_compras_factura_a_pedido', { p_proveedor: prov, p_factura: fac, p_documento: null, p_tienda: TIENDA })
    if (e) { setCreando(false); return setError(e.message) }
    const r = data as CreadoFactura
    if (!r.ok) { setCreando(false); return setError(r.mensaje ?? 'No se ha creado el pedido.') }
    if (r.repetida) {
      setCreando(false)
      setCreado({ tienda: r.tienda!, numero: r.numero!, lineas: 0, sin_alta: [], total: 0, nota: 'Esa factura ya tenía su pedido: no se ha creado otro. Ábrelo desde aquí.' })
      setLectura(null)
      await trasCrear(r.tienda!, r.numero!, true)
      return
    }
    // Familias: todo lo de Integral / Mándatelo (sobrepedidos y nuevos) sale con la familia por defecto del proveedor (839101; sillas y mesas 839102).
    const avisos: string[] = (r.avisos ?? []).map((a) => (a.ref ? `${a.ref}: ${a.aviso}` : a.aviso))
    const fam = await supabase.rpc('fn_compras_precio_venta_familias', { p_tienda: r.tienda, p_numero: r.numero, p_familias: [] })
    if (fam.error) avisos.push(`No se pudieron poner las familias: ${fam.error.message}`)
    if (regalos && r.nuevos) {
      const g = await supabase.rpc('fn_compras_precio_venta_regalos', { p_tienda: r.tienda, p_numero: r.numero })
      if (g.error) avisos.push(`No se pudo poner la familia de regalos: ${g.error.message}`)
    }
    setCreando(false)
    const partes = [
      r.sobrepedidos ? `${r.sobrepedidos} sobrepedido(s): pon su familia en el pedido` : '',
      r.nuevos ? `${r.nuevos} artículo(s) nuevo(s) en la familia de ${regalos ? 'regalos promocionales' : '«solo Mándatelo»'}` : '',
      r.gastos ? `portes ${eur(r.gastos)}` : '', ...avisos,
    ].filter(Boolean)
    setCreado({ tienda: r.tienda!, numero: r.numero!, lineas: (r.lineas ?? 0) + (r.nuevos ?? 0), sin_alta: [], total: r.total ?? 0, nota: partes.join(' · ') })
    setLectura(null)
    await trasCrear(r.tienda!, r.numero!)
  }

  async function crear() {
    if (!prov || !elegidas.length) return
    if (factura) return crearDesdeFactura(factura)
    setCreando(true)
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_compras_importar_pedido', {
      p_proveedor: prov, p_lineas: elegidas, p_tienda: TIENDA, p_observaciones: `Importado de ${archivo}`.slice(0, 200),
    })
    setCreando(false)
    if (e) return setError(e.message)
    setCreado(data as Creado)
    setLectura(null)
    await trasCrear((data as Creado).tienda, (data as Creado).numero)
  }

  const nombreProv = provs.find((p) => p.codigo === prov)?.nombre

  /** El Excel de GeminisWin con lo leído, sin crear el pedido en el ERP (como hace «PDF a Excel»). */
  async function soloExcel() {
    setError(null)
    try {
      await descargarExcelSinDesglose({
        numero: 0, fecha: new Date().toLocaleDateString('es-ES'), proveedor: prov, proveedor_nombre: nombreProv ?? null, almacen: '04',
        lineas: elegidas.map((l) => ({
          ean: l.ean ?? '', marca: '', ref: l.ref ?? '', descripcion: l.descripcion ?? '', cajas: null, uds_caja: null, unidades: l.cantidad,
          precio: l.precio ?? 0, descuento: l.descuento ?? 0, igic: 0, familia: '',
          importe: l.cantidad * (l.precio ?? 0) * (1 - (l.descuento ?? 0) / 100),
        })),
      }, `${(nombreProv ?? prov ?? 'PROVEEDOR').replace(/[^\w ]+/g, '_')}_${archivo.replace(/\.[^.]+$/, '').replace(/[^\w ()-]+/g, '_')}.xls`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo preparar el Excel.')
    }
  }

  return (
    <section className="flex flex-col gap-4">
      {revision.modal}
      <div className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h2 className="text-[17px] font-bold">Importar un pedido del proveedor</h2>
        <p className="mb-3 text-[14px] text-[#5b6680]">
          Para los pedidos que no salen de Compras: sube el PDF, el Excel o una foto del pedido, albarán o factura. Se crea el pedido en el ERP y de su ficha sale el Excel para GeminisWin (o, si solo quieres el Excel sin crear el pedido, pulsa «Solo el Excel»),
          con los expositores desglosados y los artículos sin dar de alta en amarillo.
        </p>
        {/* Zona para arrastrar el archivo o pulsar y examinar (Rober, 6/12/2026). Toda la zona es el botón. */}
        <label
          onDragOver={(e) => { e.preventDefault(); if (!leyendo) setEncima(true) }}
          onDragEnter={(e) => { e.preventDefault(); if (!leyendo) setEncima(true) }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false) }}
          onDrop={(e) => { e.preventDefault(); setEncima(false); if (!leyendo) void subir(e.dataTransfer.files?.[0]) }}
          className={`mb-3 flex min-h-[132px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors focus-within:ring-2 focus-within:ring-[#1d3a8a] ${
            leyendo ? 'cursor-wait border-[#c5cde0] bg-[#f4f6fb]' : encima ? 'border-[#1d3a8a] bg-[#eef2fb]' : 'border-[#c5cde0] bg-[#fafbfe] hover:border-[#1d3a8a] hover:bg-[#f4f7fd]'
          }`}
        >
          <Upload size={26} aria-hidden className={encima ? 'text-[#1d3a8a]' : 'text-[#6b7894]'} />
          <span className="text-[15px] font-semibold text-[#1b2540]">
            {leyendo ? `Leyendo ${archivo}… (con la IA, hasta un minuto)` : encima ? 'Suéltalo aquí' : 'Arrastra aquí el PDF del pedido'}
          </span>
          {!leyendo && (
            <span className="text-[13px] text-[#5b6680]">
              o <span className="font-semibold text-[#1d3a8a] underline">pulsa para examinar</span> · también Excel o foto · máximo 8 MB
            </span>
          )}
          {archivo && !leyendo && <span className="text-[12px] text-[#7a849c]">Último: {archivo}</span>}
          <input type="file" accept=".pdf,.xlsx,.xls,.csv,.jpg,.jpeg,.png,.webp,application/pdf,image/*" className="sr-only" disabled={leyendo}
            onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <div className="flex flex-wrap items-end gap-3 text-[14px]">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">Proveedor</span>
            <select value={prov} onChange={(e) => setProv(e.target.value)} className="h-9 min-w-[280px] rounded-lg border border-[#d6deec] px-2">
              <option value="">— Elige el proveedor —</option>
              {provs.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre} ({p.codigo})</option>)}
            </select>
          </label>
        </div>
        {error && <p className="mt-2 text-[14px] font-bold text-[#c42b1c]">{error}</p>}
        {creado && (
          <div className="mt-3 rounded-xl border border-[#b7dfc0] bg-[#effaf1] p-3 text-[14px]">
            <p className="font-semibold">
              {creado.lineas ? `Pedido ${creado.numero} creado (${nombreProv ?? prov}): ${creado.lineas} línea(s), ${eur(creado.total)}` : `Pedido ${creado.numero} (${nombreProv ?? prov})`}
              {creado.sin_alta.length ? ` · ${creado.sin_alta.length} sin dar de alta (salen en amarillo en el Excel)` : ''}.
            </p>
            {creado.nota && <p className="mt-1 text-[13px] text-[#3d4763]">{creado.nota}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => revision.abrir(creado.tienda, creado.numero)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#127a12] px-4 font-semibold text-white hover:bg-[#0f650f]">
                <FileSpreadsheet size={14} aria-hidden /> Excel para GeminisWin
              </button>
              <button type="button" onClick={() => navigate(`/pedidos-proveedor/${encodeURIComponent(creado.tienda)}/${creado.numero}`)}
                className="h-8 rounded-full border border-[#1d3a8a] px-4 font-semibold text-[#1d3a8a] hover:bg-[#eef2fb]">
                Abrir el pedido
              </button>
            </div>
            {aviso && <p className="mt-2 text-[13px] text-[#8a5a00]">{aviso}</p>}
          </div>
        )}
      </div>

      {lectura && (
        <div className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[14px]">
              <b>{archivo}</b> · leído con {lectura.origen} · {elegidas.length} líneas · {eur(suma)}
              {factura && <span className="ml-1 text-[#5b6680]">sin IGIC (base de la factura {eur(factura.base)}, total {eur(factura.total)})</span>}
              {sinRef.length > 0 && <span className="ml-1 text-[#5b6680]">+ {sinRef.length} sin referencia que no entra{sinRef.length > 1 ? 'n' : ''} en el pedido ({sinRef.map((x) => x.descripcion.slice(0, 40)).join('; ')}: {eur(sumaSinRef)})</span>}
              {!factura && lectura.total != null && Math.abs(lectura.total - suma - (quitar.size ? 0 : sumaSinRef)) > 0.05 && (
                <span className="ml-2 font-semibold text-[#c42b1c]">el documento dice {eur(lectura.total)}: revisa</span>
              )}
              {prov && <span className="ml-2 text-[#5b6680]">· {sinAlta ? `${sinAlta} sin dar de alta` : 'todas dadas de alta'}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
            {!factura && (
              <button type="button" disabled={!elegidas.length} onClick={() => void soloExcel()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#127a12] px-4 text-[14px] font-semibold text-[#127a12] hover:bg-[#effaf1] disabled:opacity-50">
                <FileSpreadsheet size={14} aria-hidden /> Solo el Excel
              </button>
            )}
            <button type="button" disabled={!prov || !elegidas.length || creando} onClick={() => void crear()}
              className="h-9 rounded-full bg-[#1d3a8a] px-5 text-[14px] font-semibold text-white hover:bg-[#16306f] disabled:bg-[#c9d3e8]">
              {creando ? 'Creando…' : !prov ? 'Elige el proveedor' : factura ? 'Crear pedido con las reglas de Integral' : 'Crear pedido'}
            </button>
            </div>
          </div>
          {factura && (
            <div className="mb-3 rounded-xl border border-[#b9cdf5] bg-[#eef4ff] p-3 text-[13px] text-[#1b2540]">
              <p className="font-semibold">
                Factura {factura.numero}{factura.fecha ? ` del ${factura.fecha.split('-').reverse().join('/')}` : ''} de Integral Informática: el pedido se crea con sus reglas
                (sobrepedidos, precios de venta y portes).
              </p>
              <p className="mt-1 text-[#3d4763]">
                Se crea con todas las líneas de la factura (no se puede quitar ninguna: tienen que sumar su base). Si las líneas no suman la base, avisa y no crea nada.
                Si la factura ya tiene pedido, no se crea otro.
              </p>
              <label className="mt-2 flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={regalos} onChange={(e) => setRegalos(e.target.checked)} />
                Esta factura es solo de regalos promocionales (los artículos nuevos van a la familia de regalos y sí suben a la web)
              </label>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-[#5b6680]">
                <tr><th className="px-2 py-1"></th><th className="px-2">Referencia</th><th className="px-2">EAN</th><th className="px-2">Descripción del proveedor</th>
                  <th className="px-2 text-right">Uds</th><th className="px-2 text-right">Precio</th><th className="px-2 text-right">Dto</th>{factura && <><th className="px-2 text-right">IGIC</th><th className="px-2 text-right">PVP recom.</th></>}<th className="px-2">Nuestro artículo</th></tr>
              </thead>
              <tbody>
                {lectura.lineas.map((l, i) => {
                  const c = casadas[i]
                  const fuera = quitar.has(i)
                  return (
                    <tr key={i} className={`border-t border-[#eef1f7] ${fuera ? 'opacity-40 line-through' : ''}`}>
                      <td className="px-2 py-1">
                        {!factura && <input type="checkbox" checked={!fuera} aria-label={`Incluir ${l.ref ?? l.ean}`}
                          onChange={() => setQuitar((q) => { const n = new Set(q); if (n.has(i)) n.delete(i); else n.add(i); return n })} />}
                      </td>
                      <td className="px-2 font-mono">{l.ref}</td>
                      <td className="px-2 font-mono text-[12px]">{l.ean}</td>
                      <td className="px-2">{l.descripcion}</td>
                      <td className="px-2 text-right">{l.cantidad}</td>
                      <td className="px-2 text-right">{eur(l.precio)}</td>
                      <td className="px-2 text-right">{l.descuento ? `${l.descuento}%` : ''}</td>
                      {factura && <>
                        <td className="px-2 text-right">{factura.lineas[i]?.igic != null ? `${factura.lineas[i].igic}%` : ''}</td>
                        <td className="px-2 text-right">{eur(factura.lineas[i]?.pvpr)}</td>
                      </>}
                      <td className="px-2">
                        {!prov ? '' : !c ? '…' : factura && c.tipo === 'gasto' ? (
                          <span className="rounded bg-[#e8edf7] px-1.5 font-semibold text-[#3d4763]">portes: van a los gastos del pedido</span>
                        ) : factura && c.tipo === 'ignorada' ? (
                          <span className="text-[#7a849c]">no es un artículo: no entra</span>
                        ) : c.articulo ? (
                          <span>{c.articulo} · {c.descripcion}{factura && c.tipo === 'sobrepedido' && <span className="ml-1 rounded bg-[#e3ecff] px-1.5 text-[11px] font-semibold text-[#1d3a8a]">sobrepedido</span>}{c.expositor && <span className="ml-1 rounded bg-[#e6f4ea] px-1.5 text-[11px] font-semibold text-[#1b6b2f]">⤷ expositor, se desglosa</span>}</span>
                        ) : (
                          <span className="rounded bg-[#fff3c4] px-1.5 font-semibold text-[#8a5a00]">sin dar de alta{c.expositor ? ' · expositor' : ''}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
