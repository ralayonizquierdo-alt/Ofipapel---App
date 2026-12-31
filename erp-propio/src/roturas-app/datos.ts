// Datos de las pantallas de Roturas. Las pantallas vienen de la app «Devoluciones y Roturas» de Rober
// y aquí está lo que en aquella app hacía su servidor (Firebase): ahora todo va contra la base de
// datos del ERP, y siempre a través de las funciones fn_rotura_* (nadie escribe en las tablas).
// Se conservan los mismos nombres de función que en la app para que las pantallas sean las mismas.

import * as React from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { usePermisos } from '../lib/PermisosContext'
import { subirDocumentoRotura, enlaceDocumentoRotura } from '../lib/roturas'
import { generarPdfReclamacion } from '../pages/compras/roturas/reclamacionPdf'
import { emitirRefresco, alRefrescar } from './nav'
import {
  construirAsuntoReclamacion,
  construirAsuntoRoturaTransporte,
  construirCuerpoReclamacion,
  construirCuerpoRoturaTransporte,
} from './dominio/reclamacion-texto'
import type {
  Articulo,
  DocumentoAdjunto,
  DocumentoTipo,
  Empleado,
  EstadoExpediente,
  Expediente,
  HistorialEstadoExpediente,
  OrigenRotura,
  Proveedor,
  RolUsuario,
  Ubicacion,
} from './dominio/tipos'

const fallo = (e: { message?: string } | null | undefined, porDefecto = 'No se ha podido completar la operación.') =>
  new Error(e?.message || porDefecto)

// ------------------------------------------------------------------ Quién soy

export interface PerfilRoturas {
  id: string
  nombre: string
  rol: RolUsuario
  /** Puede decidir, reclamar y cuadrar (Compras y Gerencia). */
  compras: boolean
  /** Puede confirmar destrucciones (Almacén y Gerencia). */
  destruye: boolean
}

/**
 * El «rol» de la app sale de los permisos del ERP: quien tiene Compras y además destruye es Gerencia
 * (ve todo); quien solo tiene Compras, Compras; el resto, Almacén.
 */
export function usePerfil(): { cargando: boolean; perfil: PerfilRoturas | null } {
  const { session } = useAuth()
  const { tiene, cargando } = usePermisos()
  const [nombre, setNombre] = React.useState<{ id: string; nombre: string } | null>(null)
  const uid = session?.user.id ?? null
  React.useEffect(() => {
    if (!uid) return
    let vivo = true
    void supabase
      .from('empleado')
      .select('codigo, nombre')
      .eq('auth_user_id', uid)
      .maybeSingle()
      .then(({ data }) => {
        if (vivo) setNombre({ id: (data?.codigo as string) ?? '', nombre: (data?.nombre as string) ?? session?.user.email ?? '' })
      })
    return () => {
      vivo = false
    }
  }, [uid, session?.user.email])
  const compras = tiene('/gestor-roturas')
  const destruye = tiene('/roturas-destruccion')
  const entra = compras || destruye || tiene('/roturas-peticion')
  if (cargando || !nombre) return { cargando: true, perfil: null }
  if (!entra) return { cargando: false, perfil: null }
  const rol: RolUsuario = compras && destruye ? 'direccion' : compras ? 'compras' : 'almacen'
  return { cargando: false, perfil: { ...nombre, rol, compras, destruye } }
}

/** Carga datos al entrar y cada vez que una pantalla avisa de que algo ha cambiado. */
export function useCarga<T>(cargar: () => Promise<T>): { datos: T | null; error: string | null; cargando: boolean } {
  const [estado, setEstado] = React.useState<{ datos: T | null; error: string | null; cargando: boolean }>({ datos: null, error: null, cargando: true })
  const ref = React.useRef(cargar)
  ref.current = cargar
  React.useEffect(() => {
    let vivo = true
    const ir = () =>
      ref
        .current()
        .then((datos) => vivo && setEstado({ datos, error: null, cargando: false }))
        .catch((e: unknown) => vivo && setEstado((a) => ({ datos: a.datos, error: e instanceof Error ? e.message : 'No se han podido cargar los datos.', cargando: false })))
    void ir()
    const quitar = alRefrescar(() => void ir())
    return () => {
      vivo = false
      quitar()
    }
  }, [])
  return estado
}

// ------------------------------------------------------------------ Maestros

/** Las tiendas de donde puede venir una rotura (un botón cada una en la Petición de Abono). */
export const UBICACIONES_ORIGEN: Ubicacion[] = [
  { id: '01', nombre: 'Aliz 1', tipo: 'TIENDA', activo: true, createdAt: '', updatedAt: '' },
  { id: '02', nombre: 'Aliz 2', tipo: 'TIENDA', activo: true, createdAt: '', updatedAt: '' },
  { id: '04T', nombre: 'Ofipapel Tienda', tipo: 'TIENDA', activo: true, createdAt: '', updatedAt: '' },
]
/** Almacén lo tramita todo de forma centralizada en Ofipapel (almacén 04). */
export const UBICACION_ALMACEN: Ubicacion = { id: '04', nombre: 'Ofipapel', tipo: 'ALMACEN', activo: true, createdAt: '', updatedAt: '' }

let cacheProveedores: Promise<Proveedor[]> | null = null
export function listarProveedores(): Promise<Proveedor[]> {
  cacheProveedores ??= (async () => {
    const todos: Proveedor[] = []
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase.from('proveedor').select('codigo, nombre, email, activo').order('nombre').range(desde, desde + 999)
      if (error) throw fallo(error)
      for (const p of data ?? [])
        todos.push({ id: p.codigo as string, nombre: (p.nombre as string) ?? (p.codigo as string), email: (p.email as string) ?? null, activo: p.activo !== false, createdAt: '', updatedAt: '' })
      if (!data || data.length < 1000) break
    }
    return todos
  })().catch((e) => {
    cacheProveedores = null
    throw e
  })
  return cacheProveedores
}

let cacheEmpleados: Promise<Empleado[]> | null = null
function todosLosEmpleados(): Promise<Empleado[]> {
  cacheEmpleados ??= (async () => {
    const { data, error } = await supabase.from('empleado').select('codigo, nombre, activo').order('nombre')
    if (error) throw fallo(error)
    return (data ?? []).map((e) => ({ id: e.codigo as string, numeroEmpleado: e.codigo as string, nombre: (e.nombre as string) ?? (e.codigo as string), activo: e.activo !== false, createdAt: '', updatedAt: '' }))
  })().catch((e) => {
    cacheEmpleados = null
    throw e
  })
  return cacheEmpleados
}
export async function listarEmpleadosActivos(): Promise<Empleado[]> {
  return (await todosLosEmpleados()).filter((e) => e.activo)
}

/** Correos del proveedor para devoluciones (ficha del proveedor → Correos); si no hay, el de la ficha. */
export async function correoDevoluciones(proveedorId: string): Promise<string | null> {
  const { data } = await supabase.rpc('fn_proveedor_correo_para', { p_proveedor: proveedorId, p_uso: 'devoluciones' })
  if (typeof data === 'string' && data.trim()) return data
  return (await listarProveedores()).find((p) => p.id === proveedorId)?.email ?? null
}

// ------------------------------------------------------------------ Artículos

const ART = 'codigo_interno, descripcion, marca_codigo, proveedor_habitual_codigo, codigo_compra_habitual, precio_medio_compra, coste_neto, activo'
type FilaArticulo = {
  codigo_interno: string
  descripcion: string | null
  marca_codigo: string | null
  proveedor_habitual_codigo: string | null
  codigo_compra_habitual: string | null
  precio_medio_compra: number | null
  coste_neto: number | null
  activo: boolean | null
}

async function aArticulos(filas: FilaArticulo[]): Promise<Articulo[]> {
  const nombres = new Map((await listarProveedores()).map((p) => [p.id, p.nombre]))
  return filas.map((a) => ({
    id: a.codigo_interno,
    codigoInterno: a.codigo_interno,
    referencia: a.codigo_compra_habitual ?? '',
    descripcion: a.descripcion ?? a.codigo_interno,
    marca: a.marca_codigo,
    proveedorId: a.proveedor_habitual_codigo ?? '',
    proveedorNombre: a.proveedor_habitual_codigo ? (nombres.get(a.proveedor_habitual_codigo) ?? a.proveedor_habitual_codigo) : 'Sin proveedor habitual',
    costeUltimo: Number(a.precio_medio_compra) || Number(a.coste_neto) || null,
    activo: a.activo !== false,
    createdAt: '',
    updatedAt: '',
  }))
}

/** Primeros artículos, para que la lista no salga vacía antes de buscar. */
export async function listarArticulosActivos(): Promise<Articulo[]> {
  const { data, error } = await supabase.from('articulo').select(ART).neq('activo', false).order('descripcion').limit(30)
  if (error) throw fallo(error)
  return aArticulos((data ?? []) as FilaArticulo[])
}

/** Busca por código interno, código de barras, referencia del proveedor o palabras de la descripción. */
export async function buscarArticulos(texto: string): Promise<Articulo[]> {
  const t = texto.trim().replace(/[%,()]/g, ' ').trim()
  if (t.length < 2) return []
  const filas = new Map<string, FilaArticulo>()
  const meter = (d: unknown) => {
    for (const a of (d ?? []) as FilaArticulo[]) if (!filas.has(a.codigo_interno)) filas.set(a.codigo_interno, a)
  }
  if (!/\s/.test(t)) {
    const exacto = await supabase.from('articulo').select(ART).or(`codigo_interno.eq.${t},codigo_barras_principal.eq.${t},codigo_compra_habitual.ilike.${t}`).limit(10)
    meter(exacto.data)
    const { data: barra } = await supabase.from('articulo_codigo_barras').select('articulo_codigo').eq('codigo_barras', t).limit(3)
    const codigos = (barra ?? []).map((b) => b.articulo_codigo as string)
    if (codigos.length) meter((await supabase.from('articulo').select(ART).in('codigo_interno', codigos)).data)
    meter((await supabase.from('articulo').select(ART).neq('activo', false).ilike('codigo_compra_habitual', `${t}%`).order('descripcion').limit(15)).data)
  }
  let q = supabase.from('articulo').select(ART).neq('activo', false).order('descripcion').limit(30)
  for (const p of t.split(/\s+/).filter(Boolean).slice(0, 5)) q = q.ilike('descripcion', `%${p}%`)
  meter((await q).data)
  return aArticulos([...filas.values()].slice(0, 40))
}

// ------------------------------------------------------------------ Expedientes

const COLS =
  'id, numero, fecha, estado, articulo_codigo, articulo_referencia, articulo_descripcion, proveedor_codigo, almacen_codigo, cantidad, motivo, descripcion, ' +
  'origen_rotura, procedencia, empleado_solicitante_codigo, empleado_entrega, empleado_entrega_numero, fecha_compra, importe_estimado, coste_unitario, observaciones, ' +
  'reclamacion_enviada_en, reclamacion_pdf, tipo_cuadre, lote_cuadre, compensacion_observaciones, creado_offline, sincronizado_en, anulado_en, anulado_motivo, ' +
  'creado_por, creado_en, actualizado_en, numero_traspaso, numero_peticion, traspaso_almacen4_numero, rotura_transporte_id, numero_pedido_geminis, numero_factura_proveedor, ' +
  'importe_factura_total, parte_transporte_enviado_en'

interface Lote {
  id: number
  registrado_geminis_en: string | null
  archivos: { storagePath: string; nombreArchivo: string }[]
}

async function aExpedientes(filas: Record<string, unknown>[]): Promise<Expediente[]> {
  const [proveedores, empleados] = await Promise.all([listarProveedores(), todosLosEmpleados()])
  const nombreProv = new Map(proveedores.map((p) => [p.id, p.nombre]))
  const nombreEmp = new Map(empleados.map((e) => [e.id, e.nombre]))
  const idsLote = [...new Set(filas.map((f) => f.lote_cuadre as number | null).filter((x): x is number => x != null))]
  const lotes = new Map<number, Lote>()
  if (idsLote.length) {
    const { data: cs } = await supabase.from('rotura_cuadre').select('id, registrado_geminis_en, pdf_ruta').in('id', idsLote)
    const rutas = (cs ?? []).map((c) => c.pdf_ruta as string | null).filter((x): x is string => !!x)
    // Los documentos del lote están apuntados en el expediente de menor número del lote: se buscan por su carpeta.
    const carpetas = [...new Set(rutas.map((r) => r.split('/')[0]))].map(Number).filter(Number.isFinite)
    const { data: docs } = carpetas.length
      ? await supabase.from('rotura_documento').select('expediente_id, tipo, nombre, ruta').in('expediente_id', carpetas).in('tipo', ['ABONO', 'ALBARAN'])
      : { data: [] as { expediente_id: number; tipo: string; nombre: string; ruta: string }[] }
    for (const c of cs ?? []) {
      const carpeta = (c.pdf_ruta as string | null)?.split('/')[0]
      lotes.set(c.id as number, {
        id: c.id as number,
        registrado_geminis_en: c.registrado_geminis_en as string | null,
        archivos: (docs ?? []).filter((d) => String(d.expediente_id) === carpeta).map((d) => ({ storagePath: d.ruta as string, nombreArchivo: d.nombre as string })),
      })
    }
  }
  return filas.map((f) => {
    const cantidad = Number(f.cantidad)
    const unitario = f.coste_unitario != null ? Number(f.coste_unitario) : f.importe_estimado != null && cantidad ? Number(f.importe_estimado) / cantidad : null
    const lote = f.lote_cuadre != null ? lotes.get(f.lote_cuadre as number) : undefined
    const procedencia = (f.procedencia as string | null) ?? null
    return {
      id: String(f.id),
      numero: f.numero as string,
      articuloId: f.articulo_codigo as string,
      articuloCodigoInterno: f.articulo_codigo as string,
      articuloReferencia: (f.articulo_referencia as string | null) ?? '',
      articuloDescripcion: f.articulo_descripcion as string,
      proveedorId: f.proveedor_codigo as string,
      proveedorNombre: nombreProv.get(f.proveedor_codigo as string) ?? (f.proveedor_codigo as string),
      ubicacionId: f.almacen_codigo as string,
      ubicacionNombre: UBICACION_ALMACEN.nombre,
      cantidad,
      motivo: f.motivo as string,
      descripcion: f.descripcion === f.motivo ? null : ((f.descripcion as string | null) ?? null),
      origenRotura: f.origen_rotura as OrigenRotura,
      procedenciaId: UBICACIONES_ORIGEN.find((u) => u.nombre === procedencia)?.id ?? null,
      procedenciaNombre: procedencia,
      empleadoSolicitanteId: (f.empleado_solicitante_codigo as string | null) ?? '',
      empleadoSolicitanteNombre: nombreEmp.get(f.empleado_solicitante_codigo as string) ?? (f.empleado_solicitante_codigo as string | null) ?? (f.creado_por as string | null) ?? '—',
      numeroEmpleadoEntrega: (f.empleado_entrega_numero as string | null) ?? '—',
      nombreEmpleadoEntrega: (f.empleado_entrega as string | null) ?? '—',
      numeroTraspaso: (f.numero_traspaso as string | null) ?? '',
      fechaCompra: (f.fecha_compra as string | null) ?? null,
      numeroPeticion: (f.numero_peticion as string | null) ?? null,
      fechaCreacion: f.creado_en as string,
      estadoActual: f.estado as EstadoExpediente,
      importeEstimado: unitario,
      observaciones: (f.observaciones as string | null) ?? null,
      reclamacionEnviadaAt: (f.reclamacion_enviada_en as string | null) ?? null,
      reclamacionPdfPath: (f.reclamacion_pdf as string | null) ?? null,
      abonoProveedorArchivos: lote?.archivos ?? [],
      loteAbonoId: f.lote_cuadre != null ? String(f.lote_cuadre) : null,
      tipoCuadre: (f.tipo_cuadre as Expediente['tipoCuadre']) ?? null,
      compensacionObservaciones: (f.compensacion_observaciones as string | null) ?? null,
      traspasoAlmacen4Numero: (f.traspaso_almacen4_numero as string | null) ?? null,
      // En la app era «aviso enviado a Compras»; aquí, «ya registrado en GeminisWin».
      gerenciaAvisadaAt: lote?.registrado_geminis_en ?? null,
      roturaTransporteId: (f.rotura_transporte_id as string | null) ?? null,
      numeroPedidoGeminis: (f.numero_pedido_geminis as string | null) ?? null,
      numeroFacturaProveedor: (f.numero_factura_proveedor as string | null) ?? null,
      importeFacturaTotal: f.importe_factura_total != null ? Number(f.importe_factura_total) : null,
      parteTransporteEnviadoAt: (f.parte_transporte_enviado_en as string | null) ?? null,
      creadoOffline: !!f.creado_offline,
      sincronizadoAt: (f.sincronizado_en as string | null) ?? null,
      anuladoAt: (f.anulado_en as string | null) ?? null,
      anuladoMotivo: (f.anulado_motivo as string | null) ?? null,
      createdAt: f.creado_en as string,
      updatedAt: f.actualizado_en as string,
    }
  })
}

/** Todos los expedientes sin anular, del más nuevo al más viejo. */
export async function listarExpedientesRecientes(limite = 5000): Promise<Expediente[]> {
  const filas: Record<string, unknown>[] = []
  for (let desde = 0; desde < limite; desde += 1000) {
    const { data, error } = await supabase.from('rotura_expediente').select(COLS).is('anulado_en', null).order('id', { ascending: false }).range(desde, desde + 999)
    if (error) throw fallo(error)
    filas.push(...((data ?? []) as unknown as Record<string, unknown>[]))
    if (!data || data.length < 1000) break
  }
  return aExpedientes(filas)
}

export interface DocumentoConEnlace extends DocumentoAdjunto {
  /** Enlace temporal para verlo (los ficheros son privados). */
  url: string | null
}
export interface ExpedienteDetalle {
  expediente: Expediente
  historial: HistorialEstadoExpediente[]
  documentos: DocumentoConEnlace[]
}

export async function obtenerExpedienteDetalle(id: string): Promise<ExpedienteDetalle | null> {
  const n = Number(id)
  if (!Number.isFinite(n)) return null
  const { data, error } = await supabase.from('rotura_expediente').select(COLS).eq('id', n).maybeSingle()
  if (error) throw fallo(error)
  if (!data) return null
  const [expediente] = await aExpedientes([data as unknown as Record<string, unknown>])
  const empleados = new Map((await todosLosEmpleados()).map((e) => [e.id, e.nombre]))
  const [h, d] = await Promise.all([
    supabase.from('rotura_historial').select('id, estado_anterior, estado_nuevo, empleado_codigo, observaciones, en').eq('expediente_id', n).order('id'),
    supabase.from('rotura_documento').select('id, tipo, nombre, ruta, creado_por, creado_en').eq('expediente_id', n).order('id'),
  ])
  // Lo que vale para varios expedientes (PDF de reclamación, factura de abono) está apuntado en uno solo.
  const propias = new Set((d.data ?? []).map((x) => x.ruta as string))
  const compartidas = [expediente.reclamacionPdfPath, ...(expediente.abonoProveedorArchivos ?? []).map((a) => a.storagePath)].filter((r): r is string => !!r && !propias.has(r))
  const extra = compartidas.length ? ((await supabase.from('rotura_documento').select('id, tipo, nombre, ruta, creado_por, creado_en').in('ruta', compartidas)).data ?? []) : []
  const documentos = await Promise.all(
    [...(d.data ?? []), ...extra].map(async (x) => ({
      id: String(x.id),
      tipo: x.tipo as DocumentoTipo,
      storagePath: x.ruta as string,
      nombreOriginal: x.nombre as string,
      subidoPor: (x.creado_por as string | null) ?? '',
      fecha: x.creado_en as string,
      url: await enlaceDocumentoRotura(x.ruta as string).catch(() => null),
    })),
  )
  return {
    expediente,
    historial: (h.data ?? []).map((x) => ({
      id: String(x.id),
      estadoAnterior: (x.estado_anterior as EstadoExpediente | null) ?? null,
      estadoNuevo: x.estado_nuevo as EstadoExpediente,
      usuarioId: (x.empleado_codigo as string | null) ?? '',
      usuarioNombre: empleados.get(x.empleado_codigo as string) ?? (x.empleado_codigo as string | null) ?? '—',
      departamento: 'ALMACEN' as const,
      observaciones: (x.observaciones as string | null) ?? null,
      fecha: x.en as string,
    })),
    documentos,
  }
}

/** Abre en otra pestaña un fichero privado de Roturas. */
export async function abrirFichero(ruta: string | null | undefined) {
  if (!ruta) return
  const w = window.open('', '_blank')
  try {
    const url = await enlaceDocumentoRotura(ruta)
    if (w) w.location.href = url
    else window.location.href = url
  } catch {
    w?.close()
    throw new Error('No se ha podido abrir el fichero.')
  }
}

export interface PosibleDuplicado {
  id: string
  numero: string
  fechaCreacion: string
  empleadoSolicitanteNombre: string
  cantidad: number
}

/** Peticiones del mismo artículo en las últimas 72 horas: solo para avisar, no impide nada. */
export async function buscarPosiblesDuplicados(articuloId: string): Promise<PosibleDuplicado[]> {
  const desde = new Date(Date.now() - 72 * 3600 * 1000).toISOString()
  const { data } = await supabase.from('rotura_expediente').select('id, numero, creado_en, empleado_solicitante_codigo, cantidad').eq('articulo_codigo', articuloId).is('anulado_en', null).gte('creado_en', desde).order('id', { ascending: false }).limit(5)
  return (data ?? []).map((d) => ({ id: String(d.id), numero: d.numero as string, fechaCreacion: d.creado_en as string, empleadoSolicitanteNombre: (d.empleado_solicitante_codigo as string | null) ?? '', cantidad: Number(d.cantidad) }))
}

export interface DatosCrearExpediente {
  articuloId: string
  proveedorId: string
  ubicacionId: string
  cantidad: number
  motivo: string
  origenRotura: OrigenRotura
  procedenciaId?: string
  numeroEmpleadoEntrega: string
  nombreEmpleadoEntrega: string
  numeroTraspaso: string
  fechaCompra?: string
  numeroPeticion?: string
  descripcion?: string
  observaciones?: string
  importeEstimado?: number
  creadoOffline?: boolean
  claveIdempotencia?: string
}

export async function crearExpediente(datos: DatosCrearExpediente): Promise<{ id: string; numero: string }> {
  if (!datos.numeroTraspaso?.trim() || !datos.nombreEmpleadoEntrega?.trim()) throw new Error('Faltan el número de traspaso o el empleado que entrega.')
  const { data, error } = await supabase.rpc('fn_rotura_crear', {
    p: {
      articulo_codigo: datos.articuloId,
      proveedor_codigo: datos.proveedorId,
      almacen_codigo: UBICACION_ALMACEN.id,
      cantidad: datos.cantidad,
      motivo: datos.motivo,
      descripcion: datos.descripcion ?? null,
      origen_rotura: datos.origenRotura,
      procedencia: datos.procedenciaId ? (UBICACIONES_ORIGEN.find((u) => u.id === datos.procedenciaId)?.nombre ?? datos.procedenciaId) : null,
      empleado_entrega: datos.nombreEmpleadoEntrega,
      empleado_entrega_numero: datos.numeroEmpleadoEntrega,
      numero_traspaso: datos.numeroTraspaso,
      numero_peticion: datos.numeroPeticion ?? null,
      fecha_compra: datos.fechaCompra ?? null,
      coste_unitario: datos.importeEstimado ?? null,
      observaciones: datos.observaciones ?? null,
      creado_offline: datos.creadoOffline ?? false,
      clave_cliente: datos.claveIdempotencia ?? crypto.randomUUID(),
    },
  })
  if (error) throw fallo(error)
  const r = data as { id: number; numero: string }
  return { id: String(r.id), numero: r.numero }
}

/** Sube una foto o documento a un expediente (mismos campos que en la app: expedienteId, tipo, archivo). */
export async function subirDocumentoExpediente(formData: FormData) {
  const expedienteId = Number(formData.get('expedienteId'))
  const tipo = String(formData.get('tipo') ?? 'FOTO') as DocumentoTipo
  const archivo = formData.get('archivo')
  if (!Number.isFinite(expedienteId) || !(archivo instanceof File)) throw new Error('Faltan el expediente o el fichero.')
  await subirDocumentoRotura(expedienteId, archivo, tipo)
}

// ------------------------------------------------------------------ Rotura de transporte

export interface LineaRoturaTransporte {
  articuloId: string
  cantidad: number
  motivo: string
}
export interface DatosRoturaTransporte {
  roturaTransporteId: string
  proveedorId: string
  numeroPedidoGeminis: string
  numeroFacturaProveedor: string
  importeFacturaTotal?: number
  numeroTraspaso: string
  /** «FALTA»: artículos facturados que no han llegado (sin traspaso al 06). */
  tipo?: 'FALTA'
  observaciones?: string
  lineas: LineaRoturaTransporte[]
}
export type ResultadoRoturaTransporte = { ok: true; expedientes: { id: string; numero: string; articuloId: string }[] } | { ok: false; error: string }

export async function crearRoturaTransporte(datos: DatosRoturaTransporte): Promise<ResultadoRoturaTransporte> {
  const { data, error } = await supabase.rpc('fn_rotura_transporte_crear', {
    p: {
      rotura_transporte_id: datos.roturaTransporteId,
      proveedor_codigo: datos.proveedorId,
      numero_pedido_geminis: datos.numeroPedidoGeminis,
      numero_factura_proveedor: datos.numeroFacturaProveedor,
      importe_factura_total: datos.importeFacturaTotal ?? null,
      numero_traspaso: datos.numeroTraspaso,
      tipo: datos.tipo ?? null,
      observaciones: datos.observaciones ?? null,
      lineas: datos.lineas.map((l) => ({ articulo_codigo: l.articuloId, cantidad: l.cantidad, motivo: l.motivo })),
    },
  })
  if (error) return { ok: false, error: error.message || 'No se pudo registrar el parte. Inténtalo de nuevo.' }
  const lista = ((data as { expedientes: { id: number; numero: string; articulo_codigo: string }[] }).expedientes ?? []).map((e) => ({ id: String(e.id), numero: e.numero, articuloId: e.articulo_codigo }))
  return { ok: true, expedientes: lista }
}

/** Unidades de más: han llegado más de las facturadas. No es un expediente: se apunta y se avisa a Compras por correo. */
export async function crearSobrante(datos: {
  parte: string
  proveedorId: string
  numeroPedidoGeminis: string
  numeroFacturaProveedor: string
  observaciones?: string
  lineas: { articuloId: string; cantidad: number }[]
}): Promise<{ ok: true; enviado: boolean } | { ok: false; error: string }> {
  const { data, error } = await supabase.rpc('fn_rotura_sobrante_crear', {
    p: {
      parte: datos.parte,
      proveedor_codigo: datos.proveedorId,
      numero_pedido_geminis: datos.numeroPedidoGeminis,
      numero_factura_proveedor: datos.numeroFacturaProveedor,
      observaciones: datos.observaciones ?? null,
      lineas: datos.lineas.map((l) => ({ articulo_codigo: l.articuloId, cantidad: l.cantidad })),
    },
  })
  if (error) return { ok: false, error: error.message || 'No se pudo apuntar. Inténtalo de nuevo.' }
  return { ok: true, enviado: (data as { enviado?: boolean } | null)?.enviado === true }
}

/** Una falta: artículo facturado que no ha llegado. No hay género que guardar, separar ni destruir. */
export const esFalta = (e: { origenRotura: OrigenRotura }) => e.origenRotura === 'FALTA'

const fechaCorta = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })

async function fotosDe(ids: number[]): Promise<Map<number, string[]>> {
  const mapa = new Map<number, string[]>()
  if (!ids.length) return mapa
  const { data } = await supabase.from('rotura_documento').select('expediente_id, ruta').in('expediente_id', ids).eq('tipo', 'FOTO').order('id')
  for (const d of data ?? []) {
    const url = await enlaceDocumentoRotura(d.ruta as string).catch(() => null)
    if (url) mapa.set(d.expediente_id as number, [...(mapa.get(d.expediente_id as number) ?? []), url])
  }
  return mapa
}

async function pdfDe(expedientes: Expediente[]) {
  const ids = expedientes.map((e) => Number(e.id))
  const fotos = await fotosDe(ids)
  const { pdf, aviso } = await generarPdfReclamacion(
    expedientes[0].proveedorNombre,
    fechaCorta.format(new Date()),
    expedientes.map((e) => ({
      numero: e.numero,
      codigo: e.articuloCodigoInterno,
      referencia: e.articuloReferencia || null,
      descripcion: e.articuloDescripcion,
      cantidad: e.cantidad,
      motivo: e.motivo,
      detalle: e.descripcion ?? null,
      fotos: fotos.get(Number(e.id)) ?? [],
    })),
    expedientes.every(esFalta) ? 'Reclamación por falta de artículos' : undefined,
  )
  const primero = Math.min(...ids)
  const ruta = `${primero}/${crypto.randomUUID()}-reclamacion.pdf`
  const { error } = await supabase.storage.from('roturas').upload(ruta, pdf, { contentType: 'application/pdf', upsert: false })
  if (error) throw new Error(`No se ha podido guardar el PDF: ${error.message}`)
  return { ruta, aviso }
}

export type ResultadoParteRoturaTransporte = { ok: true; numeroArticulos: number; avisado: boolean } | { ok: false; error: string }

/**
 * Hace el parte de la rotura de transporte (PDF con los artículos y sus fotos) y lo deja guardado en
 * la entrega. En la app se mandaba por correo al buzón de Compras; aquí Compras ya lo tiene delante,
 * en «Reclamar a proveedor», y lo envía al proveedor desde ahí.
 */
export async function enviarParteRoturaTransporte(roturaTransporteId: string): Promise<ResultadoParteRoturaTransporte> {
  try {
    const { data, error } = await supabase.from('rotura_expediente').select(COLS).eq('rotura_transporte_id', roturaTransporteId).order('id')
    if (error) throw fallo(error)
    if (!data?.length) return { ok: false, error: 'No se encontró esa rotura de transporte.' }
    const expedientes = await aExpedientes(data as unknown as Record<string, unknown>[])
    const { ruta } = await pdfDe(expedientes)
    const { error: e2 } = await supabase.rpc('fn_rotura_transporte_parte', {
      p_entrega: roturaTransporteId,
      p_pdf_ruta: ruta,
      p_nombre: `${expedientes.every(esFalta) ? 'Falta de artículos' : 'Rotura de transporte'} - factura ${expedientes[0].numeroFacturaProveedor ?? ''}.pdf`,
    })
    if (e2) throw fallo(e2)
    const avisado = await avisarCompras('transporte', roturaTransporteId)
    return { ok: true, numeroArticulos: expedientes.length, avisado }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo preparar el parte. Reinténtalo en unos segundos.' }
  }
}

// ------------------------------------------------------------------ Cambios

export async function actualizarNumeroPeticion(datos: { expedienteId: string; numeroPeticion: string }) {
  const { error } = await supabase.rpc('fn_rotura_editar', { p_id: Number(datos.expedienteId), p: { numero_peticion: datos.numeroPeticion } })
  if (error) throw fallo(error)
}
export async function actualizarProveedorExpediente(datos: { expedienteId: string; proveedorId: string }) {
  const { error } = await supabase.rpc('fn_rotura_editar', { p_id: Number(datos.expedienteId), p: { proveedor_codigo: datos.proveedorId } })
  if (error) throw fallo(error)
}
export async function actualizarCantidadExpediente(datos: { expedienteId: string; cantidad: number }) {
  const { error } = await supabase.rpc('fn_rotura_editar', { p_id: Number(datos.expedienteId), p: { cantidad: datos.cantidad } })
  if (error) throw fallo(error)
}

/** En el ERP un expediente no se borra: se anula con su motivo y deja de salir en las listas. */
export async function eliminarExpediente(expedienteId: string, motivo: string) {
  const { error } = await supabase.rpc('fn_rotura_anular', { p_id: Number(expedienteId), p_motivo: motivo })
  if (error) throw fallo(error)
}

export async function cambiarEstadoExpediente(datos: { expedienteId: string; estadoNuevo: EstadoExpediente; observaciones?: string }) {
  if (datos.estadoNuevo === 'DESTRUIDO') {
    const { error } = await supabase.rpc('fn_rotura_destruir', { p_ids: [Number(datos.expedienteId)], p_observaciones: datos.observaciones ?? null })
    if (error) throw fallo(error)
    return
  }
  const { error } = await supabase.rpc('fn_rotura_cambiar_estado', { p_id: Number(datos.expedienteId), p_destino: datos.estadoNuevo, p_observaciones: datos.observaciones ?? null })
  if (error) throw fallo(error)
}

export async function cambiarEstadoExpedientesEnBloque(datos: { expedienteIds: string[]; estadoNuevo: EstadoExpediente; observaciones?: string }): Promise<{ ok: number; fallidos: { expedienteId: string; error: string }[] }> {
  if (!datos.expedienteIds.length) throw new Error('No hay expedientes seleccionados.')
  const fallidos: { expedienteId: string; error: string }[] = []
  let ok = 0
  for (const expedienteId of datos.expedienteIds) {
    try {
      await cambiarEstadoExpediente({ expedienteId, estadoNuevo: datos.estadoNuevo, observaciones: datos.observaciones })
      ok++
    } catch (e) {
      fallidos.push({ expedienteId, error: e instanceof Error ? e.message : 'Error desconocido' })
    }
  }
  return { ok, fallidos }
}

export async function corregirEstadoManualmente(datos: { expedienteId: string; estadoNuevo: EstadoExpediente; motivo: string }) {
  const { error } = await supabase.rpc('fn_rotura_corregir_estado', { p_id: Number(datos.expedienteId), p_destino: datos.estadoNuevo, p_motivo: datos.motivo })
  if (error) throw fallo(error)
}

/** En la app marcaba avisos como vistos. En el ERP los contadores salen del estado real: no hay nada que marcar. */
export async function marcarNotificacionesVistas(_departamento: string, _tipo: string) {
  void _departamento
  void _tipo
}

// ------------------------------------------------------------------ Reclamar

export type ResultadoReclamacion = { ok: true; proveedorNombre: string; numeroArticulos: number; pdfRuta: string; aviso: string | null } | { ok: false; error: string }

/**
 * Hace el PDF de la reclamación (con fotos), lo envía al proveedor desde el buzón de Compras y pasa
 * los expedientes a «Pendiente». Si algo falla antes de encolar el correo, no se toca nada.
 */
export async function enviarReclamacionProveedor(datos: { expedienteIds: string[]; destinatarios: string[] }): Promise<ResultadoReclamacion> {
  try {
    if (!datos.expedienteIds.length) return { ok: false, error: 'Selecciona al menos un artículo para reclamar.' }
    const para = datos.destinatarios.map((d) => d.trim()).filter(Boolean)
    if (!para.length) return { ok: false, error: 'Indica al menos un destinatario.' }
    const ids = datos.expedienteIds.map(Number)
    const { data, error } = await supabase.from('rotura_expediente').select(COLS).in('id', ids).order('id')
    if (error) throw fallo(error)
    const expedientes = await aExpedientes((data ?? []) as unknown as Record<string, unknown>[])
    if (expedientes.length !== ids.length) return { ok: false, error: 'Alguna de las peticiones ya no existe.' }
    const proveedorNombre = expedientes[0].proveedorNombre
    const items = expedientes.map((e) => ({ numero: e.numero, codigoInterno: e.articuloCodigoInterno, referencia: e.articuloReferencia, descripcion: e.articuloDescripcion, cantidad: e.cantidad, motivo: e.motivo }))
    const entregas = new Set(expedientes.map((e) => e.roturaTransporteId ?? ''))
    const t = expedientes[0]
    const entrega = entregas.size === 1 && t.roturaTransporteId ? { numeroPedidoGeminis: t.numeroPedidoGeminis ?? '—', numeroFacturaProveedor: t.numeroFacturaProveedor ?? '—', importeFacturaTotal: t.importeFacturaTotal ?? null } : null
    const hoy = fechaCorta.format(new Date())
    const falta = expedientes.every(esFalta)
    const asunto = entrega ? construirAsuntoRoturaTransporte(entrega, hoy, falta) : construirAsuntoReclamacion(hoy)
    const cuerpo = entrega ? construirCuerpoRoturaTransporte(proveedorNombre, entrega, items, falta) : construirCuerpoReclamacion(proveedorNombre, items)
    const { ruta, aviso } = await pdfDe(expedientes)
    const { error: e2 } = await supabase.rpc('fn_rotura_reclamar', { p_ids: ids, p_para: para.join(';'), p_asunto: asunto, p_cuerpo: cuerpo, p_pdf_ruta: ruta })
    if (e2) throw fallo(e2)
    // El correo queda en la cola del ERP; se le da un empujón para que salga ya.
    await supabase.functions.invoke('correo-enviar', { body: {} }).catch(() => null)
    return { ok: true, proveedorNombre, numeroArticulos: expedientes.length, pdfRuta: ruta, aviso }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo enviar la reclamación. Inténtalo de nuevo en unos segundos.' }
  }
}

// ------------------------------------------------------------------ Cuadrar

export type ResultadoDocumentoProveedor = { ok: true; proveedorNombre: string; numeroArticulos: number; gemma: boolean } | { ok: false; error: string }

const nombreSeguro = (n: string) =>
  n
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .slice(-80) || 'documento.pdf'

/** Cuadra un documento del proveedor contra sus artículos pendientes (mismos campos de formulario que en la app). */
export async function confirmarDocumentoProveedor(formData: FormData): Promise<ResultadoDocumentoProveedor> {
  try {
    const abono = formData.getAll('expedienteIdsAbono').map(String).filter(Boolean)
    const compensacion = formData.getAll('expedienteIdsCompensacion').map(String).filter(Boolean)
    const archivos = formData.getAll('archivo').filter((a): a is File => a instanceof File && a.size > 0)
    const ids = [...abono, ...compensacion].map(Number)
    if (!ids.length) return { ok: false, error: 'Selecciona al menos un artículo para cuadrar.' }
    if (abono.length && !archivos.length) return { ok: false, error: 'Adjunta al menos un documento del proveedor para los artículos de abono.' }
    const noPdf = archivos.find((a) => a.type && a.type !== 'application/pdf')
    if (noPdf) return { ok: false, error: `"${noPdf.name}" debe subirse en PDF.` }
    const primero = Math.min(...ids)
    const documentos: { ruta: string; nombre: string }[] = []
    for (const a of archivos) {
      const ruta = `${primero}/${crypto.randomUUID()}-${nombreSeguro(a.name)}`
      const { error } = await supabase.storage.from('roturas').upload(ruta, a, { contentType: 'application/pdf', upsert: false })
      if (error) return { ok: false, error: `No se ha podido subir «${a.name}»: ${error.message}` }
      documentos.push({ ruta, nombre: a.name })
    }
    const { data, error } = await supabase.rpc('fn_rotura_abono_cuadrar', {
      p: {
        // El abono que llegó por correo (Gestor 2.0): se cierra a la vez que la reclamación.
        documento_correo: String(formData.get('documentoCorreo') ?? ''),
        abono: abono.map(Number),
        compensacion: compensacion.map(Number),
        traspaso_almacen4_numero: String(formData.get('traspasoAlmacen4Numero') ?? ''),
        observaciones: String(formData.get('observaciones') ?? ''),
        documentos,
      },
    })
    if (error) return { ok: false, error: error.message || 'No se pudo cuadrar el documento.' }
    const r = data as { proveedor: string; cuadre_id?: number; gemma_orden?: number | null }
    // Los abonos se registran en GeminisWin (lo hace Gemma por encargo): Compras recibe el aviso.
    if (abono.length && r.cuadre_id != null) await avisarCompras('cuadre', String(r.cuadre_id))
    return { ok: true, proveedorNombre: r.proveedor, numeroArticulos: ids.length, gemma: r.gemma_orden != null }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'No se pudo cuadrar el documento. Inténtalo de nuevo en unos segundos.' }
  }
}

/** Marca (o desmarca) un lote cuadrado como ya registrado en GeminisWin. */
export async function marcarLoteRegistrado(loteId: string, hecho: boolean) {
  const { error } = await supabase.rpc('fn_rotura_cuadre_registrado', { p_cuadre: Number(loteId), p_hecho: hecho })
  if (error) throw fallo(error)
}

/**
 * Excel de la compra negativa de un lote cuadrado, para importarlo en GeminisWin: solo los artículos abonados, con la
 * cantidad y el importe en negativo. Mismo formato que los pedidos del Gestor de Pedidos 2.0.
 * Las roturas van contra el almacén 06 (ahí está el género roto); las FALTAS, contra el 04, porque lo que no llegó
 * se recepcionó en el 04 con la factura. Si el lote tiene de las dos cosas salen dos ficheros.
 */
export async function descargarExcelCompraNegativa(expedientes: Expediente[]): Promise<{ roturas: number; faltas: number }> {
  const abonados = expedientes.filter((e) => e.tipoCuadre === 'ABONO')
  if (!abonados.length) throw new Error('Este lote no tiene artículos abonados: no hay compra negativa que hacer.')
  const codigos = [...new Set(abonados.map((e) => e.articuloId))]
  const { data, error } = await supabase
    .from('articulo')
    .select('codigo_interno, codigo_barras_principal, marca_codigo, familia_codigo, igic_pct, codigo_compra_habitual')
    .in('codigo_interno', codigos)
  if (error) throw fallo(error)
  const art = new Map((data ?? []).map((a) => [a.codigo_interno as string, a]))
  const sinPrecio = abonados.filter((e) => e.importeEstimado == null).map((e) => e.numero)
  if (sinPrecio.length) throw new Error(`Falta el precio de compra en: ${sinPrecio.join(', ')}. Ponlo antes de sacar el Excel.`)
  const { descargarExcelSinDesglose } = await import('../lib/excelGeminiswin')
  const prov = abonados[0]
  const lote = prov.loteAbonoId ?? '0'
  const hoy = new Date().toISOString().slice(0, 10)
  const nombreProv = String(prov.proveedorNombre).normalize('NFD').replace(/[^\w]+/g, '_')
  const partes = [
    { lineas: abonados.filter((e) => !esFalta(e)), almacen: '06', prefijo: 'ABONO' },
    { lineas: abonados.filter(esFalta), almacen: '04', prefijo: 'ABONO_FALTAS' },
  ]
  for (const parte of partes) {
    if (!parte.lineas.length) continue
    await descargarExcelSinDesglose(
      {
        numero: Number(lote),
        fecha: hoy,
        proveedor: prov.proveedorId,
        proveedor_nombre: prov.proveedorNombre,
        almacen: parte.almacen,
        lineas: parte.lineas.map((e) => {
          const a = art.get(e.articuloId)
          const precio = Number(e.importeEstimado)
          return {
            ean: (a?.codigo_barras_principal as string | null) ?? '',
            marca: (a?.marca_codigo as string | null) ?? '',
            ref: e.articuloReferencia || ((a?.codigo_compra_habitual as string | null) ?? ''),
            descripcion: e.articuloDescripcion,
            cajas: null,
            uds_caja: null,
            unidades: -Math.abs(e.cantidad),
            precio,
            descuento: 0,
            igic: Number(a?.igic_pct ?? 0),
            importe: -Math.abs(Math.round(e.cantidad * precio * 100) / 100),
            familia: (a?.familia_codigo as string | null) ?? '',
            articulo: e.articuloId,
          }
        }),
      },
      `${parte.prefijo}_${nombreProv}_lote${lote}_almacen${parte.almacen}_${hoy}.xls`,
    )
  }
  return { roturas: partes[0].lineas.length, faltas: partes[1].lineas.length }
}

// ------------------------------------------------------------------ Avisos a Compras por correo

/**
 * Deja en la cola del ERP un correo para el buzón de Compras (parte de rotura de transporte o
 * documento cuadrado). La dirección es el parámetro «roturas.correo_compras»; sin ella no se envía.
 * Nunca falla hacia fuera: el aviso es un extra, el trabajo ya está guardado. Devuelve si se envió.
 */
export async function avisarCompras(tipo: 'transporte' | 'cuadre', referencia: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('fn_rotura_avisar_compras', { p_tipo: tipo, p_ref: referencia })
    if (error || !(data as { enviado?: boolean } | null)?.enviado) return false
    await supabase.functions.invoke('correo-enviar', { body: {} }).catch(() => null)
    return true
  } catch {
    return false
  }
}

const CLAVE_CORREO_COMPRAS = 'roturas.correo_compras'
export async function correoAvisosCompras(): Promise<string> {
  const { data } = await supabase.from('parametro').select('valor').eq('clave', CLAVE_CORREO_COMPRAS).maybeSingle()
  return typeof data?.valor === 'string' ? data.valor : ''
}
export async function guardarCorreoAvisosCompras(correos: string) {
  const { error } = await supabase
    .from('parametro')
    .upsert({ clave: CLAVE_CORREO_COMPRAS, valor: correos.trim(), descripcion: 'Correos que reciben los avisos del Gestor de Devoluciones (rotura de transporte y documento cuadrado)' }, { onConflict: 'clave' })
  if (error) throw fallo(error, 'No se ha podido guardar. Solo un administrador puede cambiarlo.')
}

// ------------------------------------------------------------------ Barra de arriba: avisos y buscador

export interface ConteosNotificaciones {
  nuevaPeticion: number
  respuestaProveedor: number
  ordenDestruccion: number
}

/** Los avisos salen del estado real de los expedientes: no hay nada que marcar como visto. */
export async function obtenerConteosNotificaciones(): Promise<ConteosNotificaciones> {
  const cuenta = async (estados: EstadoExpediente[]) => {
    const { count, error } = await supabase.from('rotura_expediente').select('id', { count: 'exact', head: true }).is('anulado_en', null).in('estado', estados)
    if (error) throw fallo(error)
    return count ?? 0
  }
  const [nuevaPeticion, respuestaProveedor, ordenDestruccion] = await Promise.all([
    cuenta(['PENDIENTE_COMPRAS']),
    cuenta(['PENDIENTE']),
    cuenta(['OBSOLETO_DESTRUIR', 'ABONADO_DESTRUIR', 'COMPENSADO_DESTRUIR']),
  ])
  return { nuevaPeticion, respuestaProveedor, ordenDestruccion }
}

export interface ResultadoBusquedaExpediente {
  id: string
  numero: string
  articuloDescripcion: string
  proveedorNombre: string
  ubicacionNombre: string
  estadoActual: EstadoExpediente
}

/** Busca expedientes por número, artículo (código, referencia o descripción) o nombre de proveedor. */
export async function buscarExpedientesGlobal(texto: string): Promise<ResultadoBusquedaExpediente[]> {
  const t = texto.trim().replace(/[%,()*\\"]/g, ' ').trim()
  if (t.length < 2) return []
  const min = t.toLowerCase()
  const proveedores = (await listarProveedores()).filter((p) => p.nombre.toLowerCase().includes(min)).slice(0, 25).map((p) => p.id)
  const partes = [`numero.ilike.%${t}%`, `articulo_descripcion.ilike.%${t}%`, `articulo_codigo.ilike.${t}%`, `articulo_referencia.ilike.%${t}%`]
  if (proveedores.length && proveedores.every((c) => /^[\w.-]+$/.test(c))) partes.push(`proveedor_codigo.in.(${proveedores.join(',')})`)
  const { data, error } = await supabase.from('rotura_expediente').select(COLS).is('anulado_en', null).or(partes.join(',')).order('id', { ascending: false }).limit(12)
  if (error) throw fallo(error)
  return (await aExpedientes((data ?? []) as unknown as Record<string, unknown>[])).map((e) => ({
    id: e.id,
    numero: e.numero,
    articuloDescripcion: e.articuloDescripcion,
    proveedorNombre: e.proveedorNombre,
    ubicacionNombre: e.ubicacionNombre ?? UBICACION_ALMACEN.nombre,
    estadoActual: e.estadoActual,
  }))
}

// ------------------------------------------------------------------ Modo sin conexión: catálogo entero

/** Todo lo que hace falta para rellenar una Petición de Abono sin red (se guarda en el dispositivo). */
export async function obtenerCatalogoOffline(): Promise<{ articulos: Articulo[]; proveedores: Proveedor[]; empleados: Empleado[] }> {
  const filas: FilaArticulo[] = []
  for (let desde = 0; desde < 60000; desde += 1000) {
    const { data, error } = await supabase.from('articulo').select(ART).neq('activo', false).order('codigo_interno').range(desde, desde + 999)
    if (error) throw fallo(error)
    filas.push(...((data ?? []) as FilaArticulo[]))
    if (!data || data.length < 1000) break
  }
  const [articulos, proveedores, empleados] = await Promise.all([aArticulos(filas), listarProveedores(), listarEmpleadosActivos()])
  return { articulos, proveedores: proveedores.filter((p) => p.activo), empleados }
}

// ------------------------------------------------------------------ Administración (solo consulta)

export interface UsuarioGestor {
  codigo: string
  nombre: string
  grupo: string | null
  pide: boolean
  gestiona: boolean
  destruye: boolean
  administrador: boolean
}
export async function listarUsuariosGestor(): Promise<UsuarioGestor[]> {
  const { data, error } = await supabase.rpc('fn_rotura_usuarios')
  if (error) throw fallo(error)
  return (data ?? []) as UsuarioGestor[]
}

export { emitirRefresco }
