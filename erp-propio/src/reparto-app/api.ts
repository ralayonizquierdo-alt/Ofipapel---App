import { supabase } from '../lib/supabase'
import { estadoGuardado } from './fichaje'

// App de repartidores: todo pasa por las funciones fn_app_rep_* (migración 20261103_reparto_app.sql).
// El repartidor no tiene cuenta del ERP: su «sesión» es un token que da fn_app_rep_login con su PIN.
// Sin cobertura: lo que marca se guarda en una cola (localStorage) y se envía al volver la señal.

export interface Sesion {
  token: string
  repartidor: string
  nombre: string
  puede_cambiar_ruta: boolean
  /** Entrada «OFICINA»: ve todas las rutas y puede entrar en cualquiera como repartidor (sin asignarse ni guardar nada). */
  supervisor?: boolean
  /** Entrada «CAJA»: la caja de administración. Solo ve lo que cada repartidor tiene que entregar. */
  solo_caja?: boolean
  caduca: number
}

/** Documento de contado pendiente de cobro de un cliente (copia de GeminisWin). */
export interface DocDeuda {
  vt: string
  vn: number
  fecha: string
  factura: string | null
  pendiente: number
}

export interface RepartoApp {
  /** Todo lo que debe cada cliente de la ruta (contado, último año), no solo lo de esta entrega. */
  deuda?: Record<string, DocDeuda[]>
  tienda: string
  numero: number
  fecha: string
  ruta: string | null
  ruta_nombre: string | null
  mio?: boolean
  /** Ruta de un compañero (para compartirla): su nombre. */
  de?: string | null
  /** Quienes comparten la ruta con el dueño: «Juan + Fran». */
  con?: string | null
  manana?: boolean
  pedidos?: number
  pendientes?: number
  repartidor?: string | null
  /** Matrícula del vehículo del reparto; vehiculo_confirmado: el repartidor ya lo confirmó en la app. */
  vehiculo?: string | null
  vehiculo_codigo?: string | null
  vehiculo_confirmado?: boolean
}

export interface LineaApp {
  vt: string
  vn: number
  estado: string
  orden: number | null
  prioritario: boolean
  /** Venta de la ruta de islas (08) que se reparte dentro de esta ruta: el repartidor la ve marcada «ISLAS». */
  isla?: boolean
  antes: string | null
  cliente: string
  cliente_codigo: string | null
  contacto: string | null
  direccion: string | null
  poblacion: string | null
  cp: string | null
  telefono: string | null
  total: number | null
  pagado: number | null
  factura: number | string | null
  /** Solo en repartos traídos de GeminisWin por el puente. */
  contado?: boolean | null
  forma_pago?: string | null
  bultos: number | null
  incidencia: string | null
  motivo: string | null
  /** Entregado pero sin cobrar: por qué (lo pone el repartidor). */
  no_cobro?: string | null
  /** Cómo se cobró: «efectivo», «tarjeta» o «talon» (vacío = no se cobró, o se marcó antes del 19/11/2026: cuenta como efectivo). */
  medio?: 'efectivo' | 'tarjeta' | 'talon' | null
  nota: string | null
  /** Viene del reparto anterior: lo que se marcó allí («No entregado: otro · se entrega cuando el cliente avise»). */
  anterior?: string | null
  intento1: string | null
  intento2: string | null
  entregado_en: string | null
  comprobado: boolean
  /** Repartidor que marcó el pedido (ruta compartida: cada uno liquida lo suyo). */
  marcado_por?: string | null
  marcado_por_nombre?: string | null
  /** Ruta compartida: quién lleva este albarán (lo pone quien lo comprueba). */
  asignado_a?: string | null
  asignado_nombre?: string | null
  /** El repartidor ha puesto otro teléfono para esta entrega (telefono_original es el que venía). */
  telefono_cambiado?: boolean
  /** El teléfono no es de esta entrega: se guardó para este cliente en una entrega anterior. */
  telefono_recordado?: boolean
  telefono_original?: string | null
  /** Reparto al que pertenece de verdad el pedido (distinto del abierto si me lo han pasado). */
  rt?: string
  rn?: number
  /** Me lo han pasado desde otra ruta: «Ruta X · Repartidor». */
  viene_de?: string | null
  /** Pedido mío que he ofrecido (propuesto) o que ya lleva otro (aceptado). */
  traspaso?: { id: number; estado: 'propuesto' | 'aceptado'; a: string } | null
}

const K_SESION = 'reparto.sesion'
const K_COLA = 'reparto.cola'
const K_CACHE = 'reparto.cache.'
const K_ABIERTO = 'reparto.abierto'
const K_APARATO = 'reparto.aparato'
const K_CERRAR = 'reparto.cerrar'
const K_AVISOS = 'reparto.avisos_cola'

export const leer = <T>(k: string): T | null => {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : null
  } catch {
    return null
  }
}
export const guardar = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* sin almacenamiento: sigue en memoria */
  }
}

/**
 * Borra del móvil las listas de clientes (direcciones, teléfonos, deudas) y la ruta abierta. Se hace al salir, al caducar la sesión
 * y si entra otro repartidor; al fichar la salida, solo las listas. Lo pendiente de enviar (cola) no se toca.
 */
export function borrarListas() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(K_CACHE)) localStorage.removeItem(k)
  } catch {
    /* sin almacenamiento */
  }
}
function borrarDatosRuta() {
  borrarListas()
  guardar(K_ABIERTO, null)
}

export function sesionGuardada(): Sesion | null {
  const s = leer<Sesion>(K_SESION)
  if (s && s.caduca > Date.now()) return s
  borrarDatosRuta()
  return null
}
export function guardarSesion(s: Sesion | null) {
  const antes = leer<Sesion>(K_SESION)
  if (!s || antes?.repartidor !== s.repartidor) borrarDatosRuta()
  guardar(K_SESION, s)
}
/** La lista solo se guarda con la sesión abierta y sin haber fichado la salida (una respuesta que llega tarde no la vuelve a dejar en el móvil). */
function guardarLista(tienda: string, numero: number, datos: { reparto: RepartoApp; lineas: LineaApp[] }, token?: string) {
  const s = sesionGuardada()
  if (!s || (token && token !== s.token) || estadoGuardado(s.repartidor) === 'salida') return
  guardar(K_CACHE + tienda + '-' + numero, datos)
}

export class ErrorApp extends Error {
  red: boolean
  caducada: boolean
  constructor(mensaje: string, red = false, caducada = false) {
    super(mensaje)
    this.red = red
    this.caducada = caducada
  }
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  let res
  try {
    res = await supabase.rpc(fn, args)
  } catch (e) {
    throw new ErrorApp(String((e as Error).message ?? e), true)
  }
  if (res.error) {
    const m = res.error.message ?? ''
    if (/sesion_caducada/.test(m)) throw new ErrorApp('Tu sesión ha caducado: vuelve a poner el PIN.', false, true)
    if (!res.error.code && /fetch|network|load failed|conexi/i.test(m)) throw new ErrorApp('Sin conexión', true)
    throw new ErrorApp(m || 'Error')
  }
  return res.data as T
}

/** Unirse a la ruta de un compañero: los dos la llevan (Rober, 27/11/2026). */
export const compartir = (token: string, tienda: string, numero: number) => rpc<{ ok: boolean }>('fn_app_rep_compartir', { p_token: token, p_tienda: tienda, p_numero: numero })

/** Estado de la ubicación del móvil (activa / bloqueada / sin señal), para Control de repartos. */
export const gpsEstado = (token: string, estado: string, dispositivo: string) =>
  rpc<{ ok: boolean }>('fn_app_rep_gps_estado', { p_token: token, p_estado: estado, p_dispositivo: dispositivo })

export const repartidores = () => rpc<{ codigo: string; nombre: string }[]>('fn_app_rep_repartidores', {})

/** Clave propia de este móvil: con ella el servidor lo reconoce y los fallos de un desconocido no bloquean al repartidor aquí. */
function aparato(): string {
  const v = leer<string>(K_APARATO)
  if (v) return v
  const n = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('')
  guardar(K_APARATO, n)
  return n
}

/** Por qué hay que cambiar el PIN: es la primera vez, es demasiado fácil o (oficina y Caja) demasiado corto. */
export type MotivoPin = 'primera_vez' | 'facil' | 'corto'

/** Entra con el PIN. Si debeCambiar, la sesión NO se guarda todavía: antes hay que poner un PIN nuevo (cambiarPin + guardarSesion). */
export async function entrar(repartidor: string, pin: string): Promise<{ sesion: Sesion; debeCambiar: boolean; motivo: MotivoPin | null; minCifras: number }> {
  // Al entrar, el servidor cierra la sesión anterior de este móvil: antes se manda lo que quedó pendiente con ella.
  const enviado = (async () => {
    while (enviando) await new Promise((ok) => setTimeout(ok, 100))
    await enviarDeOtros(null)
  })()
  await Promise.race([enviado, new Promise((ok) => setTimeout(ok, 8000))])
  const r = await rpc<{ ok: boolean; error?: string; token: string; repartidor: string; nombre: string; puede_cambiar_ruta: boolean; supervisor?: boolean; debe_cambiar?: boolean; solo_caja?: boolean; motivo?: MotivoPin | null; min_cifras?: number }>(
    'fn_app_rep_login',
    { p_repartidor: repartidor, p_pin: pin, p_dispositivo: navigator.userAgent.slice(0, 200), p_aparato: aparato() },
  )
  if (!r.ok) throw new ErrorApp(r.error ?? 'PIN incorrecto.')
  const s: Sesion = {
    token: r.token,
    repartidor: r.repartidor,
    nombre: r.nombre,
    puede_cambiar_ruta: r.puede_cambiar_ruta,
    supervisor: r.supervisor === true,
    solo_caja: r.solo_caja === true,
    caduca: Date.now() + 15.5 * 3600_000,
  }
  const debeCambiar = r.debe_cambiar === true
  if (!debeCambiar) guardarSesion(s)
  return { sesion: s, debeCambiar, motivo: r.motivo ?? null, minCifras: r.min_cifras ?? 4 }
}

/** Cierra la sesión también en el servidor. Sin cobertura se apunta y se cierra al volver la señal. */
export function cerrarSesion(token: string) {
  guardar(K_CERRAR, [...(leer<string[]>(K_CERRAR) ?? []).filter((t) => t !== token), token])
  void cerrarPendientes()
}
export async function cerrarPendientes() {
  await enviarDeOtros(sesionGuardada())
  for (const t of leer<string[]>(K_CERRAR) ?? []) {
    // Quedan entregas marcadas con esta sesión sin enviar: no se cierra hasta que salgan.
    if (cola().some((a) => a.token === t)) continue
    try {
      await rpc('fn_app_rep_salir', { p_token: t })
    } catch (e) {
      if ((e as ErrorApp).red) return
    }
    const quedan = (leer<string[]>(K_CERRAR) ?? []).filter((x) => x !== t)
    guardar(K_CERRAR, quedan.length ? quedan : null)
  }
}

/** Entrada directa desde Fichaje (/fichaje → «🚚 Mi reparto» abre /repartidor?t=token): el PIN ya lo puso allí. */
export async function entrarDesdeFichaje(token: string): Promise<Sesion> {
  const r = await rpc<{ ok: boolean; token: string; repartidor: string; nombre: string; puede_cambiar_ruta: boolean } | null>('fn_app_rep_sesion_datos', { p_token: token })
  if (!r?.ok) throw new ErrorApp('El enlace de Fichaje ha caducado: entra con tu PIN.')
  const s: Sesion = { token: r.token, repartidor: r.repartidor, nombre: r.nombre, puede_cambiar_ruta: r.puede_cambiar_ruta, caduca: Date.now() + 15.5 * 3600_000 }
  guardarSesion(s)
  return s
}

export const repartos = (token: string) => rpc<RepartoApp[]>('fn_app_rep_repartos', { p_token: token })
export interface VehiculoApp {
  codigo: string
  matricula: string
  descripcion: string | null
  /** Hoy lo lleva otro repartidor: no se puede elegir. */
  lo_lleva?: string | null
  /** En el taller: sale en rojo; si lo elige, se entiende que lo ha recogido y deja de estar en el taller. */
  en_taller?: boolean
}
export const vehiculos = (token: string) => rpc<{ habitual: string | null; habitual_taller?: string | null; lista: VehiculoApp[] }>('fn_app_rep_vehiculos', { p_token: token })
/** Confirma o cambia el vehículo de mis repartos abiertos de hoy (sin kilómetros). */
export async function elegirVehiculo(token: string, vehiculo: string, reparto?: { tienda: string; numero: number }) {
  const r = await rpc<{ ok: boolean; error?: string; matricula?: string; repartos?: number }>('fn_app_rep_vehiculo', {
    p_token: token,
    p_vehiculo: vehiculo,
    p_tienda: reparto?.tienda ?? null,
    p_numero: reparto?.numero ?? null,
  })
  if (!r.ok) throw new ErrorApp(r.error ?? 'No se pudo guardar el vehículo.')
  return r
}
export const rutasDestino = (token: string) => rpc<RepartoApp[]>('fn_app_rep_rutas_destino', { p_token: token })

/** Pedidos sin entregar de la ruta de un compañero; «libre» = el compañero no está hoy y se pueden coger sin que acepte. */
export interface PedidoCoger {
  vt: string
  vn: number
  cliente: string
  direccion: string | null
  poblacion: string | null
  bultos: number | null
  total: number | null
}
/** Venta que el repartidor busca para añadirla a su reparto (Rober, 31/12/2026). */
export interface VentaAnadir {
  vt: string
  vn: number
  cliente: string | null
  factura: string | null
  total: number | null
  poblacion: string | null
  direccion: string | null
  fecha: string | null
}
/** Sin confirmar, solo la busca y comprueba que se puede añadir; confirmada, la añade a su reparto. */
export const anadirVenta = (token: string, tienda: string, numero: number, busca: string, confirmar: boolean) =>
  rpc<VentaAnadir & { ok?: boolean }>('fn_app_rep_anadir_venta', { p_token: token, p_tienda: tienda, p_numero: numero, p_busca: busca, p_confirmar: confirmar })
export const cogerLista = (token: string, tienda: string, numero: number) =>
  rpc<{ repartidor: string | null; libre: boolean; lineas: PedidoCoger[] }>('fn_app_rep_coger_lista', { p_token: token, p_tienda: tienda, p_numero: numero })
export const coger = (token: string, tienda: string, numero: number, vt: string, vn: number, destTienda: string, destNumero: number) =>
  rpc<{ ok: boolean }>('fn_app_rep_coger', {
    p_token: token,
    p_tienda: tienda,
    p_numero: numero,
    p_vt: vt,
    p_vn: vn,
    p_dest_tienda: destTienda,
    p_dest_numero: destNumero,
  })

export async function lineas(token: string, tienda: string, numero: number) {
  const r = await rpc<{ reparto: RepartoApp; lineas: LineaApp[] }>('fn_app_rep_lineas', { p_token: token, p_tienda: tienda, p_numero: numero })
  guardarLista(tienda, numero, r, token)
  return r
}
export const lineasEnCache = (tienda: string, numero: number) => leer<{ reparto: RepartoApp; lineas: LineaApp[] }>(K_CACHE + tienda + '-' + numero)
export const guardarCache = (tienda: string, numero: number, datos: { reparto: RepartoApp; lineas: LineaApp[] }) => guardarLista(tienda, numero, datos)

/** Oficina (supervisor): pasa un pedido a otra ruta, sin que nadie tenga que aceptarlo. */
export const oficinaCambiarRuta = (token: string, tienda: string, numero: number, vt: string, vn: number, destTienda: string, destNumero: number, motivo: string) =>
  rpc<{ ok: boolean }>('fn_app_rep_oficina_cambiar_ruta', {
    p_token: token,
    p_tienda: tienda,
    p_numero: numero,
    p_vt: vt,
    p_vn: vn,
    p_dest_tienda: destTienda,
    p_dest_numero: destNumero,
    p_motivo: motivo,
  })
export const cambiarRuta = (token: string, tienda: string, numero: number, vt: string, vn: number, destTienda: string, destNumero: number, motivo: string) =>
  rpc<{ ok: boolean }>('fn_app_rep_cambiar_ruta', {
    p_token: token,
    p_tienda: tienda,
    p_numero: numero,
    p_vt: vt,
    p_vn: vn,
    p_dest_tienda: destTienda,
    p_dest_numero: destNumero,
    p_motivo: motivo,
  })

// ------------------------------------------------------------ Fichar desde la app de reparto
export type TipoFichaje = 'entrada' | 'pausa_inicio' | 'pausa_fin' | 'salida'
export interface FichajeHoy {
  estado: 'trabajando' | 'pausa' | 'sin_fichar' | 'salida' | 'sin_vinculo'
  hoy: { tipo: TipoFichaje; en: string }[]
}
export const fichajeHoy = (token: string) => rpc<FichajeHoy>('fn_app_rep_fichaje_hoy', { p_token: token })
export async function fichar(token: string, tipo: TipoFichaje, pos: { lat: number; lng: number; precision: number | null } | null): Promise<FichajeHoy> {
  const r = await rpc<{ ok: boolean; error?: string } & FichajeHoy>('fn_app_rep_fichar', {
    p_token: token,
    p_tipo: tipo,
    p_lat: pos?.lat ?? null,
    p_lng: pos?.lng ?? null,
    p_precision: pos?.precision ?? null,
    p_dispositivo: navigator.userAgent.slice(0, 150),
  })
  if (!r.ok) throw new ErrorApp(r.error ?? 'No se pudo fichar.')
  return r
}

/** «No es mi ruta»: la deja libre para que la coja otro repartidor. */
export const soltarRuta = (token: string, tienda: string, numero: number) => rpc<{ ok: boolean }>('fn_app_rep_soltar', { p_token: token, p_tienda: tienda, p_numero: numero })

/** Pone (o quita, con '') otro teléfono para esta entrega. Hace falta cobertura. */
export async function cambiarTelefono(token: string, tienda: string, numero: number, vt: string, vn: number, telefono: string) {
  const r = await rpc<{ ok: boolean; error?: string; telefono: string | null }>('fn_app_rep_telefono', { p_token: token, p_tienda: tienda, p_numero: numero, p_vt: vt, p_vn: vn, p_telefono: telefono })
  if (!r.ok) throw new ErrorApp(r.error ?? 'No se pudo guardar el teléfono.')
  return r.telefono
}

/** Artículos de un pedido (Rober, 6/12/2026), de la copia de GeminisWin: qué es y cuántos, sin precios. Hace falta cobertura. */
export type Articulo = { codigo: string | null; descripcion: string; cantidad: number | null }
export const articulos = (token: string, tienda: string, numero: number, vt: string, vn: number) =>
  rpc<Articulo[]>('fn_app_rep_articulos', { p_token: token, p_tienda: tienda, p_numero: numero, p_vt: vt, p_vn: vn })

// ------------------------------------------------------------ Pasar un pedido a otro repartidor
export interface TraspasoRecibido {
  id: number
  de: string
  ruta_origen: string | null
  ruta_destino: string | null
  cliente: string
  direccion: string | null
  poblacion: string | null
  motivo: string | null
}
export interface TraspasoRespuesta {
  id: number
  estado: 'aceptado' | 'rechazado'
  a: string
  cliente: string
  respuesta: string | null
}
export const proponerTraspaso = (token: string, tienda: string, numero: number, vt: string, vn: number, destTienda: string, destNumero: number, motivo: string) =>
  rpc<{ ok: boolean }>('fn_app_rep_traspaso_proponer', {
    p_token: token,
    p_tienda: tienda,
    p_numero: numero,
    p_vt: vt,
    p_vn: vn,
    p_dest_tienda: destTienda,
    p_dest_numero: destNumero,
    p_motivo: motivo || null,
  })
export const traspasos = (token: string) => rpc<{ recibidos: TraspasoRecibido[]; respuestas: TraspasoRespuesta[] }>('fn_app_rep_traspasos', { p_token: token })
export async function responderTraspaso(token: string, id: number, aceptar: boolean) {
  const r = await rpc<{ ok: boolean; error?: string }>('fn_app_rep_traspaso_responder', { p_token: token, p_id: id, p_aceptar: aceptar, p_nota: null })
  if (!r.ok) throw new ErrorApp(r.error ?? 'No se pudo responder.')
}
export const cancelarTraspaso = (token: string, id: number) => rpc<{ ok: boolean }>('fn_app_rep_traspaso_cancelar', { p_token: token, p_id: id })

// ------------------------------------------------------------ Oficina: todas las rutas (solo lectura)
export interface RutaOficina {
  tienda: string
  numero: number
  fecha: string
  estado: number
  ruta: string | null
  ruta_nombre: string | null
  repartidor: string | null
  /** Código del repartidor (para cargar su caja en modo oficina). */
  repartidor_codigo?: string | null
  /** Hora (HH:MM) a la que el repartidor fichó la entrada el día del reparto; null si no ha fichado o no está enlazado. */
  entrada?: string | null
  total: number
  entregados: number
  incidencias: number
  no_entregados: number
  pendientes: number
  ultimo: string | null
}
export interface LineaOficina {
  vt: string
  vn: number
  /** «liquidado»: el repartidor ya pagó la factura en administración (estado 5 de GeminisWin). */
  estado: 'entregado' | 'liquidado' | 'incidencia' | 'no_entregado' | 'pendiente'
  cliente: string
  poblacion: string | null
  factura: number | string | null
  total: number | null
  pagado: number | null
  contado: boolean | null
  /** Forma de pago de GeminisWin, tal cual: «Remesa Bancaria 30-dias», «Transferencia INMEDIATA»… */
  forma_pago?: string | null
  incidencia: string | null
  motivo: string | null
  no_cobro?: string | null
  /** Cómo se cobró: «efectivo», «tarjeta» o «talon» (vacío = no se cobró, o se marcó antes del 19/11/2026: cuenta como efectivo). */
  medio?: 'efectivo' | 'tarjeta' | 'talon' | null
  nota: string | null
  hora: string | null
  /** Teléfono que el repartidor puso porque el que venía no era el bueno. */
  telefono_repartidor?: string | null
}
/** Factura ya entregada que sigue con importe pendiente (vista de oficina, «Por cobrar»). */
export interface PorCobrar {
  vt: string
  vn: number
  /** Reparto de la factura (para liquidarla). */
  rt: string
  rn: number
  ruta: string | null
  ruta_nombre: string | null
  fecha: string
  repartidor: string | null
  cliente: string
  factura: number | string | null
  total: number | null
  pendiente: number
  contado: boolean | null
  forma_pago: string | null
  no_cobro: string | null
  /** Cómo se cobró: «efectivo», «tarjeta» o «talon» (vacío = no se cobró, o se marcó antes del 19/11/2026: cuenta como efectivo). */
  medio?: 'efectivo' | 'tarjeta' | 'talon' | null
  incidencia: string | null
  nota: string | null
  hora: string | null
  /** Abono recogido en reparto que el almacén aún no ha validado (lo valida David en el ERP). Solo para la oficina. */
  abono?: boolean
  /** Abono: lo que ya se ha descontado de él en otras liquidaciones. */
  descontado?: number | null
  /** Anulado (NULO) en el ERP y pendiente de validar en almacén. Solo en el Control de Repartos del ERP. */
  nulo?: boolean
  /** No entregada porque «el cliente no lo quiere»: la oficina decide (nulo o volver a repartir). */
  no_quiere?: boolean
  /** Apuntada por el repartidor en su caja después de entregarla («Añadir a mi caja», 11/12/2026). */
  posterior?: boolean
}
/** Cobro posterior (Rober, 11/12/2026): factura de contado o abono ya entregado que el repartidor se apunta en su Caja. */
export interface CobroPosterior {
  rt: string
  rn: number
  vt: string
  vn: number
  factura: string | null
  cliente: string
  total: number
  pagado: number
  forma_pago: string | null
  medio: 'efectivo' | 'tarjeta' | 'talon' | null
  fecha: string
  ruta: string | null
  entregado_en: string | null
  mia: boolean
  /** Venta que nunca estuvo en un reparto (rt = 'SUELTO'). */
  suelto?: boolean
}
// repartidor: solo la oficina (supervisor o caja) lo pasa, para apuntar en la caja de ese repartidor (Rober, 17/12/2026).
export const cobroBuscar = (token: string, texto: string, repartidor?: string | null) =>
  rpc<CobroPosterior[]>('fn_app_rep_cobro_buscar', { p_token: token, p_texto: texto, p_repartidor: repartidor ?? null })
export const cobrosPosteriores = (token: string, repartidor?: string | null) =>
  rpc<CobroPosterior[]>('fn_app_rep_cobros_posteriores', { p_token: token, p_repartidor: repartidor ?? null })
/** medio null = quitársela de la caja. */
export const cobroPosterior = (token: string, c: CobroPosterior, medio: 'efectivo' | 'tarjeta' | 'talon' | null, repartidor?: string | null) =>
  rpc<{ ok: boolean }>('fn_app_rep_cobro_posterior', { p_token: token, p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn, p_medio: medio, p_repartidor: repartidor ?? null })
export const porCobrar = (token: string) => rpc<PorCobrar[]>('fn_app_rep_por_cobrar', { p_token: token })
/** Oficina: validar un abono, factura a cero o nulo (la mercancía ha llegado al almacén). */
export const validarIncidencia = (token: string, c: PorCobrar) =>
  rpc<{ ok: boolean }>('fn_app_rep_validar', { p_token: token, p_tienda: c.rt, p_numero: c.rn, p_vt: c.vt, p_vn: c.vn })

/** Liquidación de la Caja (18/11/2026): lo que un repartidor entrega en administración. */
export interface Liquidacion {
  id: number
  en: string
  esperado: number
  entregado: number
  facturas: number
  /** Cobrado con tarjeta en esta liquidación (no se entrega en mano; «esperado» es solo el efectivo). */
  tarjeta?: number
  /** Talones entregados en esta liquidación (no cuentan en «esperado»). */
  talon?: number
  lineas: { rt: string; rn: number; vt: string; vn: number; factura: string | null; cliente: string | null; importe: number; medio?: 'efectivo' | 'tarjeta' | 'talon' }[]
  nota: string | null
  anulada: boolean
  ruta: string | null
  ruta_nombre: string | null
  repartidor: string | null
}
/** Liquidada en la Caja del ERP pero en GeminisWin todavía sin cobrar: hay que apuntar el cobro allí. */
export interface PorApuntar {
  vt: string
  vn: number
  factura: string | null
  cliente: string | null
  importe: number
  liquidacion: number
  liquidado_en: string
}
/** datafono: total del cierre del datáfono; si no coincide con lo marcado con tarjeta, hace falta nota (22/12/2026). */
export const liquidar = (token: string, filas: PorCobrar[], entregado: number, nota: string | null, descuento = 0, datafono: number | null = null) =>
  rpc<{ ok: boolean; id: number; en: string; esperado: number; tarjeta?: number; datafono?: number | null; entregado: number; facturas: number }>('fn_app_rep_liquidar', {
    p_token: token,
    p_lineas: filas.map((c) => ({ rt: c.rt, rn: c.rn, vt: c.vt, vn: c.vn })),
    p_entregado: entregado,
    p_nota: nota,
    p_descuento: descuento,
    p_datafono: datafono,
  })
export const liquidaciones = (token: string) => rpc<{ liquidaciones: Liquidacion[]; apuntar: PorApuntar[] }>('fn_app_rep_liquidaciones', { p_token: token })
export const anularLiquidacion = (token: string, id: number) => rpc<{ ok: boolean; facturas: number }>('fn_app_rep_liquidacion_anular', { p_token: token, p_id: id })
export const todasLasRutas = (token: string) => rpc<{ supervisor: boolean; hoy?: string; rutas?: RutaOficina[] }>('fn_app_rep_todas', { p_token: token })
export const lineasOficina = (token: string, tienda: string, numero: number) =>
  rpc<LineaOficina[]>('fn_app_rep_todas_lineas', { p_token: token, p_tienda: tienda, p_numero: numero })

/** «He terminado el reparto» (Rober, 26/12/2026): estado y botón. Al terminar ya no se puede cambiar nada sin que la oficina lo reabra. */
export const estadoTerminado = (token: string, tienda: string, numero: number) =>
  rpc<{ terminado_en: string | null; sin_marcar: number }>('fn_app_rep_terminado', { p_token: token, p_tienda: tienda, p_numero: numero })
export const terminarReparto = (token: string, tienda: string, numero: number) =>
  rpc<{ ok: boolean; terminado_en: string }>('fn_app_rep_terminar', { p_token: token, p_tienda: tienda, p_numero: numero })

/** Aviso de ubicación: ¿lo ha leído ya este repartidor? Con aceptar = true deja constancia de la lectura. */
export const avisoUbicacion = (token: string, version: string, aceptar = false) =>
  rpc<{ leido: boolean; leido_en: string | null }>('fn_app_rep_aviso', { p_token: token, p_version: version, p_aceptar: aceptar, p_dispositivo: navigator.userAgent.slice(0, 200) })

export async function cambiarPin(token: string, actual: string, nuevo: string) {
  const r = await rpc<{ ok: boolean; error?: string }>('fn_app_rep_cambiar_pin', { p_token: token, p_actual: actual, p_nuevo: nuevo })
  if (!r.ok) throw new ErrorApp(r.error ?? 'No se pudo cambiar el PIN.')
}

export const posicion = (token: string, tienda: string, numero: number, lat: number, lng: number, precision: number | null) =>
  rpc('fn_app_rep_posicion', { p_token: token, p_tienda: tienda, p_numero: numero, p_lat: lat, p_lng: lng, p_precision: precision })

// ------------------------------------------------------------ Cola (sin cobertura)
export interface Accion {
  id: string
  fn: 'fn_app_rep_marcar' | 'fn_app_rep_orden' | 'fn_app_rep_comprobar'
  args: Record<string, unknown>
  /** De quién es: lo que marca un repartidor nunca se envía a nombre del siguiente que entre en el móvil. */
  rep?: string
  nombre?: string
  /** Sesión con la que se marcó (para enviarlo aunque ya haya salido); vacío si esa sesión ya no vale. */
  token?: string
}

export const cola = (): Accion[] => leer<Accion[]>(K_COLA) ?? []

/** Lo pendiente de este repartidor (lo guardado antes del 19/12/2026 no lleva nombre y cuenta como suyo). */
const esMia = (a: Accion, repartidor?: string) => !a.rep || a.rep === repartidor
export const colaDe = (repartidor: string): Accion[] => cola().filter((a) => esMia(a, repartidor))
/** Lo que otros repartidores dejaron sin enviar en este móvil. */
export function colaDeOtros(repartidor?: string): { nombre: string; n: number }[] {
  const r = new Map<string, { nombre: string; n: number }>()
  for (const a of cola()) {
    if (!a.rep || a.rep === repartidor) continue
    r.set(a.rep, { nombre: a.nombre ?? a.rep, n: (r.get(a.rep)?.n ?? 0) + 1 })
  }
  return [...r.values()]
}

export function encolar(sesion: Sesion, fn: Accion['fn'], args: Record<string, unknown>) {
  const c = cola()
  // Un reordenado nuevo sustituye al anterior pendiente del mismo reparto.
  const filtrada = fn === 'fn_app_rep_orden' ? c.filter((a) => !(a.fn === fn && a.rep === sesion.repartidor && a.args.p_tienda === args.p_tienda && a.args.p_numero === args.p_numero)) : c
  filtrada.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, fn, args, rep: sesion.repartidor, nombre: sesion.nombre, token: sesion.token })
  guardar(K_COLA, filtrada)
}

let enviando = false
/** Envía lo pendiente, en orden. Devuelve los errores de negocio (lo que el servidor rechaza) para avisar. */
export async function enviarCola(sesion: Sesion): Promise<{ pendientes: number; errores: string[]; caducada: boolean }> {
  const quedan = () => colaDe(sesion.repartidor).length
  if (enviando) return { pendientes: quedan(), errores: [], caducada: false }
  enviando = true
  const errores: string[] = []
  try {
    for (;;) {
      const c = colaDe(sesion.repartidor)
      if (!c.length) break
      const a = c[0]
      try {
        await rpc(a.fn, { ...a.args, p_token: sesion.token })
      } catch (e) {
        const err = e as ErrorApp
        if (err.red) break
        if (err.caducada) return { pendientes: c.length, errores, caducada: true }
        errores.push(err.message)
      }
      guardar(K_COLA, cola().filter((x) => x.id !== a.id))
    }
  } finally {
    enviando = false
  }
  return { pendientes: quedan(), errores, caducada: false }
}

/**
 * Envía lo que se quedó sin mandar de quien ya no está en el móvil, con SU sesión: queda a su nombre. Si esa sesión ya no vale,
 * se guarda hasta que ese repartidor vuelva a entrar aquí (nunca se manda a nombre de otro).
 */
export async function enviarDeOtros(actual: Sesion | null): Promise<void> {
  if (enviando) return
  enviando = true
  try {
    for (const a of cola()) {
      if (!a.rep || !a.token || a.rep === actual?.repartidor) continue
      try {
        await rpc(a.fn, { ...a.args, p_token: a.token })
      } catch (e) {
        const err = e as ErrorApp
        if (err.red) return
        if (err.caducada) {
          guardar(K_COLA, cola().map((x) => (x.token === a.token ? { ...x, token: undefined } : x)))
          continue
        }
        // El servidor lo rechaza (ya liquidado, reparto cerrado…): no hay nada que reintentar, pero se lo dice a quien lo marcó.
        guardar(K_AVISOS, [...(leer<AvisoCola[]>(K_AVISOS) ?? []), { rep: a.rep, texto: err.message }].slice(-20))
      }
      guardar(K_COLA, cola().filter((x) => x.id !== a.id))
    }
  } finally {
    enviando = false
  }
}
interface AvisoCola {
  rep: string
  texto: string
}
/** Lo que se rechazó al enviarlo cuando este repartidor ya había salido: se le enseña una vez al volver. */
export function avisosCola(repartidor: string): string[] {
  const todos = leer<AvisoCola[]>(K_AVISOS) ?? []
  const mios = todos.filter((a) => a.rep === repartidor)
  if (mios.length) guardar(K_AVISOS, todos.filter((a) => a.rep !== repartidor))
  return [...new Set(mios.map((a) => a.texto))]
}
