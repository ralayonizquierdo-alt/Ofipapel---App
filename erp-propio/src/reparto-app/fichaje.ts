// ¿Ha fichado hoy el repartidor? Fichaje vive en el ERP (/fichaje, migración 20261103_fichaje.sql): se pregunta al
// servidor con el token de la app (fn_app_rep_fichaje_hoy, desde la caja de fichar). La regla (Rober, 03/11/2026): sin fichar la entrada no se
// puede entregar; ver, comprobar u ordenar la ruta, sí. El servidor lo vuelve a comprobar al marcar (fn_app_rep_marcar).
// «sin_vinculo»: en Archivo → Fichaje → Personas nadie tiene enlazado este repartidor (no se bloquea; la app lo avisa).

export type EstadoFichaje = 'trabajando' | 'pausa' | 'sin_fichar' | 'salida' | 'sin_vinculo'

const K_ULTIMO = 'reparto.fichaje.ultimo'

export const hoyCanarias = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Atlantic/Canary', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/**
 * Guarda el último estado conocido. Lo llama también la caja de fichar (al fichar y al mirar), no solo la ruta: si se fichaba
 * desde «Elige tu ruta», aquí seguía «sin fichar» de antes y, al entrar en otra ruta (o sin cobertura), la app volvía a decir
 * «Sin fichar la entrada» aunque ya estuviera fichado (Jesús, 7/12/2026).
 */
export function recordarEstado(repartidor: string, estado: EstadoFichaje) {
  try {
    localStorage.setItem(K_ULTIMO, JSON.stringify({ repartidor, dia: hoyCanarias(), estado }))
  } catch {
    /* sin almacenamiento */
  }
}

/** Último estado comprobado hoy (para seguir sin cobertura si ya había fichado). */
export function estadoGuardado(repartidor: string): EstadoFichaje | null {
  try {
    const u = JSON.parse(localStorage.getItem(K_ULTIMO) ?? 'null') as { repartidor: string; dia: string; estado: EstadoFichaje } | null
    return u && u.repartidor === repartidor && u.dia === hoyCanarias() ? u.estado : null
  } catch {
    return null
  }
}
