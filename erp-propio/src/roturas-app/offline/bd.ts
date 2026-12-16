// Modo sin conexión de Almacén: copia del catálogo y cola de peticiones en el propio dispositivo
// (IndexedDB), como en la app original. La cola se envía sola cuando vuelve la red; cada petición
// lleva su clave para que el servidor no la duplique si un envío se repite.
//
// Límite honesto: funciona con el ERP YA ABIERTO en el dispositivo. Si el navegador cierra o recarga
// la página sin red, el ERP no arranca (no hay copia del programa en el móvil), pero lo guardado en
// la cola no se pierde y sale en cuanto se vuelve a abrir con conexión.

import { crearExpediente, obtenerCatalogoOffline, subirDocumentoExpediente, type DatosCrearExpediente } from '../datos'
import type { Articulo, Empleado, Proveedor } from '../dominio/tipos'

const BD = 'erp-devoluciones-offline'
const CATALOGO = 'catalogo'
const COLA = 'cola'
/** El catálogo se da por bueno si se refrescó hace menos de esto. */
const VIGENCIA_MS = 12 * 60 * 60 * 1000

export interface CatalogoLocal {
  articulos: Articulo[]
  proveedores: Proveedor[]
  empleados: Empleado[]
  actualizadoAt: string
}

export type EstadoSincronizacion = 'pendiente' | 'sincronizando' | 'error'

export interface PeticionPendiente {
  localId?: number
  datos: DatosCrearExpediente
  articuloDescripcion: string
  articuloCodigoInterno: string
  proveedorNombre: string
  fotos: File[]
  creadoLocalEn: string
  estado: EstadoSincronizacion
  errorMensaje?: string
  /** Ya creada en el servidor: solo faltan fotos por subir. */
  expedienteId?: string
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const p = indexedDB.open(BD, 1)
    p.onupgradeneeded = () => {
      p.result.createObjectStore(CATALOGO)
      p.result.createObjectStore(COLA, { keyPath: 'localId', autoIncrement: true })
    }
    p.onsuccess = () => ok(p.result)
    p.onerror = () => mal(p.error ?? new Error('Este navegador no deja guardar datos en el dispositivo.'))
  })
}

function operar<T>(almacen: string, modo: IDBTransactionMode, hacer: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return abrir().then(
    (bd) =>
      new Promise<T>((ok, mal) => {
        const t = bd.transaction(almacen, modo)
        const r = hacer(t.objectStore(almacen))
        r.onsuccess = () => ok(r.result)
        r.onerror = () => mal(r.error ?? new Error('Error al guardar en el dispositivo.'))
        t.oncomplete = () => bd.close()
        t.onabort = () => bd.close()
      }),
  )
}

// ------------------------------------------------------------------ Catálogo

export const leerCatalogo = () => operar<CatalogoLocal | undefined>(CATALOGO, 'readonly', (s) => s.get('todo') as IDBRequest<CatalogoLocal | undefined>)

export async function refrescarCatalogo(): Promise<void> {
  const c = await obtenerCatalogoOffline()
  await operar(CATALOGO, 'readwrite', (s) => s.put({ ...c, actualizadoAt: new Date().toISOString() } satisfies CatalogoLocal, 'todo'))
}

/** Refresca solo si hace falta y hay red. Nunca falla: el modo sin conexión no puede depender de esto. */
export async function refrescarCatalogoSiHaceFalta(): Promise<void> {
  if (!navigator.onLine) return
  try {
    const c = await leerCatalogo()
    if (!c || Date.now() - new Date(c.actualizadoAt).getTime() > VIGENCIA_MS) await refrescarCatalogo()
  } catch (e) {
    console.error('refrescarCatalogoSiHaceFalta:', e)
  }
}

// ------------------------------------------------------------------ Cola

export const colaListar = () => operar<PeticionPendiente[]>(COLA, 'readonly', (s) => s.getAll() as IDBRequest<PeticionPendiente[]>)
export const colaAnadir = (p: PeticionPendiente) => operar(COLA, 'readwrite', (s) => s.add(p))
const colaGuardar = (p: PeticionPendiente) => operar(COLA, 'readwrite', (s) => s.put(p))
const colaBorrar = (id: number) => operar(COLA, 'readwrite', (s) => s.delete(id))

const esFalloDeRed = (e: unknown) =>
  !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed/i.test(e instanceof Error ? e.message : String(e))

export interface ResultadoSincronizacion {
  sincronizadas: number
  fallidas: number
}

let sincronizando = false

/**
 * Envía al servidor, una detrás de otra, las peticiones guardadas sin red. Si la red se corta a medias
 * se para y lo que falta se queda guardado; si el servidor rechaza una (p. ej. el artículo ya no
 * existe) queda marcada con el error para que se vea.
 */
export async function sincronizarPendientes(): Promise<ResultadoSincronizacion> {
  if (sincronizando || !navigator.onLine) return { sincronizadas: 0, fallidas: 0 }
  sincronizando = true
  let sincronizadas = 0
  let fallidas = 0
  try {
    for (const inicial of await colaListar()) {
      if (inicial.localId == null) continue
      let item: PeticionPendiente = { ...inicial, estado: 'sincronizando', errorMensaje: undefined }
      await colaGuardar(item)
      try {
        if (!item.expedienteId) {
          const { id } = await crearExpediente({ ...item.datos, creadoOffline: true })
          item = { ...item, expedienteId: id }
          await colaGuardar(item)
        }
        while (item.fotos.length) {
          const fd = new FormData()
          fd.set('expedienteId', item.expedienteId!)
          fd.set('tipo', 'FOTO')
          fd.set('archivo', item.fotos[0])
          await subirDocumentoExpediente(fd)
          item = { ...item, fotos: item.fotos.slice(1) }
          await colaGuardar(item)
        }
        await colaBorrar(inicial.localId)
        sincronizadas++
      } catch (e) {
        if (esFalloDeRed(e)) {
          await colaGuardar({ ...item, estado: 'pendiente' })
          break
        }
        fallidas++
        await colaGuardar({ ...item, estado: 'error', errorMensaje: e instanceof Error ? e.message : 'No se pudo enviar.' })
      }
    }
  } finally {
    sincronizando = false
  }
  return { sincronizadas, fallidas }
}
