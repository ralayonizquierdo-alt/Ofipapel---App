import { collection, deleteDoc, doc, getDoc, onSnapshot, setDoc, writeBatch } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db } from './firebase'
import { usuarioActual } from './auth'
import { borraJustificante, type Justificante } from './justificantes'

/**
 * Acuerdos, pactos y contratos (Luis, 11/12 y 16/12/2026: «un sitio en la app
 * para guardar acuerdos, pactos, contratos…»).
 *
 * Nació del WhatsApp de Nazaret con la limpieza a 50 €: el acuerdo estaba en el
 * móvil de Luis y en una nota del cuadre, y en ninguna parte se podía ver de un
 * vistazo qué se había pactado con quién y desde cuándo.
 *
 * **Es solo el papel: ningún cálculo lee de aquí.** Lo que un acuerdo cambia en
 * las cuentas (la limpieza a 50 €, el −10 % del efectivo) está programado en su
 * sitio; esta pantalla guarda qué se acordó, cuándo, cómo y el documento que lo
 * respalda.
 *
 * Los documentos (foto del WhatsApp, PDF del contrato) se guardan igual que los
 * justificantes de los cobros —en Firestore, troceados—, así que no hay que
 * activar nada ni pagar Storage. Ver lib/justificantes.ts.
 */

export type ConQuien = 'realestate' | 'soc' | 'gestor' | 'inquilino' | 'otro'
export type ComoSeAcordo = 'telefono' | 'whatsapp' | 'correo' | 'contrato' | 'otro'
export type EstadoAcuerdo = 'vigente' | 'pendiente' | 'caducado'

export interface Acuerdo {
  id: string
  conQuien: ConQuien
  /** El nombre, para un inquilino u «otro»; o la persona de la agencia. */
  nombre?: string
  /** Qué se acordó, en una o dos frases. */
  que: string
  /** Lo demás: matices, a qué apartamentos, lo que dijo el mensaje. */
  detalle?: string
  /** Desde cuándo vale, AAAA-MM-DD. */
  desde?: string
  /** Hasta cuándo, si caduca. */
  hasta?: string
  como: ComoSeAcordo
  estado: EstadoAcuerdo
  documentos: Justificante[]
  creado: string
  por?: string
  cambiado?: string
  cambiadoPor?: string
}

export const COLECCION_ACUERDOS = 'acuerdos'

export const CON_QUIEN: Record<ConQuien, string> = {
  realestate: 'Real Estate (agencia)',
  soc: 'SOC Properties',
  gestor: 'Gestor',
  inquilino: 'Inquilino',
  otro: 'Otro',
}

export const COMO: Record<ComoSeAcordo, string> = {
  telefono: 'De palabra o por teléfono',
  whatsapp: 'WhatsApp',
  correo: 'Correo',
  contrato: 'Contrato firmado',
  otro: 'Otro',
}

export const ESTADO: Record<EstadoAcuerdo, string> = {
  vigente: 'Vigente',
  pendiente: 'Pendiente de confirmar',
  caducado: 'Ya no vale',
}

/** Vigentes primero, luego los pendientes y al final los que ya no valen. */
const ORDEN_ESTADO: Record<EstadoAcuerdo, number> = { vigente: 0, pendiente: 1, caducado: 2 }

export function ordenaAcuerdos(lista: Acuerdo[]): Acuerdo[] {
  return [...lista].sort((a, b) =>
    ORDEN_ESTADO[a.estado] - ORDEN_ESTADO[b.estado]
    // Dentro de cada grupo, el último apuntado arriba: es el que se acaba de añadir y se busca.
    || b.creado.localeCompare(a.creado))
}

/**
 * Los tres que ya se conocían al hacer la pantalla (16/12/2026). Se crean solos
 * la primera vez que alguien la abre y se apunta con una marca (`_sembrado`)
 * que ya se hizo, para que borrar uno no lo haga volver.
 */
const MARCA_SEMILLA = '_sembrado'

export const ACUERDOS_INICIALES: Omit<Acuerdo, 'creado' | 'por'>[] = [
  {
    id: 'inicial-limpieza-50',
    conQuien: 'realestate', nombre: 'Nazaret',
    que: 'Limpieza a 50 € en todos los apartamentos (antes 40 €)',
    detalle: 'Se acordó por teléfono el 18/11/2026 y Nazaret lo confirmó por WhatsApp el 11/12/2026: «la limpieza la '
      + 'cambié a 50 € en todos tus apartamentos desde la conversación telefónica del 18 de noviembre». Cuenta la '
      + 'fecha de la reserva. El Piso 3 no lleva limpieza.',
    desde: '2026-11-18', como: 'whatsapp', estado: 'vigente', documentos: [],
  },
  {
    id: 'inicial-efectivo-10',
    conQuien: 'realestate', nombre: 'Nazaret',
    que: 'Pago en efectivo: −10 % solo sobre la estancia; la limpieza se suma al final sin descuento',
    detalle: 'Nazaret lo confirmó por WhatsApp el 16/12/2026: el descuento lo aplica sobre la ganancia del '
      + 'propietario y la limpieza la agrega al final.',
    como: 'whatsapp', estado: 'vigente', documentos: [],
  },
  {
    id: 'inicial-precio-web',
    conQuien: 'realestate',
    que: 'Precio en Booking = (tarifa + 50 € de limpieza) × 1,30',
    detalle: 'Las dos comisiones del 15 %. El Piso 3 lleva las comisiones pero no la limpieza. Sin IGIC sobre el '
      + 'precio: la agencia solo lo pone en la factura de su comisión, que va a nombre de Luis. Pactado y '
      + 'confirmado por Luis el 02/12/2026.',
    como: 'telefono', estado: 'vigente', documentos: [],
  },
]

async function siembraSiHaceFalta(): Promise<void> {
  const marca = await getDoc(doc(db, COLECCION_ACUERDOS, MARCA_SEMILLA))
  if (marca.exists()) return
  const ahora = new Date().toISOString()
  const por = usuarioActual() ?? undefined
  const lote = writeBatch(db)
  for (const a of ACUERDOS_INICIALES) {
    lote.set(doc(db, COLECCION_ACUERDOS, a.id), limpio({ ...a, creado: ahora, por }))
  }
  lote.set(doc(db, COLECCION_ACUERDOS, MARCA_SEMILLA), { sembrado: ahora, por: por ?? null })
  await lote.commit()
}

/** Firestore no admite `undefined`: se quita antes de guardar. */
function limpio<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T
}

export function useAcuerdos(): { acuerdos: Acuerdo[]; cargando: boolean; error: string } {
  const [acuerdos, setAcuerdos] = useState<Acuerdo[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    siembraSiHaceFalta().catch(() => { /* sin permiso o sin red: se reintenta al volver a abrir */ })
    return onSnapshot(collection(db, COLECCION_ACUERDOS), s => {
      setAcuerdos(ordenaAcuerdos(s.docs
        .filter(d => !d.id.startsWith('_'))
        .map(d => ({ documentos: [], ...d.data() }) as unknown as Acuerdo)))
      setCargando(false)
      setError('')
    }, () => { setCargando(false); setError('No se han podido leer los acuerdos.') })
  }, [])
  return { acuerdos, cargando, error }
}

export function nuevoIdAcuerdo(): string {
  return `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Guarda un acuerdo nuevo o cambiado (el mismo `id` lo sustituye). */
export async function guardaAcuerdo(a: Acuerdo, esNuevo: boolean): Promise<void> {
  const por = usuarioActual() ?? undefined
  const ahora = new Date().toISOString()
  const datos: Acuerdo = esNuevo
    ? { ...a, creado: ahora, por }
    : { ...a, cambiado: ahora, cambiadoPor: por }
  await setDoc(doc(db, COLECCION_ACUERDOS, a.id), limpio(datos))
}

/** Borra el acuerdo y sus documentos. */
export async function borraAcuerdo(a: Acuerdo): Promise<void> {
  await deleteDoc(doc(db, COLECCION_ACUERDOS, a.id))
  await Promise.all(a.documentos.map(d => borraJustificante(d.url).catch(() => {})))
}

/** «18/11/2026». */
export function fechaCorta(iso?: string): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}
