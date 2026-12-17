import { collection, doc, getDoc, onSnapshot, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { db } from './firebase'
import { usuarioActual } from './auth'

/**
 * La lista de pendientes del Dashboard (Luis, 17/12/2026: «este recordatorio
 * tuyo y mío en el Dashboard»): lo que queda por hacer, a la vista al abrir la
 * app. Lo hecho no se borra: se marca y se guarda abajo, por si hay que
 * deshacerlo.
 */
export interface Pendiente {
  id: string
  texto: string
  creado: string
  por?: string
  /** Cuándo se marcó como hecho; sin esto, sigue pendiente. */
  hecho?: string
  hechoPor?: string
}

export const COLECCION_PENDIENTES = 'pendientes'

const MARCA_SEMILLA = '_sembrado'

/** Lo que quedaba el 17/12/2026. Se crea una sola vez; la marca impide que vuelva lo ya hecho. */
const INICIALES: { id: string; texto: string }[] = [
  { id: 'inicial-enviar', texto: 'Enviar las conformidades del 105 y del 106, y las reclamaciones del 204 (40 €), el 105 (10 €) y el 402 (66,34 €)' },
  { id: 'inicial-steffen', texto: 'Banco: comprobar los 519,34 € de Steffen, del Arenal' },
  { id: 'inicial-soc', texto: 'SOC: el neto del Arenal del 12/12 (4.612 € o 4.712 €) y las estancias de oct–nov que no salen en su informe' },
  { id: 'inicial-gestor', texto: 'Gestor: revisar las diferencias de 2026 con su hoja' },
]

async function siembraSiHaceFalta(): Promise<void> {
  const marca = await getDoc(doc(db, COLECCION_PENDIENTES, MARCA_SEMILLA))
  if (marca.exists()) return
  const ahora = new Date().toISOString()
  const por = usuarioActual() ?? null
  const lote = writeBatch(db)
  INICIALES.forEach((p, i) => {
    // Un milisegundo de diferencia para que salgan en este orden.
    const creado = new Date(Date.parse(ahora) + i).toISOString()
    lote.set(doc(db, COLECCION_PENDIENTES, p.id), { ...p, creado, por })
  })
  lote.set(doc(db, COLECCION_PENDIENTES, MARCA_SEMILLA), { sembrado: ahora, por })
  await lote.commit()
}

export function usePendientes(): { pendientes: Pendiente[]; hechos: Pendiente[]; error: string } {
  const [lista, setLista] = useState<Pendiente[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    siembraSiHaceFalta().catch(() => { /* sin red o sin permiso: se reintenta al volver a abrir */ })
    return onSnapshot(collection(db, COLECCION_PENDIENTES), s => {
      setLista(s.docs.filter(d => !d.id.startsWith('_')).map(d => d.data() as Pendiente))
      setError('')
    }, () => setError('No se ha podido leer la lista de pendientes.'))
  }, [])
  return {
    // En el orden en que se apuntaron; lo hecho, lo último hecho arriba.
    pendientes: lista.filter(p => !p.hecho).sort((a, b) => a.creado.localeCompare(b.creado)),
    hechos: lista.filter(p => p.hecho).sort((a, b) => (b.hecho ?? '').localeCompare(a.hecho ?? '')),
    error,
  }
}

export async function anadePendiente(texto: string): Promise<void> {
  const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  await setDoc(doc(db, COLECCION_PENDIENTES, id), {
    id, texto: texto.trim(), creado: new Date().toISOString(), por: usuarioActual() ?? null,
  })
}

export async function marcaHecho(p: Pendiente, hecho: boolean): Promise<void> {
  await updateDoc(doc(db, COLECCION_PENDIENTES, p.id), hecho
    ? { hecho: new Date().toISOString(), hechoPor: usuarioActual() ?? null }
    : { hecho: null, hechoPor: null })
}
