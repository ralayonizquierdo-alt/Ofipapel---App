// Lector de .xlsx/.xlsm por streaming (3/12/2026). Las tarifas grandes, como la de FILA (1,1 MB) o la de Hamelin
// (9 MB), agotaban la memoria de la Edge Function con SheetJS, que monta un objeto por celda de todo el libro.
// Este lector descomprime solo la hoja que hace falta, a trozos y con el descompresor nativo (poca CPU: el límite de la
// función son 2 s), y de cada fila guarda solo las columnas que se piden.
// Filas y columnas se cuentan desde el inicio de <dimension>, como hace SheetJS con sheet_to_json, para que los formatos
// de columnas ya confirmados sigan valiendo (comprobado: mismas filas y celdas que SheetJS).

type Celda = string | number | boolean | null
type Entrada = { metodo: number; inicio: number; tam: number }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const entidades = (t: string) =>
  t.indexOf('&') < 0
    ? t
    : t.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
        e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()],
      )
// Un trozo sacado con slice puede tener vivo todo el bloque de XML del que sale (V8 no copia las subcadenas largas).
const suelto = (t: string) => (t.length < 13 ? t : (t + ' ').slice(0, -1))

/** Texto de un <si> o <is>: todos los <t>, sin la fonética (<rPh>). */
const textoRico = (xml: string) => {
  const x = xml.indexOf('<rPh') >= 0 ? xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '') : xml
  let s = ''
  for (let p = x.indexOf('<t'); p >= 0; p = x.indexOf('<t', p)) {
    const c = x.charCodeAt(p + 2)
    const fin = x.indexOf('>', p)
    if (fin < 0) break
    if (c !== 62 && c !== 32) { p = fin; continue } // <tag…> que no es <t>
    if (x.charCodeAt(fin - 1) === 47) { p = fin; continue } // <t/>
    const cierre = x.indexOf('</t>', fin)
    if (cierre < 0) break
    s += x.slice(fin + 1, cierre)
    p = cierre + 4
  }
  return suelto(entidades(s))
}

const colNum = (t: string, desde: number) => {
  let n = 0
  for (let i = desde; i < t.length; i++) {
    const c = t.charCodeAt(i)
    if (c < 65 || c > 90) break
    n = n * 26 + (c - 64)
  }
  return n - 1
}
const atributo = (tag: string, nombre: string) => {
  const i = tag.indexOf(` ${nombre}="`)
  if (i < 0) return null
  const ini = i + nombre.length + 3
  return tag.slice(ini, tag.indexOf('"', ini))
}

/** Índice del zip (directorio central). */
function indiceZip(b: Uint8Array): Map<string, Entrada> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let eocd = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('El Excel está dañado (no es un .xlsx válido).')
  const total = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const mapa = new Map<string, Entrada>()
  for (let k = 0; k < total && dv.getUint32(p, true) === 0x02014b50; k++) {
    const metodo = dv.getUint16(p + 10, true)
    const tam = dv.getUint32(p + 20, true)
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const nombre = dec.decode(b.subarray(p + 46, p + 46 + nl))
    if (tam === 0xffffffff || local === 0xffffffff) throw new Error('Excel en formato ZIP64: demasiado grande para cargarlo solo.')
    const inicio = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true)
    mapa.set(nombre, { metodo, inicio, tam })
    p += 46 + nl + el + cl
  }
  return mapa
}

/** Recorre una entrada del zip a trozos de texto. `trozo` devuelve false para parar (no se descomprime el resto). */
async function recorrer(b: Uint8Array, e: Entrada, trozo: (texto: string) => boolean) {
  const datos = b.subarray(e.inicio, e.inicio + e.tam)
  if (e.metodo !== 0 && e.metodo !== 8) throw new Error(`Excel comprimido con un método que no conozco (${e.metodo}).`)
  // A trozos de 32 KB: así el descompresor también suelta el XML a trozos y nunca hay entera en memoria una hoja de 80 MB.
  let i = 0
  let flujo: ReadableStream<Uint8Array> = new ReadableStream<Uint8Array>({
    pull(ctl) {
      if (i >= datos.length) return ctl.close()
      ctl.enqueue(datos.slice(i, i + 32768))
      i += 32768
    },
  }, { highWaterMark: 1 })
  if (e.metodo === 8) flujo = flujo.pipeThrough(new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>)
  const lector = flujo.pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { value, done } = await lector.read()
    if (done) return
    if (!trozo(value)) {
      await lector.cancel()
      return
    }
  }
}

/** Saca elementos completos que terminan en `cierre` y pasa cada uno a `cada` (false = parar). */
async function porElementos(b: Uint8Array, e: Entrada, cierre: string, cada: (xml: string) => boolean) {
  let resto = ''
  await recorrer(b, e, (t) => {
    resto = resto ? resto + t : t
    let desde = 0
    for (let fin = resto.indexOf(cierre); fin >= 0; fin = resto.indexOf(cierre, desde)) {
      const xml = resto.slice(desde, fin + cierre.length)
      desde = fin + cierre.length
      if (!cada(xml)) return false
    }
    resto = desde ? resto.slice(desde) : resto
    return true
  })
}

async function texto(b: Uint8Array, e: Entrada | undefined) {
  if (!e) return ''
  let s = ''
  await recorrer(b, e, (t) => ((s += t), true))
  return s
}

async function hojasDe(b: Uint8Array, zip: Map<string, Entrada>) {
  const wb = await texto(b, zip.get('xl/workbook.xml'))
  const rels = await texto(b, zip.get('xl/_rels/workbook.xml.rels'))
  const destino = new Map<string, string>()
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]+)"/)?.[1]
    const t = m[0].match(/\bTarget="([^"]+)"/)?.[1]
    if (id && t) destino.set(id, t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`)
  }
  const hojas: { nombre: string; ruta: string }[] = []
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const nombre = entidades(m[0].match(/\bname="([^"]*)"/)?.[1] ?? '')
    const id = m[0].match(/\b[\w]+:id="([^"]+)"/)?.[1]
    const ruta = id ? destino.get(id) : undefined
    if (ruta && zip.has(ruta)) hojas.push({ nombre, ruta })
  }
  return hojas
}

/**
 * Lee hojas de un .xlsx/.xlsm. op.hoja: solo esa (si no existe, ninguna); op.filas: como mucho esas filas por hoja;
 * op.columnas: solo esos índices de columna (las demás celdas quedan vacías).
 */
export async function leerXlsx(b: Uint8Array, op: { hoja?: string; filas?: number; columnas?: number[] } = {}): Promise<{ nombre: string; filas: Celda[][] }[]> {
  const zip = indiceZip(b)
  const todas = await hojasDe(b, zip)
  const elegidas = op.hoja != null ? todas.filter((h) => h.nombre === op.hoja) : todas
  if (!elegidas.length) return []
  const compartidos: string[] = []
  const ss = zip.get('xl/sharedStrings.xml')
  if (ss) await porElementos(b, ss, '</si>', (xml) => (compartidos.push(textoRico(xml.slice(Math.max(0, xml.lastIndexOf('<si'))))), true))
  const quiero = op.columnas ? new Set(op.columnas) : null
  const salida: { nombre: string; filas: Celda[][] }[] = []
  for (const { nombre, ruta } of elegidas) {
    const filas: Celda[][] = []
    let fila0 = 0, col0 = 0, cabecera = true, siguiente = 0
    await porElementos(b, zip.get(ruta)!, '</row>', (xml) => {
      if (cabecera) {
        // Origen de la hoja: <dimension ref="B3:K900"> (SheetJS cuenta filas y columnas desde ahí).
        const ref = xml.match(/<dimension\b[^>]*\bref="\$?([A-Z]+)\$?(\d+)/)
        if (ref) {
          col0 = colNum(ref[1], 0)
          fila0 = Number(ref[2]) - 1
        }
        cabecera = false
      }
      const ini = xml.lastIndexOf('<row')
      if (ini < 0) return true
      const finTag = xml.indexOf('>', ini)
      const r = atributo(xml.slice(ini, finTag), 'r')
      const abs = r ? Number(r) - 1 : siguiente
      siguiente = abs + 1
      const n = abs - fila0
      if (n < 0) return true
      if (op.filas && n >= op.filas) return false
      const celdas: Celda[] = []
      let pos = 0
      for (let p = xml.indexOf('<c', finTag); p >= 0; p = xml.indexOf('<c', p)) {
        const sig = xml.charCodeAt(p + 2)
        const cierreTag = xml.indexOf('>', p)
        if (cierreTag < 0) break
        if (sig !== 32 && sig !== 62 && sig !== 47) { p = cierreTag; continue } // <col…>, <customXml…>
        const tag = xml.slice(p, cierreTag)
        const rc = atributo(tag, 'r')
        const c = (rc ? colNum(rc, 0) : pos + col0) - col0
        pos = c + 1
        if (xml.charCodeAt(cierreTag - 1) === 47) { p = cierreTag; continue } // <c …/> vacía
        const fin = xml.indexOf('</c>', cierreTag)
        if (fin < 0) break
        p = fin + 4
        if (c < 0 || (quiero && !quiero.has(c))) continue
        const t = atributo(tag, 't') ?? 'n'
        let v: Celda = null
        if (t === 'inlineStr') v = textoRico(xml.slice(cierreTag + 1, fin))
        else {
          const iv = xml.indexOf('<v>', cierreTag)
          if (iv < 0 || iv > fin) continue
          const raw = xml.slice(iv + 3, xml.indexOf('</v>', iv))
          if (t === 's') v = compartidos[Number(raw)] ?? null
          else if (t === 'str' || t === 'e') v = suelto(entidades(raw))
          else if (t === 'b') v = raw === '1'
          else {
            const num = Number(raw)
            v = Number.isFinite(num) ? num : suelto(entidades(raw))
          }
        }
        celdas[c] = v
      }
      for (let i = 0; i < celdas.length; i++) if (celdas[i] === undefined) celdas[i] = null
      while (filas.length < n) filas.push([])
      filas[n] = celdas
      return true
    })
    salida.push({ nombre, filas })
  }
  return salida
}

/**
 * Lee un CSV (3/12/2026: las tarifas en CSV grandes se leían enteras con SheetJS). Separador «;», «,» o tabulador, el que
 * más salga en las primeras líneas; comillas dobles; UTF-8 o, si no lo es, Windows-1252. Las celdas quedan como texto:
 * los importes los interpreta quien llama («1,25» con separador «;» no es 125). Mismas opciones que leerXlsx.
 */
export function leerCsv(b: Uint8Array, op: { filas?: number; columnas?: number[] } = {}): { nombre: string; filas: Celda[][] }[] {
  let t = new TextDecoder('utf-8').decode(b)
  if (t.includes('�')) t = new TextDecoder('windows-1252').decode(b)
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1)
  const cabeza = t.slice(0, 20000).replace(/"[^"]*"/g, '')
  const cuenta = (c: string) => cabeza.split(c).length
  const sep = [';', ',', '\t'].reduce((m, c) => (cuenta(c) > cuenta(m) ? c : m), ';').charCodeAt(0)
  const quiero = op.columnas ? new Set(op.columnas) : null
  const filas: Celda[][] = []
  let fila: Celda[] = []
  let col = 0
  let i = 0
  const n = t.length
  while (i < n) {
    if (op.filas && filas.length >= op.filas) break
    let v: string
    if (t.charCodeAt(i) === 34) {
      // "campo con ""comillas"", separadores o saltos de línea"
      let s = ''
      let j = i + 1
      for (;;) {
        const k = t.indexOf('"', j)
        if (k < 0) { s += t.slice(j); j = n; break }
        s += t.slice(j, k)
        if (t.charCodeAt(k + 1) === 34) { s += '"'; j = k + 2 } else { j = k + 1; break }
      }
      v = s
      i = j
    } else {
      let j = i
      while (j < n) {
        const c = t.charCodeAt(j)
        if (c === sep || c === 10 || c === 13) break
        j++
      }
      v = t.slice(i, j)
      i = j
    }
    if (!quiero || quiero.has(col)) fila[col] = v === '' ? null : suelto(v.trim())
    const c = t.charCodeAt(i)
    if (c === sep) { col++; i++; continue }
    // fin de línea (o de fichero)
    for (let k = 0; k < fila.length; k++) if (fila[k] === undefined) fila[k] = null
    filas.push(fila)
    fila = []
    col = 0
    if (c === 13 && t.charCodeAt(i + 1) === 10) i += 2
    else i++
  }
  return [{ nombre: 'CSV', filas }]
}
