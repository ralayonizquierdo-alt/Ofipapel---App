// Lector del Excel de resultado de una licitación de Vortal («Análisis comparativo», Rober 11/12/2026).
// Cada licitador ocupa un bloque de 4 columnas (Cantidad, Precio Unitario, Precio Total, Comentarios) a partir de la O,
// con su nombre encima; la oferta adjudicada va con fondo amarillo. El nº de expediente y la sección no vienen dentro:
// salen del nombre del fichero (OFCSDACM081126PPMATERIALOFICINAJEFES… → «OFCSDACM 08/1126», material de oficina).
// Sin DOMParser (expresiones regulares) para poder probarlo también fuera del navegador. Ojo: Vortal escribe muchas
// celdas sin referencia («<c s="7">»): la columna es la siguiente a la anterior.

import { crearZip, leerZip } from '../pages/utilidades/zip'

export type Seccion = 'oficina' | 'consumibles' | 'mobiliario'

export interface OfertaLeida {
  licitador: string
  precio: number | null
  total: number | null
  adjudicada: boolean
}
export interface LineaLeida {
  descripcion: string
  unidad: string | null
  cantidad: number | null
  precio_minimo: number | null
  ofertas: OfertaLeida[]
}
export interface LicitacionLeida {
  fichero: string
  expediente: string | null
  fecha: string | null
  seccion: Seccion | null
  departamento: string | null
  corregida: boolean
  origen: 'vortal' | 'comparativa'
  licitadores: string[]
  lineas: LineaLeida[]
}

interface Celda {
  v: string
  fill: string | null
}

const dec = new TextDecoder()

const desescapar = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&')

const textos = (xml: string) => Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (m) => desescapar(m[1])).join('')

function columnaDe(ref: string): number {
  let n = 0
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}
const atributo = (attrs: string, nombre: string) => new RegExp(`\\b${nombre}="([^"]*)"`).exec(attrs)?.[1]

type Rejilla = Map<number, Map<number, Celda>>

/** Libro → hojas (nombre y rejilla fila → columna → celda con valor y color de fondo). Filas y columnas desde 0. */
async function leerHojas(buf: ArrayBuffer): Promise<{ nombre: string; ruta: string; filas: Rejilla }[]> {
  const entradas = leerZip(buf)
  const leer = async (ruta: string) => {
    const e = entradas.find((x) => x.nombre.toLowerCase() === ruta.toLowerCase())
    return e ? dec.decode(await e.leer()) : ''
  }
  const compartidas = Array.from((await leer('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g), (m) => textos(m[1]))
  const estilos = await leer('xl/styles.xml')
  const fills = Array.from((/<fills[^>]*>([\s\S]*?)<\/fills>/.exec(estilos)?.[1] ?? '').matchAll(/<fill>([\s\S]*?)<\/fill>|<fill\/>/g), (m) => {
    const f = m[1] ?? ''
    if (!/patternType="solid"/.test(f)) return null
    return /<fgColor[^>]*rgb="([0-9A-Fa-f]{6,8})"/.exec(f)?.[1]?.toUpperCase().slice(-6) ?? null
  })
  const xfs = Array.from((/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(estilos)?.[1] ?? '').matchAll(/<xf\b([^>]*)/g), (m) => {
    const id = atributo(m[1], 'fillId')
    return id == null ? null : (fills[Number(id)] ?? null)
  })
  const rels = new Map(
    Array.from((await leer('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b([^>]*)/g), (m) => [atributo(m[1], 'Id') ?? '', atributo(m[1], 'Target') ?? ''] as const),
  )
  const hojas = Array.from((await leer('xl/workbook.xml')).matchAll(/<sheet\b([^>]*)/g), (m) => {
    const destino = rels.get(atributo(m[1], 'r:id') ?? '') ?? ''
    return { nombre: desescapar(atributo(m[1], 'name') ?? ''), ruta: destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino.replace(/^\.\//, '') }
  })
  if (!hojas.length) hojas.push({ nombre: 'Hoja1', ruta: 'xl/worksheets/sheet1.xml' })
  const salida: { nombre: string; ruta: string; filas: Rejilla }[] = []
  for (const h of hojas) {
    const hoja = await leer(h.ruta)
    const filas: Rejilla = new Map()
    let numFila = -1
    for (const fm of hoja.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = atributo(fm[1], 'r')
      numFila = r ? Number(r) - 1 : numFila + 1
      const fila = new Map<number, Celda>()
      let col = -1
      for (const cm of (fm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = atributo(cm[1], 'r')
        col = ref ? columnaDe(ref) : col + 1
        const tipo = atributo(cm[1], 't')
        const s = atributo(cm[1], 's')
        const cuerpo = cm[2] ?? ''
        const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1]
        let valor = ''
        if (tipo === 's') valor = compartidas[Number(v)] ?? ''
        else if (tipo === 'inlineStr') valor = textos(cuerpo)
        else if (v != null) valor = desescapar(v)
        fila.set(col, { v: valor.trim(), fill: s != null ? (xfs[Number(s)] ?? null) : null })
      }
      filas.set(numFila, fila)
    }
    salida.push({ nombre: h.nombre, ruta: h.ruta, filas })
  }
  return salida
}

/** Amarillo de «adjudicada» (EEDC82 en Vortal; FFFF00 si se marcó a mano). */
export function esAmarillo(rgb: string | null): boolean {
  if (!rgb) return false
  const r = parseInt(rgb.slice(0, 2), 16)
  const g = parseInt(rgb.slice(2, 4), 16)
  const b = parseInt(rgb.slice(4, 6), 16)
  return r >= 0xd8 && g >= 0xc0 && b <= 0xa0 && r - b >= 0x50
}

const num = (s: string | undefined): number | null => {
  if (s == null || s.trim() === '') return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Datos del nombre del fichero: expediente, fecha (mes), sección y departamento. */
export function datosDelNombre(nombre: string): Pick<LicitacionLeida, 'expediente' | 'fecha' | 'seccion' | 'departamento' | 'corregida'> {
  const base = nombre.replace(/\.[^.]+$/, '').replace(/^[0-9a-f]{8}-/i, '')
  const corregida = /_+mod$/i.test(base)
  const limpio = base
    .replace(/_+mod$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
  // Todas las formas vistas: «OFCSDACM081126PP…», «OFCSDAFJ 17 1225 PP …», «OFCSDACM 15-0526; MAT. …», «OFCSDAFJ040426TAQ…».
  const m = /^\s*((?:OFC|MOB)[A-Z]*)\s*(\d{2})\s*[-/ ]?\s*(\d{2})(\d{2})(.*)$/.exec(limpio)
  if (!m) return { expediente: null, fecha: null, seccion: null, departamento: null, corregida }
  const [, prefijo, num, mes, anio, resto0] = m
  const expediente = `${prefijo} ${num}/${mes}${anio}`
  const fecha = Number(mes) >= 1 && Number(mes) <= 12 ? `20${anio}-${mes}-01` : null
  const resto = resto0.replace(/^[\s;.,-]*(PP\b\s*)?/, '').replace(/^PP(?=[A-Z])/, '')
  const compacto = resto.replace(/[^A-Z0-9]/g, '')
  let seccion: Seccion
  if (prefijo.startsWith('MOB')) seccion = 'mobiliario'
  else if (/^(CONSMYMAT|MAT)/.test(compacto)) seccion = 'oficina'
  else if (/^CONS|TONER|CARTUCH|DATACARD/.test(compacto)) seccion = 'consumibles'
  else seccion = 'oficina'
  const departamento = resto.replace(/PT1\.CMP.*$/, '').replace(/\s+/g, ' ').trim()
  return { expediente, fecha, seccion, departamento: departamento || null, corregida }
}

/** Lee un Excel de resultado de Vortal. Lanza un error si no tiene la forma esperada. */
export async function leerLicitacionVortal(nombre: string, buf: ArrayBuffer): Promise<LicitacionLeida> {
  const filas: Rejilla = (await leerHojas(buf))[0]?.filas ?? new Map()
  const celda = (f: number, c: number) => filas.get(f)?.get(c)
  const texto = (f: number, c: number) => celda(f, c)?.v ?? ''
  // Fila de cabecera de artículos («Line Type | Cod. Artículo | … | Descripción …»).
  let cab = -1
  let colDesc = -1
  for (const [f, fila] of filas) {
    for (const [c, x] of fila) {
      if (x.v === 'Descripción' && Array.from(fila.values()).some((y) => y.v === 'Precio Unitario')) {
        cab = f
        colDesc = c
      }
    }
    if (cab >= 0) break
  }
  if (cab < 0) throw new Error(`${nombre}: no parece el resultado de una licitación de Vortal (falta la cabecera «Descripción / Precio Unitario»).`)
  const fila = filas.get(cab)!
  const colDe = (t: string, desde = 0) => {
    for (const [c, x] of [...fila].sort((a, b) => a[0] - b[0])) if (c >= desde && x.v === t) return c
    return -1
  }
  const colUnidad = colDe('Unidad')
  const colCantidad = colDe('Cantidad')
  const colMin = colDe('Precio Mínimo')
  // Cada licitador: su «Cantidad» de la cabecera tras «Total Adjudicado»; el nombre, en la fila de «Referencia de la Oferta» − 1.
  const colAdj = colDe('Total Adjudicado')
  const inicios = [...fila]
    .filter(([c, x]) => x.v === 'Cantidad' && c > Math.max(colAdj, colCantidad))
    .map(([c]) => c)
    .sort((a, b) => a - b)
  let filaRef = -1
  for (const [f, fl] of filas) if (f < cab && Array.from(fl.values()).some((x) => x.v === 'Referencia de la Oferta')) filaRef = f
  const filaNombres = filaRef > 0 ? filaRef - 1 : -1
  const licitadores = inicios.map((c, i) => {
    let n = ''
    for (let k = c; k < (inicios[i + 1] ?? c + 4) && !n; k++) n = texto(filaNombres, k)
    return n || `Licitador ${i + 1}`
  })
  const lineas: LineaLeida[] = []
  const ultima = Math.max(...filas.keys())
  for (let f = cab + 1; f <= ultima; f++) {
    const desc = texto(f, colDesc)
    if (!desc) continue
    const ofertas: OfertaLeida[] = []
    inicios.forEach((c, i) => {
      const precio = num(texto(f, c + 1))
      const total = num(texto(f, c + 2))
      if (precio == null && total == null) return
      const adjudicada = [c, c + 1, c + 2].some((k) => esAmarillo(celda(f, k)?.fill ?? null))
      ofertas.push({ licitador: licitadores[i], precio, total, adjudicada })
    })
    lineas.push({
      descripcion: desc,
      unidad: colUnidad >= 0 ? texto(f, colUnidad) || null : null,
      cantidad: colCantidad >= 0 ? num(texto(f, colCantidad)) : null,
      precio_minimo: colMin >= 0 ? num(texto(f, colMin)) : null,
      ofertas,
    })
  }
  if (!lineas.length) throw new Error(`${nombre}: no trae artículos.`)
  return { fichero: nombre.replace(/^[0-9a-f]{8}-/i, ''), ...datosDelNombre(nombre), origen: 'vortal', licitadores, lineas }
}

// ── Comparativa antigua (el Excel que se llevaba a mano) ─────────────────────────────────────────────────────────
// Una hoja por sección («Material de Oficina», «Consumibles», «Mobiliario»), y en cada una bloques que empiezan por
// una fila con el expediente («OFCSDAER 10/0324») seguidos de sus artículos. Dos formas a lo largo del tiempo:
//  · antigua: A descripción, B unidad, C cantidad, D precio mínimo y cada licitador en 3 columnas (cantidad, precio,
//    total) desde la E, con su nombre en la fila 1 (o encima, en la fila del expediente, si cambia).
//  · desde finales de 2025 (copiada de Vortal): precio mínimo en la F y los licitadores desde la K de 4 en 4, con el
//    nombre en la fila del expediente.
//  Mobiliario antiguo: B cantidad, C precio mínimo, Ofipapel en la D y los demás donde diga la fila del expediente.
const OFIPAPEL = 'SUMINISTROS DE OFICINA OFIPAPEL, S.L.'
const HOJAS_COMPARATIVA: Record<string, Seccion> = { 'material de oficina': 'oficina', consumibles: 'consumibles', mobiliario: 'mobiliario' }

function esComparativa(hojas: { nombre: string }[]) {
  return hojas.filter((h) => HOJAS_COMPARATIVA[h.nombre.trim().toLowerCase()]).length >= 2
}

function leerComparativa(fichero: string, hojas: { nombre: string; filas: Rejilla }[]): LicitacionLeida[] {
  const salida: LicitacionLeida[] = []
  const reCab = /^\s*((?:OFC|MOB)[A-Z]*)\s*(\d+R?)\s*[/ ]\s*(\d{3,4})\b(.*)$/i
  for (const h of hojas) {
    const seccion = HOJAS_COMPARATIVA[h.nombre.trim().toLowerCase()]
    if (!seccion) continue
    const f = h.filas
    const t = (r: number, c: number) => f.get(r)?.get(c)?.v ?? ''
    const fila1 = new Map<number, string>()
    for (let c = 1; c <= 21; c++) if (t(0, c)) fila1.set(c, t(0, c))
    const ultima = Math.max(...f.keys())
    const cabeceras: number[] = []
    for (let r = 2; r <= ultima; r++) {
      if (!/^\s*(OFC|MOB)/i.test(t(r, 0))) continue
      let conNumero = false
      for (let c = 1; c <= 7; c++) if (num(t(r, c)) != null) conNumero = true
      if (!conNumero) cabeceras.push(r)
    }
    cabeceras.push(ultima + 1)
    for (let i = 0; i < cabeceras.length - 1; i++) {
      const r0 = cabeceras[i]
      const crudo = t(r0, 0)
      const m = reCab.exec(crudo)
      let expediente = crudo.replace(/\s+/g, ' ').trim().toUpperCase()
      let fecha: string | null = null
      if (m) {
        const sec = /^\d+$/.test(m[2]) ? m[2].padStart(2, '0') : m[2].toUpperCase().padStart(3, '0')
        const mmaa = m[3].padStart(4, '0')
        expediente = `${m[1].toUpperCase()} ${sec}/${mmaa}`
        const mes = Number(mmaa.slice(0, 2))
        if (mes >= 1 && mes <= 12) fecha = `20${mmaa.slice(2)}-${mmaa.slice(0, 2)}-01`
      }
      const enCab = new Map<number, string>()
      for (let c = 1; c <= 21; c++) if (t(r0, c)) enCab.set(c, t(r0, c))
      const nuevo = [...enCab.keys()].some((c) => c >= 10)
      let cols: Map<number, string>
      let cCant: number
      let cMin: number
      let cUni: number | null
      if (seccion === 'mobiliario' && !nuevo) {
        cols = new Map(enCab)
        if (!cols.has(3)) cols.set(3, OFIPAPEL)
        ;[cCant, cMin, cUni] = [1, 2, null]
      } else if (nuevo) {
        cols = enCab
        ;[cCant, cMin, cUni] = [2, 5, 1]
      } else {
        cols = new Map([...fila1, ...enCab])
        ;[cCant, cMin, cUni] = [2, 3, 1]
      }
      const lineas: LineaLeida[] = []
      for (let r = r0 + 1; r < cabeceras[i + 1]; r++) {
        const desc = t(r, 0)
        if (!desc) continue
        const ofertas: OfertaLeida[] = []
        for (const [c, nombre] of [...cols].sort((a, b) => a[0] - b[0])) {
          const precio = num(t(r, c + 1))
          const total = num(t(r, c + 2))
          if (precio == null && total == null) continue
          const adjudicada = [c, c + 1, c + 2].some((k) => esAmarillo(f.get(r)?.get(k)?.fill ?? null))
          // Un nombre que es solo la forma jurídica («S.L.») es un licitador que se quedó sin nombre al copiar.
          const lic = /^(S\.?\s*L\.?\s*U?\.?|SLU?)$/i.test(nombre) ? 'Licitador sin nombre' : nombre
          if (ofertas.some((o) => o.licitador === lic)) continue
          ofertas.push({ licitador: lic, precio, total, adjudicada })
        }
        if (!ofertas.length) continue
        lineas.push({
          descripcion: desc,
          unidad: cUni != null ? t(r, cUni) || null : null,
          cantidad: num(t(r, cCant)),
          precio_minimo: num(t(r, cMin)),
          ofertas,
        })
      }
      if (!lineas.length) continue
      const licitadores = [...new Set(lineas.flatMap((l) => l.ofertas.map((o) => o.licitador)))]
      salida.push({ fichero, expediente, fecha, seccion, departamento: null, origen: 'comparativa', corregida: /RECTIFICACI/i.test(m?.[4] ?? ''), licitadores, lineas })
    }
  }
  // Repetidos: si es el mismo contenido (copiado en dos hojas, o la rectificación igual que el original) se queda uno
  // (en consumibles si estaba en las dos); si es distinto, el segundo pasa a «… (2)».
  const firma = (x: LicitacionLeida) => JSON.stringify(x.lineas.map((l) => [l.descripcion, l.cantidad, l.ofertas.map((o) => [o.licitador, o.precio])]))
  const porExp = new Map<string, LicitacionLeida>()
  for (const x of salida) {
    const previa = porExp.get(x.expediente!)
    if (previa) {
      if (firma(previa) === firma(x)) {
        if (x.seccion === 'consumibles') previa.seccion = 'consumibles'
        continue
      }
      let k = 2
      while (porExp.has(`${x.expediente} (${k})`)) k++
      x.expediente = `${x.expediente} (${k})`
    }
    porExp.set(x.expediente!, x)
  }
  return [...porExp.values()]
}

/** Lee lo que se suba: un Excel de Vortal, la comparativa antigua o un ZIP con Excel de Vortal dentro. */
export async function leerFicheroLicitaciones(nombre: string, buf: ArrayBuffer): Promise<LicitacionLeida[]> {
  const entradas = leerZip(buf)
  if (!entradas.some((e) => e.nombre.toLowerCase() === 'xl/workbook.xml')) {
    const salida: LicitacionLeida[] = []
    for (const e of entradas.filter((x) => /\.xlsx$/i.test(x.nombre) && !/(^|\/)(__MACOSX|~\$)/.test(x.nombre))) {
      const datos = await e.leer()
      const copia = datos.buffer.slice(datos.byteOffset, datos.byteOffset + datos.byteLength) as ArrayBuffer
      salida.push(...(await leerFicheroLicitaciones(e.nombre.split('/').pop()!, copia)))
    }
    if (!salida.length) throw new Error(`${nombre}: el ZIP no trae ningún Excel.`)
    return salida
  }
  const hojas = await leerHojas(buf)
  if (esComparativa(hojas)) return leerComparativa(nombre.replace(/^[0-9a-f]{8}-/i, ''), hojas)
  return [await leerLicitacionVortal(nombre, buf)]
}

// ── Lista de precios de una licitación nueva (lo que se descarga de Vortal para ofertar) ─────────────────────────
// «Lista de precios»: cabecera Level | Unique Identifier | … | Description | Qty | Unit | Price per Unit | … | Buyer Notes.
export interface LineaPedida {
  orden: number
  id: string | null
  descripcion: string
  cantidad: number | null
  unidad: string | null
  notas: string | null
  /** Dónde va el precio en el fichero de Vortal, para devolvérselo relleno. */
  hueco: { hoja: string; fila: number; col: number } | null
}

const numeroEs = (s: string | undefined) => {
  if (s == null || s.trim() === '') return null
  const t = s.trim()
  const n = Number(/,\d{1,3}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) ? n : null
}

/** Lee la lista de precios a ofertar. Lanza un error si no tiene la forma esperada. */
export async function leerListaPrecios(nombre: string, buf: ArrayBuffer): Promise<LineaPedida[]> {
  for (const h of await leerHojas(buf)) {
    for (const [f, fila] of h.filas) {
      const col = (re: RegExp) => [...fila].find(([, x]) => re.test((x.v ?? '').trim()))?.[0]
      const cDesc = col(/^(Description|Descripci[oó]n)$/i)
      const cQty = col(/^(Qty|Cantidad)$/i)
      if (cDesc == null || cQty == null) continue
      const cUnit = col(/^(Unit|Unidad)$/i)
      const cId = col(/^(Unique Identifier|Identificador)/i)
      const cNotas = col(/^(Buyer Notes|Notas)/i)
      const cPrecio = col(/^(Price per Unit|Precio (por )?unidad|Precio unitario)$/i)
      const salida: LineaPedida[] = []
      for (const [n2, fila2] of [...h.filas].filter(([n]) => n > f).sort((a, b) => a[0] - b[0])) {
        const v = (c: number | undefined) => (c == null ? undefined : fila2.get(c)?.v)
        const descripcion = (v(cDesc) ?? '').replace(/\s+/g, ' ').trim()
        if (!descripcion) continue
        salida.push({
          orden: salida.length + 1,
          id: v(cId)?.trim() || null,
          descripcion,
          cantidad: numeroEs(v(cQty)),
          unidad: v(cUnit)?.trim() || null,
          notas: v(cNotas)?.trim() || null,
          hueco: cPrecio != null ? { hoja: h.ruta, fila: n2, col: cPrecio } : null,
        })
      }
      if (salida.length) return salida
    }
  }
  throw new Error(`${nombre}: no encuentro la lista de artículos (columnas «Description» y «Qty»).`)
}

const letraDe = (col: number) => {
  let s = ''
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/**
 * Devuelve el mismo fichero de Vortal con «Price per Unit» relleno (número, con el formato de la columna de al lado).
 * Solo toca esas celdas: el resto del libro va tal cual, para que Vortal lo reconozca al volver a subirlo.
 */
export async function rellenarListaPrecios(buf: ArrayBuffer, precios: { hueco: NonNullable<LineaPedida['hueco']>; precio: number }[]): Promise<Blob> {
  const entradas = leerZip(buf)
  const porHoja = new Map<string, typeof precios>()
  for (const p of precios) porHoja.set(p.hueco.hoja, [...(porHoja.get(p.hueco.hoja) ?? []), p])
  const ficheros: { nombre: string; contenido: Uint8Array }[] = []
  for (const e of entradas) {
    let datos = await e.leer()
    const cambios = [...porHoja].find(([ruta]) => ruta.toLowerCase() === e.nombre.toLowerCase())?.[1]
    if (cambios) {
      let xml = dec.decode(datos)
      for (const { hueco, precio } of cambios) {
        const fila = hueco.fila + 1
        const ref = `${letraDe(hueco.col)}${fila}`
        const re = new RegExp(`<row\\b[^>]*\\br="${fila}"[^>]*?(?:/>|>([\\s\\S]*?)</row>)`)
        const m = re.exec(xml)
        if (!m) throw new Error(`No encuentro la fila ${fila} en el fichero de Vortal.`)
        const celdas = Array.from((m[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g), (c) => ({ xml: c[0], ref: atributo(c[1], 'r') }))
        if (celdas.some((c) => !c.ref)) throw new Error(`La fila ${fila} del fichero de Vortal tiene celdas sin referencia: no sé dónde va el precio.`)
        const estilo = atributo(/<c\b([^>]*)/.exec(celdas.find((c) => columnaDe(c.ref!) === hueco.col - 2)?.xml ?? '')?.[1] ?? '', 's')
        const nueva = `<c r="${ref}"${estilo ? ` s="${estilo}"` : ''}><v>${Math.round(precio * 10000) / 10000}</v></c>`
        const resto = celdas.filter((c) => columnaDe(c.ref!) !== hueco.col)
        const i = resto.findIndex((c) => columnaDe(c.ref!) > hueco.col)
        const final = i < 0 ? [...resto.map((c) => c.xml), nueva] : [...resto.slice(0, i).map((c) => c.xml), nueva, ...resto.slice(i).map((c) => c.xml)]
        const apertura = /^<row\b[^>]*?(?=\/?>)/.exec(m[0])![0]
        xml = xml.slice(0, m.index) + `${apertura}>${final.join('')}</row>` + xml.slice(m.index + m[0].length)
      }
      datos = new TextEncoder().encode(xml)
    }
    ficheros.push({ nombre: e.nombre, contenido: datos })
  }
  return crearZip(ficheros)
}
