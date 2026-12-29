import { useEffect, useState } from 'react'
import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { db, stripUndef } from './firebase'

/**
 * Una colección de Firestore en tiempo real, para lo que no vive en
 * DataContext (locales, Lu&Car): así solo se pide cuando se abre la pantalla
 * que la usa, y una colección a la que no se tiene acceso (Lu&Car para Rober)
 * no tumba la carga del resto de la app.
 */
export function useColeccion<T>(nombre: string, activa = true): { datos: T[]; cargando: boolean; error: string | null } {
  const [datos, setDatos] = useState<T[]>([])
  const [cargando, setCargando] = useState(activa)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!activa) return
    return onSnapshot(collection(db, nombre),
      s => { setDatos(s.docs.map(d => d.data() as T)); setCargando(false); setError(null) },
      err => {
        console.error(`[useColeccion] No se ha podido leer «${nombre}»`, err)
        const codigo = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : ''
        setError(codigo === 'permission-denied'
          ? 'No hay permiso para leer estos datos. Hay que publicar las reglas nuevas en Firebase (ver la Operativa).'
          : `No se han podido leer los datos${codigo ? ` (${codigo})` : ''}.`)
        setCargando(false)
      })
  }, [nombre, activa])
  return { datos, cargando, error }
}

export async function guardaEn<T extends { id: string }>(nombre: string, item: T): Promise<void> {
  await setDoc(doc(db, nombre, item.id), stripUndef(item))
}

export async function borraDe(nombre: string, id: string): Promise<void> {
  await deleteDoc(doc(db, nombre, id))
}
