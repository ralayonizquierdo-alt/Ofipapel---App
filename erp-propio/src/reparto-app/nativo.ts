// App Android de reparto (app-android/, Rober 4/12/2026). La app instalada carga esta misma web, pero con dos diferencias:
//  · El permiso de ubicación lo pide Android (como Google Maps). Así no hay un «No permitir» del navegador escondido que
//    bloquee la web para siempre: el día 4/12 había 6 de 7 móviles así.
//  · La posición sigue llegando con la pantalla apagada: el plugin BackgroundGeolocation arranca un servicio con aviso fijo
//    («Reparto Ofipapel está usando tu ubicación»). El envío al servidor va por CapacitorHttp, el HTTP nativo, porque
//    Android frena las peticiones de la WebView a los 5 minutos en segundo plano.
// Aquí no se importa @capacitor/core: el puente nativo ya mete window.Capacitor en la página. Fuera de la app no hace nada.

type Cap = {
  isNativePlatform?: () => boolean
  isPluginAvailable?: (n: string) => boolean
  nativeCallback: (plugin: string, metodo: string, opciones: unknown, cb: (dato: unknown, error?: { code?: string; message?: string }) => void) => string
  nativePromise: <T>(plugin: string, metodo: string, opciones?: unknown) => Promise<T>
}
const cap = () => (globalThis as { Capacitor?: Cap }).Capacitor

/** ¿Estamos dentro de la app Android instalada con la ubicación nativa? */
export const esAppNativa = () => {
  const c = cap()
  return !!c?.isNativePlatform?.() && !!c.isPluginAvailable?.('BackgroundGeolocation')
}

export interface PosNativa {
  latitude: number
  longitude: number
  accuracy: number | null
  time: number | null
}

/**
 * Vigila la posición con el servicio nativo (también con la pantalla apagada). Devuelve la función que lo para.
 * error 'NOT_AUTHORIZED' = el repartidor ha negado el permiso.
 */
export function vigilarNativo(cada: (p: PosNativa) => void, error: (codigo: string) => void): () => void {
  const c = cap()!
  let id: string | null = null
  let parado = false
  id = c.nativeCallback(
    'BackgroundGeolocation',
    'addWatcher',
    {
      backgroundTitle: 'Reparto Ofipapel',
      backgroundMessage: 'Enviando tu ubicación mientras tienes la ruta abierta.',
      requestPermissions: true,
      stale: false,
      distanceFilter: 30,
    },
    (dato, err) => {
      if (parado) return
      if (err) return error(err.code ?? 'ERROR')
      if (dato) cada(dato as PosNativa)
    },
  )
  return () => {
    parado = true
    if (id) c.nativePromise('BackgroundGeolocation', 'removeWatcher', { id }).catch(() => {})
  }
}

/** Abre los ajustes de la app en Android (para dar el permiso si lo negó). */
export const abrirAjustesNativos = () => cap()?.nativePromise('BackgroundGeolocation', 'openSettings').catch(() => {})

/** RPC de Supabase por el HTTP nativo (no lo frena Android con la app en segundo plano). */
export async function rpcNativa(fn: string, args: Record<string, unknown>) {
  const url = import.meta.env.VITE_SUPABASE_URL as string
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
  await cap()!.nativePromise('CapacitorHttp', 'post', {
    url: `${url}/rest/v1/rpc/${fn}`,
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    data: args,
  })
}
