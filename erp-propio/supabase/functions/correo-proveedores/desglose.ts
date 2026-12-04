// Lectura del Excel de DESGLOSE de un expositor surtido (4/12/2026). Formato de Apli («MR12044_ES_….xlsx», uno por expositor):
//   título «MR12044_EXP 12 BOLI ESTAMPADO», «Contenido: 12 unidades»,
//   cabecera REF | EAN | DESCRIPCIÓN | … | TARIFA y la fila del expositor,
//   cabecera REF | EAN | DESCRIPCIÓN | UDS EXPOSITOR | TARIFA | TARIFA TOTAL y una fila por artículo, hasta la fila del total.
// Se busca por los títulos de las columnas, no por posición, para aguantar columnas de más o de menos (y otros proveedores con
// títulos parecidos). Copia IDÉNTICA en supabase/functions/correo-proveedores/desglose.ts (E-milio): si se cambia aquí, cópiala allí.

export interface DesgloseExpositor {
  cab: { referencia: string; ean: string | null; descripcion: string | null; unidades: number | null; tarifa_total: number | null }
  lineas: { referencia: string; ean: string | null; descripcion: string | null; unidades: number; tarifa: number | null }[]
  /** CIF del proveedor si sale en la hoja (pie de página de Apli), para saber de quién es. */
  cif: string | null
}

const txt = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim()
const num = (v: unknown): number | null => {
  const t = txt(v).replace(/[€\s]/g, '')
  if (!t) return null
  const n = Number(t.includes(',') && !t.includes('.') ? t.replace(',', '.') : t.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}
const ean = (v: unknown) => {
  const d = txt(v).replace(/\.0+$/, '').replace(/\D/g, '')
  return d.length >= 8 ? d : null
}

/** Columnas de una fila de títulos; null si no lo es. */
function columnas(fila: unknown[]) {
  const c = { ref: -1, ean: -1, desc: -1, uds: -1, tarifa: -1 }
  fila.forEach((v, i) => {
    const t = txt(v).toUpperCase()
    if (c.ref < 0 && /^REF/.test(t)) c.ref = i
    else if (c.ean < 0 && /EAN|C[OÓ]D.*BARRAS/.test(t)) c.ean = i
    else if (c.desc < 0 && /DESCRIP/.test(t)) c.desc = i
    else if (c.uds < 0 && /^(UDS|UNIDADES|CANT)/.test(t)) c.uds = i
    else if (c.tarifa < 0 && /^(TARIFA|PRECIO|PVD|P\.?\s?TARIFA)/.test(t) && !/TOTAL/.test(t)) c.tarifa = i
  })
  return c.ref >= 0 && (c.tarifa >= 0 || c.uds >= 0) ? c : null
}

export function leerDesglose(filas: unknown[][]): DesgloseExpositor | null {
  let cab: DesgloseExpositor['cab'] | null = null
  let lineas: DesgloseExpositor['lineas'] = []
  let titulo = ''
  let contenido: number | null = null
  let cif: string | null = null
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i] ?? []
    const junto = f.map(txt).filter(Boolean).join(' ')
    if (!titulo && /^[A-Z]{1,4}\d{3,}[_\s-]/i.test(junto)) titulo = junto
    const mc = junto.match(/contenido:?\s*(\d+)\s*(unidades|uds)/i)
    if (mc) contenido = Number(mc[1])
    const c = columnas(f)
    if (!c) continue
    if (c.uds < 0) {
      // Cabecera del expositor: la fila siguiente es el expositor.
      const e = filas[i + 1] ?? []
      if (txt(e[c.ref])) cab = { referencia: txt(e[c.ref]).toUpperCase(), ean: c.ean >= 0 ? ean(e[c.ean]) : null, descripcion: c.desc >= 0 ? txt(e[c.desc]) || null : null, unidades: null, tarifa_total: c.tarifa >= 0 ? num(e[c.tarifa]) : null }
      continue
    }
    // Contenido: hasta la primera fila sin referencia (la del total).
    lineas = []
    for (let j = i + 1; j < filas.length; j++) {
      const l = filas[j] ?? []
      const ref = txt(l[c.ref])
      const u = num(l[c.uds])
      if (!ref) break
      if (u == null || u <= 0) continue
      lineas.push({ referencia: ref.toUpperCase(), ean: c.ean >= 0 ? ean(l[c.ean]) : null, descripcion: c.desc >= 0 ? txt(l[c.desc]) || null : null, unidades: u, tarifa: c.tarifa >= 0 ? num(l[c.tarifa]) : null })
    }
    break
  }
  if (!lineas.length) return null
  // El CIF va en el pie (después de la lista): se busca en toda la hoja.
  for (const f of filas) {
    const mf = f.map(txt).join(' ').match(/C\.?\s?I\.?\s?F\.?:?\s*([A-Z]\d{7}[A-Z0-9]|\d{8}[A-Z])/i)
    if (mf) { cif = mf[1].toUpperCase(); break }
  }
  if (!cab) {
    // Sin fila del expositor: la referencia sale del título («MR12044_EXP 12 BOLI…»).
    const m = titulo.match(/^([A-Z]{1,4}\d{3,})[_\s-]+(.*)$/i)
    if (!m) return null
    cab = { referencia: m[1].toUpperCase(), ean: null, descripcion: m[2] || null, unidades: null, tarifa_total: null }
  }
  cab.unidades = contenido ?? lineas.reduce((s, l) => s + l.unidades, 0)
  return { cab, lineas, cif }
}
