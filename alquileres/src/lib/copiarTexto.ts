/**
 * Copiar al portapapeles en cualquier navegador.
 *
 * `navigator.clipboard` necesita un permiso que algunos navegadores tienen
 * denegado (el que va dentro de Claude, los de Facebook o Instagram): fallaba y
 * no se copiaba nada (Luis, 31/12/2026, la conformidad de unas reservas). El
 * método de siempre, `execCommand('copy')`, no pide permiso si sale de un clic.
 */
export function copiaClasica(partes: Record<string, string>): boolean {
  const antes = document.activeElement as HTMLElement | null
  const ta = document.createElement('textarea')
  ta.value = partes['text/plain'] ?? ' '
  ta.readOnly = true
  ta.style.position = 'fixed'
  ta.style.top = '0'
  ta.style.opacity = '0'
  let puesto = false
  const alCopiar = (e: ClipboardEvent) => {
    if (!e.clipboardData) return
    for (const [tipo, valor] of Object.entries(partes)) e.clipboardData.setData(tipo, valor)
    e.preventDefault()
    e.stopImmediatePropagation()
    puesto = true
  }
  document.addEventListener('copy', alCopiar, true)
  try {
    document.body.appendChild(ta)
    ta.focus({ preventScroll: true })
    ta.select()
    return document.execCommand('copy') && puesto
  } catch {
    return false
  } finally {
    document.removeEventListener('copy', alCopiar, true)
    ta.remove()
    antes?.focus?.({ preventScroll: true })
  }
}

/** Devuelve si se ha copiado de verdad: quien llama tiene que decirlo si no. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    return copiaClasica({ 'text/plain': texto })
  }
}
