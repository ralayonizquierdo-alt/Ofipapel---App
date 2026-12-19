// Batería y datos de los móviles: lo que se pregunta cada cierto tiempo solo se pregunta con la app a la vista.

/**
 * Repite fn cada `ms` con la app a la vista. Con la pantalla apagada no pregunta nada, y al volver pregunta enseguida si hace al
 * menos `alVolver` ms de la última vez (desbloquear el móvil muchas veces seguidas no repite la consulta). Devuelve cómo pararlo.
 */
export function cadaVisible(fn: () => void, ms: number, alVolver = 10_000): () => void {
  let ultima = Date.now()
  const correr = () => {
    ultima = Date.now()
    fn()
  }
  const visible = () => document.visibilityState === 'visible'
  const t = setInterval(() => visible() && correr(), ms)
  const vis = () => {
    if (visible() && Date.now() - ultima >= alVolver) correr()
  }
  document.addEventListener('visibilitychange', vis)
  return () => {
    clearInterval(t)
    document.removeEventListener('visibilitychange', vis)
  }
}
