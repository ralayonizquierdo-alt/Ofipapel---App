// Lector de la FACTURA de Integral Informática (mandatelo.com), 20/12/2026.
//
// Para la puerta manual de Gestor 2.0 → «Importar pedido manual»: de esta factura sale el pedido (no al revés), y hacen
// falta datos que el lector de pedidos no da: el IGIC y el PVP recomendado (PVPr) de cada línea, y el número, la fecha,
// la base y el total de la factura. Trabaja sobre las líneas de texto que saca pdf.js (extraerLineasPDF).
//
// Formato actual (decimales con punto): REFERENCIA · COD. BARRAS · DESCRIPCIÓN · CANT. · PRECIO · %DTO1 · %DTO2 · IMPORTE ·
// IGIC · PVPr. En el PDF el PVPr va un pelo más alto que el resto de su fila, así que pdf.js lo da SOLO en la línea de
// encima. PORTES y TICKETRMA vienen sin código de barras.
//
// Segundo formato, también en uso (factura 01 45428, 21/12/2026): decimales con COMA, el PVPr en la misma línea, el IGIC
// sin decimales y las columnas de descuento vacías NO salen (solo aparecen cuando la línea lleva descuento):
//   CR1215 8436049041636 SILLA OFICINA ... 1 455,00 455,00 3 599,00
//   XONB251TCW 6920680844746 CABLE ... 2 2,00 15,00 3,40 7 3,90      (con %DTO 1)

export interface LineaFactura {
  ref: string
  ean: string | null
  descripcion: string
  cantidad: number
  precio: number
  dto1: number
  dto2: number
  importe: number
  igic: number
  pvpr: number | null
  /** La referencia con el trozo que el PDF parte a la línea de abajo («XONB251TCW» + «H»). Solo vale si existe ese código. */
  ref_larga?: string
}
export interface FacturaLeida {
  numero: string
  fecha: string | null
  base: number | null
  total: number | null
  /** Pie de la factura por tipo de IGIC (base, % y cuota), para cuadrar el 3 % y el 7 % por separado. */
  igics: { pct: number; base: number; cuota: number }[]
  lineas: LineaFactura[]
}

const DEC = String.raw`-?\d+\.\d\d`
const RE_LINEA = new RegExp(String.raw`^(\S+)\s+(?:(\d{8,14})\s+)?(.*?)\s*(-?\d+)\s+(${DEC})\s+(${DEC})\s+(${DEC})\s+(${DEC})\s+(${DEC})(?:\s+(${DEC}))?$`)
const COMA = String.raw`-?\d{1,3}(?:\.?\d{3})*,\d\d`
const RE_LINEA_COMA = new RegExp(String.raw`^(\S+)\s+(?:(\d{8,14})\s+)?(.*?)\s*(-?\d+)((?:\s+${COMA}){2,4})\s+(\d{1,2}(?:,\d\d)?)(?:\s+(${COMA}))?$`)
const RE_SOLO = new RegExp(`^(?:${DEC}|${COMA})$`)
/** «1.234,56» o «1234.56» → número. */
const aNum = (x: string): number => Number(x.includes(',') ? x.replace(/\./g, '').replace(',', '.') : x)

export function esFacturaIntegral(lineas: string[]): boolean {
  const t = lineas.join('\n')
  return /INTEGRAL INFORMATICA|MANDATELO|B-?76539642/i.test(t) && /FACTURA NUMERO/i.test(t) && /PVPr/.test(t)
}

/** Devuelve null si no es una factura de Integral en el formato actual o no se le leen líneas. */
export function leerFacturaIntegral(lineas: string[]): FacturaLeida | null {
  if (!esFacturaIntegral(lineas)) return null
  const t = lineas.join('\n')
  const num = /FACTURA NUMERO:\s*(\d+)\s+(\d+)/i.exec(t)
  if (!num) return null
  const fec = /FECHA FACTURA:\s*(\d\d)\/(\d\d)\/(\d{2,4})/i.exec(t)
  const tot = /IMPORTE DEL COBRO:\s*(-?[\d.]*\d[.,]\d\d)(?!\d)/i.exec(t)

  const out: LineaFactura[] = []
  let pvprSuelto: number | null = null
  let enPie = false
  let base = 0
  let hayBase = false
  const igics: { pct: number; base: number; cuota: number }[] = []
  // La línea de debajo de un artículo, si es su continuación: el PDF parte ahí la descripción larga y, cuando la referencia
  // pasa de 10 letras, también su final («XONB251TCW» arriba y «H METRO | BLANCO XO» abajo = XONB251TCWH, el blanco).
  let ultimo: LineaFactura | null = null
  const continua = (l: string): boolean => {
    const u = ultimo
    ultimo = null
    if (!u || l.length > 60 || /[a-záéíóúñ]/.test(l) || /\s\d+\s+\d{1,2}$/.test(l) || /^(ALBAR|FACTURA|SUBTOTAL|REFERENCIA|IMPORTE|CLIENTE|PAG\b)/i.test(l)) return false
    const [t, ...resto] = l.split(' ')
    if (u.ref.length === 10 && /^[A-Z0-9-]{1,6}$/.test(t)) {
      u.ref_larga = u.ref + t
      if (resto.length) u.descripcion = `${u.descripcion} ${resto.join(' ')}`
    } else u.descripcion = `${u.descripcion} ${l}`
    return true
  }
  for (const l of lineas) {
    if (/^SUBTOTAL\b/i.test(l)) { enPie = true; pvprSuelto = null; continue }
    if (/^REFERENCIA\b/i.test(l)) { enPie = false; pvprSuelto = null; continue }
    if (enPie) {
      // Pie: cada tipo de IGIC trae «base  %  cuota» (a veces con el subtotal delante). Solo cuenta si la cuota cuadra.
      const n = l.split(' ')
      if (n.length >= 3 && n.every((x) => RE_SOLO.test(x))) {
        const [b, p, c] = n.slice(-3).map(aNum)
        if (b !== 0 && Math.abs((b * p) / 100 - c) <= 0.02) { base += b; hayBase = true; igics.push({ pct: p, base: b, cuota: c }) }
      }
      continue
    }
    if (RE_SOLO.test(l)) { pvprSuelto = aNum(l); ultimo = null; continue }
    const m = RE_LINEA.exec(l)
    const antes = out.length
    if (m) {
      const pvpr = m[10] != null ? Number(m[10]) : pvprSuelto
      out.push({
        ref: m[1], ean: m[2] ?? null, descripcion: m[3].trim(), cantidad: Number(m[4]), precio: Number(m[5]), dto1: Number(m[6]),
        dto2: Number(m[7]), importe: Number(m[8]), igic: Number(m[9]), pvpr: pvpr ? pvpr : null,
      })
    }
    else {
      const c = RE_LINEA_COMA.exec(l)
      if (c) {
        const d = c[5].trim().split(/\s+/).map(aNum)
        const cantidad = Number(c[4]); const precio = d[0]; const importe = d[d.length - 1]
        const dto1 = d.length >= 3 ? d[1] : 0; const dto2 = d.length === 4 ? d[2] : 0
        // Solo vale si el importe cuadra con cantidad × precio y sus descuentos: así no se cuela una línea mal partida.
        if (Math.abs(cantidad * precio * (1 - dto1 / 100) * (1 - dto2 / 100) - importe) <= 0.02) {
          out.push({ ref: c[1], ean: c[2] ?? null, descripcion: c[3].trim(), cantidad, precio, dto1, dto2, importe,
            igic: aNum(c[6]), pvpr: c[7] != null ? aNum(c[7]) || null : null })
        }
      }
    }
    pvprSuelto = null
    if (out.length > antes) ultimo = out[out.length - 1]
    else continua(l)
  }
  if (!out.length) return null
  const a = fec ? (fec[3].length === 4 ? fec[3] : '20' + fec[3]) : null
  return {
    // Solo el número, sin la serie «01» de delante (Rober, 21/12/2026: «el 01 no hay que ponerlo, solamente 45428»).
    numero: num[2], fecha: fec ? `${a}-${fec[2]}-${fec[1]}` : null,
    base: hayBase ? Math.round(base * 100) / 100 : null, total: tot ? aNum(tot[1]) : null, igics, lineas: out,
  }
}
