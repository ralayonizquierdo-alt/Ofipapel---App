// Estilos (rayas y color de fondo) en el Excel 5.0/95 (BIFF5) para GeminisWin (4/12/2026).
//
// SheetJS 0.18.5 (la versión gratuita) escribe el .xls sin estilos: todas las celdas usan el formato nº 16. Para separar con
// una raya los artículos de cada expositor desglosado y pintar los que no están dados de alta, se añaden 7 formatos de celda
// (XF) detrás de los suyos y se cambia el formato de las celdas de esas filas. El resto del fichero queda byte a byte igual,
// así que GeminisWin lo sigue leyendo como siempre (solo cambia la presentación).
//
// Estilo por fila, como suma de: RAYA_ARRIBA (1) + RAYA_ABAJO (2) + NUEVO (4) + EXPO (8). El formato de la celda es 16 + estilo.
// Formato BIFF5 de XF y BOUNDSHEET: «Microsoft Excel File Format» (OpenOffice.org), apartados 5.115 y 5.95.

export const RAYA_ARRIBA = 1
export const RAYA_ABAJO = 2
export const NUEVO = 4
/** Línea de un expositor desglosado (la del expositor a 0 € y sus artículos): fondo azul claro (Rober, 9/12/2026). */
export const EXPO = 8
/** Celda en formato Texto (@): el código de barras. Si queda en «General», Excel lo convierte en 8,41E+12 al pegarlo (Rober, 21/12/2026). */
export const TEXTO = 16
const FORMATO_TEXTO = 49 // formato «@» de serie en Excel

/** Celdas que van en formato Texto: en la hoja nº `hoja`, la columna `col`, desde la fila `desde` (todo contando desde 0). */
export interface ColumnaTexto { hoja: number; col: number; desde: number }

const XF_BASE = 16 // el formato de celda que usa SheetJS
const AMARILLO = 0x0d // paleta por defecto de Excel: FFFF00
const AZUL_CLARO = 0x2c // paleta por defecto de Excel: 99CCFF
const NEGRO = 0x08
const RAYA = 2 // línea media

interface CfbEntrada { content: Uint8Array | number[]; size?: number }
export interface Cfb {
  read(datos: Uint8Array, op: { type: 'array' }): unknown
  find(cfb: unknown, ruta: string): CfbEntrada | null
  write(cfb: unknown, op: { type: 'array' }): ArrayBuffer | Uint8Array | number[]
}

function xf(estilo: number): Uint8Array {
  const b = new Uint8Array(16)
  const v = new DataView(b.buffer)
  // byte 7: atributos propios de este formato (no heredados): 0x20 bordes, 0x40 fondo
  const fondo = estilo & NUEVO ? AMARILLO : estilo & EXPO ? AZUL_CLARO : 0
  // 0x04 = formato de número propio (bytes 2-3)
  b[7] = (estilo & (RAYA_ARRIBA | RAYA_ABAJO) ? 0x20 : 0) | (fondo ? 0x40 : 0) | (estilo & TEXTO ? 0x04 : 0)
  if (estilo & TEXTO) v.setUint16(2, FORMATO_TEXTO, true)
  // bytes 8-11: color del fondo (bits 0-6), color de trama (7-13), trama (16-21), línea de abajo (22-24) y su color (25-31)
  let a = (fondo || 0x40) | (0x41 << 7) | ((fondo ? 1 : 0) << 16)
  if (estilo & RAYA_ABAJO) a |= (RAYA << 22) | (NEGRO << 25)
  v.setUint32(8, a >>> 0, true)
  // bytes 12-15: línea de arriba (bits 0-2) y su color (9-15)
  v.setUint32(12, estilo & RAYA_ARRIBA ? (RAYA | (NEGRO << 9)) : 0, true)
  return b
}

// El formato Excel 5.0/95 que escribe la librería pierde tildes y Ñ. Donde hacen falta (la descripción web, que se copia y
// pega tal cual) el texto llega con una marca por cada letra con tilde y aquí se cambia por su letra de verdad (Windows-1252).
const TILDES: [string, number][] = [
  ['á', 0xe1], ['é', 0xe9], ['í', 0xed], ['ó', 0xf3], ['ú', 0xfa], ['ü', 0xfc], ['ñ', 0xf1], ['Á', 0xc1], ['É', 0xc9], ['Í', 0xcd], ['Ó', 0xd3],
  ['Ú', 0xda], ['Ü', 0xdc], ['Ñ', 0xd1], ['¿', 0xbf], ['¡', 0xa1], ['º', 0xba], ['ª', 0xaa], ['«', 0xab], ['»', 0xbb], ['×', 0xd7], ['–', 0x96],
  ['·', 0xb7], ['€', 0x80], ['²', 0xb2], ['°', 0xb0],
]
const MARCAS = [1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31]
const MARCA_DE = new Map(TILDES.map(([c], i) => [c, String.fromCharCode(MARCAS[i])]))
const BYTE_DE = new Map(TILDES.map(([, b], i) => [MARCAS[i], b]))
/** Deja el texto listo para una hoja con tildes: cada letra con tilde, por su marca (ver `tildesHoja` en estilarXls). */
export function marcarTildes(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ').replace(/[^\x00-\x7f]/g, (c) => MARCA_DE.get(c) ?? c)
}

const CELDAS = new Set([0x201 /* BLANK */, 0x203 /* NUMBER */, 0x204 /* LABEL */, 0x205 /* BOOLERR */, 0x27e /* RK */])

/** Devuelve el .xls con los estilos aplicados. `estilos`: fila (desde 0) → suma de RAYA_ARRIBA, RAYA_ABAJO y NUEVO. */
export function estilarXls(cfb: Cfb, xls: Uint8Array, estilos: Map<number, number>, texto: ColumnaTexto[] = [], tildesHoja = -1): Uint8Array {
  if (!estilos.size && !texto.length && tildesHoja < 0) return xls
  const libro = cfb.read(xls, { type: 'array' })
  const ent = cfb.find(libro, 'Book') ?? cfb.find(libro, 'Workbook')
  if (!ent) throw new Error('El Excel no tiene el formato esperado.')
  const d = Uint8Array.from(ent.content)
  const dv = new DataView(d.buffer)
  const recs: { t: number; ini: number; fin: number }[] = []
  for (let p = 0; p + 4 <= d.length; ) {
    const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true)
    recs.push({ t, ini: p, fin: p + 4 + l })
    p += 4 + l
  }
  const finGlobal = recs.findIndex((r) => r.t === 0x0a) // EOF del bloque global
  let ultimoXf = -1
  let nXf = 0
  for (let i = 0; i < finGlobal; i++) if (recs[i].t === 0xe0) ((ultimoXf = i), nXf++)
  if (ultimoXf < 0 || nXf !== XF_BASE + 1) throw new Error('El Excel no tiene los formatos esperados.')
  const nuevos: Uint8Array[] = []
  for (let e = 1; e <= 31; e++) {
    const r = new Uint8Array(20)
    new DataView(r.buffer).setUint16(0, 0xe0, true)
    new DataView(r.buffer).setUint16(2, 16, true)
    r.set(xf(e), 4)
    nuevos.push(r)
  }
  const extra = nuevos.length * 20
  const salida = new Uint8Array(d.length + extra)
  const sv = new DataView(salida.buffer)
  let o = 0
  let hoja = 0 // solo la primera hoja («fichero»); la hoja «INFORME» se queda sin estilos
  recs.forEach((r, i) => {
    const ini = o
    if (i > finGlobal && r.t === 0x0a) hoja++
    salida.set(d.subarray(r.ini, r.fin), o)
    o += r.fin - r.ini
    // BOUNDSHEET: la posición de cada hoja se corre lo que ocupan los formatos añadidos
    if (r.t === 0x85) sv.setUint32(ini + 4, sv.getUint32(ini + 4, true) + extra, true)
    if (i > finGlobal && CELDAS.has(r.t)) {
      const fila = sv.getUint16(ini + 4, true), col = sv.getUint16(ini + 6, true)
      let e = hoja === 0 ? (estilos.get(fila) ?? 0) : 0
      if (texto.some((t) => t.hoja === hoja && t.col === col && fila >= t.desde)) e |= TEXTO
      if (e) sv.setUint16(ini + 8, XF_BASE + e, true)
    }
    // LABEL de la hoja con tildes: fila, columna, formato, largo y el texto, un byte por letra
    if (i > finGlobal && r.t === 0x204 && hoja === tildesHoja) {
      const largo = sv.getUint16(ini + 10, true)
      for (let k = ini + 12; k < ini + 12 + largo && k < o; k++) {
        const b = BYTE_DE.get(salida[k])
        if (b) salida[k] = b
      }
    }
    if (i === ultimoXf) for (const n of nuevos) (salida.set(n, o), (o += 20))
  })
  ent.content = salida
  ent.size = salida.length
  const res = cfb.write(libro, { type: 'array' })
  return res instanceof Uint8Array ? res : new Uint8Array(res as ArrayBuffer)
}
