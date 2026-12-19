import { MINIMA } from './minima'

// Versión nueva de la app de reparto. Tiene su propia publicación (vite.repartidor.config.ts): version-repartidor.json dice qué
// fichero toca, y solo cambia cuando cambia Reparto, no con cada cambio del ERP.

/** Fichero de la app que está abierto ahora («repartidor-AbC123.js»). */
export const entradaAbierta = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.src.split('/').pop() ?? null

/** ¿Hay otra versión publicada? «urgente» = no puede esperar a que se cierre la ruta. null = no se sabe (sin cobertura). */
export async function versionNueva(): Promise<{ entrada: string; urgente: boolean } | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version-repartidor.json`, { cache: 'no-store' })
    if (!r.ok) return null
    const v = (await r.json()) as { entrada?: string; minima?: number }
    if (!v.entrada || v.entrada === entradaAbierta()) return null
    return { entrada: v.entrada, urgente: (v.minima ?? 0) > MINIMA }
  } catch {
    return null
  }
}

const K = 'reparto.recargada'
/** Recarga para coger la versión nueva; una sola vez por versión, para no quedarse recargando en bucle si algo va mal. */
export function recargarA(entrada: string) {
  try {
    if (sessionStorage.getItem(K) === entrada) return
    sessionStorage.setItem(K, entrada)
  } catch {
    return
  }
  window.location.reload()
}
