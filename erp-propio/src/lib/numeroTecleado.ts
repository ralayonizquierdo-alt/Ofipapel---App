/**
 * Número tecleado a mano → texto que entiende Number(): vale la coma y vale el punto como decimal
 * (Rober, 30/12/2026: «8.89» se guardaba como 889 porque el punto se tomaba siempre por separador de miles).
 * Con coma, los puntos son de miles («1.234,50»). Sin coma, un solo punto es el decimal («8.89») y varios son
 * de miles («1.234.567»).
 */
export function puntoOComa(texto: string): string {
  const s = texto.trim().replace(/\s/g, '')
  if (s.includes(',')) return s.replace(/\./g, '').replace(',', '.')
  return (s.match(/\./g) ?? []).length > 1 ? s.replace(/\./g, '') : s
}
