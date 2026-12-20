// Lector de la FACTURA de Integral Informática (mandatelo.com), 20/12/2026.
//
// Para la puerta manual de Gestor 2.0 → «Importar pedido manual»: de esta factura sale el pedido (no al revés), y hacen
// falta datos que el lector de pedidos no da: el IGIC y el PVP recomendado (PVPr) de cada línea, y el número, la fecha,
// la base y el total de la factura. Trabaja sobre las líneas de texto que saca pdf.js (extraerLineasPDF).
//
// Formato actual (decimales con punto): REFERENCIA · COD. BARRAS · DESCRIPCIÓN · CANT. · PRECIO · %DTO1 · %DTO2 · IMPORTE ·
// IGIC · PVPr. En el PDF el PVPr va un pelo más alto que el resto de su fila, así que pdf.js lo da SOLO en la línea de
// encima. PORTES y TICKETRMA vienen sin código de barras. El formato de 2023 (decimales con coma) no se lee aquí.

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
}
export interface FacturaLeida {
  numero: string
  fecha: string | null
  base: number | null
  total: number | null
  lineas: LineaFactura[]
}

const DEC = String.raw`-?\d+\.\d\d`
const RE_LINEA = new RegExp(String.raw`^(\S+)\s+(?:(\d{8,14})\s+)?(.*?)\s*(-?\d+)\s+(${DEC})\s+(${DEC})\s+(${DEC})\s+(${DEC})\s+(${DEC})(?:\s+(${DEC}))?$`)
const RE_SOLO = new RegExp(`^${DEC}$`)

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
  const tot = /IMPORTE DEL COBRO:\s*(-?\d+\.\d\d)\b/i.exec(t)

  const out: LineaFactura[] = []
  let pvprSuelto: number | null = null
  let enPie = false
  let base = 0
  let hayBase = false
  for (const l of lineas) {
    if (/^SUBTOTAL\b/i.test(l)) { enPie = true; pvprSuelto = null; continue }
    if (/^REFERENCIA\b/i.test(l)) { enPie = false; pvprSuelto = null; continue }
    if (enPie) {
      // Pie: cada tipo de IGIC trae «base  %  cuota» (a veces con el subtotal delante). Solo cuenta si la cuota cuadra.
      const n = l.split(' ')
      if (n.length >= 3 && n.every((x) => RE_SOLO.test(x))) {
        const [b, p, c] = n.slice(-3).map(Number)
        if (b !== 0 && Math.abs((b * p) / 100 - c) <= 0.02) { base += b; hayBase = true }
      }
      continue
    }
    if (RE_SOLO.test(l)) { pvprSuelto = Number(l); continue }
    const m = RE_LINEA.exec(l)
    if (m) {
      const pvpr = m[10] != null ? Number(m[10]) : pvprSuelto
      out.push({
        ref: m[1], ean: m[2] ?? null, descripcion: m[3].trim(), cantidad: Number(m[4]), precio: Number(m[5]), dto1: Number(m[6]),
        dto2: Number(m[7]), importe: Number(m[8]), igic: Number(m[9]), pvpr: pvpr ? pvpr : null,
      })
    }
    pvprSuelto = null
  }
  if (!out.length) return null
  const a = fec ? (fec[3].length === 4 ? fec[3] : '20' + fec[3]) : null
  return {
    numero: `${num[1]} ${num[2]}`, fecha: fec ? `${a}-${fec[2]}-${fec[1]}` : null,
    base: hayBase ? Math.round(base * 100) / 100 : null, total: tot ? Number(tot[1]) : null, lineas: out,
  }
}
