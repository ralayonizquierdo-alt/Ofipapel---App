import type { Reservation } from '../types'

/**
 * Lee las reservas escritas en un mensaje de WhatsApp.
 *
 * Los avisos de la inmobiliaria llegan siempre en texto suelto, con el formato
 * que le apetezca a quien lo escribe:
 *
 *   ALAYON 104: entra 30/07/2026 y sale 13/08/2026.
 *   Apart. 105 del 31/07 al 10/08
 *   PISO 3: entrada 1/9/26 salida 15/9/26
 *
 * De cada línea hacen falta tres cosas: de qué inmueble habla y las dos fechas.
 * Todo lo demás (saludos, «Buenos días», firmas) se ignora. Lo que no se
 * entienda se devuelve igual, marcado, para que se vea en pantalla y nadie se
 * quede pensando que se ha perdido una reserva por el camino.
 */

export interface LineaPegada {
  /** La línea tal cual venía, para poder enseñarla si algo falla. */
  texto: string
  apartmentId: string | null
  checkIn: string | null
  checkOut: string | null
  nights: number
  /** Por qué no se puede usar esta línea. Vacío si está bien. */
  problema: string
  /** Nombre del huésped, cuando el aviso lo trae (Airbnb sí). */
  guestName?: string
  /** Cuántas personas, cuando el aviso lo dice («grupo de 4 personas»). */
  guests?: number
  /** De dónde viene la reserva. Sin esto, se entiende que de la inmobiliaria. */
  origen?: 'airbnb'
  /** Avisos que no impiden crearla, pero que hay que enseñar. */
  nota?: string
  /**
   * El importe que dice la captura de Airbnb («304,64 € Total por 5 noches»).
   * En el Arenal es el importe de la reserva (Luis, 01/12/2026): no tiene tarifa.
   */
  importe?: number
}

/**
 * El número de un inmueble, venga pegado a lo que venga.
 *
 * En los conceptos del banco el número va pegado a las letras: «AL104 11/10-27/10».
 * Con `\b104\b` eso no casaba —entre la «L» y el «1» no hay frontera de palabra,
 * las dos son caracteres de palabra— y el cobro se quedaba sin apartamento. Lo
 * único que hay que exigir es que no esté pegado a OTRO dígito, para no leer
 * «1104» o «2041» como si fueran el 104 y el 204.
 */
const numero = (n: string) => new RegExp(`(?:^|[^0-9])${n}(?:[^0-9]|$)`)

const INMUEBLES: { id: string; patrones: RegExp[] }[] = [
  { id: '104',  patrones: [numero('104')] },
  { id: '105',  patrones: [numero('105')] },
  { id: '106',  patrones: [numero('106')] },
  { id: '203',  patrones: [numero('203')] },
  { id: '204',  patrones: [numero('204')] },
  { id: '402',  patrones: [numero('402'), /[áa]tico/i] },
  { id: 'P3',   patrones: [/piso\s*-?\s*3(?:[^0-9]|$)/i, /(?:^|[^a-z0-9])p\s*-?\s*3(?:[^0-9]|$)/i,
                           /juan\s*xxi{1,3}/i] },
  { id: 'AP2B', patrones: [/arenal/i, /(?:^|[^a-z0-9])ap\s*-?\s*2\s*-?\s*b/i, /monta[ñn]a\s*chica/i] },
]

/**
 * «AL104» → «AL 104», para que el P-3 y el AP-2-B también se reconozcan
 * cuando el banco los escribe pegados al prefijo de siempre.
 */
const despega = (t: string) => t.replace(/\bAL(?=[A-Za-z0-9])/g, 'AL ')

/**
 * Una fecha suelta: «17/08», «17/08/26» o «17-08-2026».
 *
 * El año solo se toma si detrás no viene otra fecha. En «11/10-27/10» el guion
 * es el del periodo, no el separador del año: sin esa condición se leía «11 de
 * octubre de 2027» y el cobro se iba a un año que no existe.
 */
const FECHA = /(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4})(?!\s*[/.]\s*\d))?/g

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** «2026» o, si la estancia cruza el fin de año, «2026–2027». */
function anios(entrada: Date, salida: Date): string {
  const a = entrada.getFullYear(), b = salida.getFullYear()
  return a === b ? String(a) : `${a}–${b}`
}

/** «27/02/2026». */
function formato(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

function construye(dia: number, mes: number, anio: number): Date | null {
  const d = new Date(anio, mes - 1, dia)
  // new Date(2026, 1, 31) no falla: se va al 3 de marzo. Hay que comprobarlo.
  if (d.getFullYear() !== anio || d.getMonth() !== mes - 1 || d.getDate() !== dia) return null
  return d
}

/**
 * Analiza el mensaje entero. `hoy` se pasa aparte para poder probarlo con una
 * fecha fija y para deducir el año cuando el mensaje no lo trae.
 */
/** Las fechas de un renglón. */
function fechasDe(linea: string): RegExpMatchArray[] {
  FECHA.lastIndex = 0
  return [...linea.matchAll(FECHA)]
}

/**
 * El inmueble de un renglón. Se busca solo antes de la primera fecha: si no,
 * un «13/08» podría confundirse con el número de un apartamento.
 */
function inmuebleDe(linea: string, fechas = fechasDe(linea)): string | null {
  const cabeza = fechas.length ? linea.slice(0, fechas[0].index) : linea
  for (const { id, patrones } of INMUEBLES) {
    if (patrones.some(p => p.test(despega(cabeza)))) return id
  }
  return null
}

const ES_SALIDA = /\b(sal(e|ida)|check\s*-?\s*out)\b/i

/**
 * Lo normal es un renglón por apartamento, con sus dos fechas («ALAYON 104:
 * entra 03/11 y sale 17/11»), y así siguen leyéndose. Pero la inmobiliaria
 * también escribe el apartamento en una frase y las fechas debajo, cada una
 * en su renglón (30/11/2026, el 106 de Alayón):
 *   «… el cliente del Alayón 106 entra hoy …» / «Entrada: 30/11/2026» / «Salida: 27/02/2027»
 * Aquí se junta ese bloque en un solo renglón: el del apartamento más los
 * renglones con fecha que le siguen hasta tener dos, sin pasar del siguiente
 * apartamento. Si uno dice «Salida» y va primero, se pone detrás.
 */
function juntaRenglones(texto: string): string[] {
  const lineas = (texto || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i]
    const fechas = fechasDe(linea)
    if (fechas.length >= 2 || !inmuebleDe(linea, fechas)) { out.push(linea); continue }

    const tomadas: number[] = []
    let cuenta = fechas.length
    for (let j = i + 1; j < lineas.length && cuenta < 2; j++) {
      const f = fechasDe(lineas[j])
      if (inmuebleDe(lineas[j], f)) break
      if (f.length === 0) continue
      tomadas.push(j)
      cuenta += f.length
    }
    if (cuenta < 2) { out.push(linea); continue }

    const partes = tomadas.map(j => lineas[j])
    if (partes.length === 2 && ES_SALIDA.test(partes[0]) && !ES_SALIDA.test(partes[1])) partes.reverse()
    out.push([linea, ...partes].join(' · '))
    // Los renglones juntados no se vuelven a leer; los de en medio sin fecha
    // («Buenos días») se saltan igual que siempre.
    const ultima = tomadas[tomadas.length - 1]
    for (let k = i + 1; k <= ultima; k++) if (!tomadas.includes(k) && fechasDe(lineas[k]).length) out.push(lineas[k])
    i = ultima
  }
  return out
}

export function analizaPegado(texto: string, hoy = new Date()): LineaPegada[] {
  const salida: LineaPegada[] = []

  for (const linea of juntaRenglones(texto)) {
    const fechas = fechasDe(linea)
    const apartmentId = inmuebleDe(linea, fechas)

    // Una línea sin inmueble ni fechas es saludo o firma: no se enseña.
    if (!apartmentId && fechas.length === 0) continue

    const base: LineaPegada = { texto: linea, apartmentId, checkIn: null, checkOut: null, nights: 0, problema: '' }

    if (!apartmentId) { salida.push({ ...base, problema: 'No se reconoce el apartamento' }); continue }
    if (fechas.length < 2) { salida.push({ ...base, problema: 'Faltan las fechas de entrada o salida' }); continue }

    const [f1, f2] = fechas
    const anioBase = hoy.getFullYear()
    const anio = (t: string | undefined) => {
      if (!t) return null
      const n = Number(t)
      return n < 100 ? 2000 + n : n
    }

    // La inmobiliaria suele poner el año solo en la salida («entra día 17/11 y
    // sale día 26/11/26»): entonces la entrada es de ese año, o del anterior si
    // la estancia cruza el fin de año.
    const anioSalida = anio(f2[3])
    let entrada = construye(Number(f1[1]), Number(f1[2]), anio(f1[3]) ?? anioSalida ?? anioBase)
    if (!entrada) { salida.push({ ...base, problema: 'La fecha de entrada no existe' }); continue }
    if (!f1[3] && anioSalida) {
      const s = construye(Number(f2[1]), Number(f2[2]), anioSalida)
      if (s && entrada >= s) entrada = construye(Number(f1[1]), Number(f1[2]), anioSalida - 1) ?? entrada
    }

    // Sin año escrito en ninguna: si la entrada cae muy atrás, se entiende que
    // es del año que viene. Los avisos siempre hablan de reservas futuras.
    if (!f1[3] && !anioSalida) {
      const seisMeses = new Date(hoy); seisMeses.setMonth(seisMeses.getMonth() - 6)
      if (entrada < seisMeses) entrada = new Date(entrada.setFullYear(entrada.getFullYear() + 1))
    }

    let salidaF = construye(Number(f2[1]), Number(f2[2]), anio(f2[3]) ?? entrada.getFullYear())
    if (!salidaF) { salida.push({ ...base, problema: 'La fecha de salida no existe' }); continue }
    // Sin año escrito y una salida anterior a la entrada: cruza el fin de año.
    if (!f2[3] && salidaF <= entrada) salidaF = new Date(salidaF.setFullYear(salidaF.getFullYear() + 1))

    const noches = Math.round((salidaF.getTime() - entrada.getTime()) / 86400000)
    if (noches <= 0) {
      // Con el año escrito y la salida antes que la entrada, casi siempre es el
      // año mal tecleado en el mensaje («Salida: 27/02/2026» por 2027). Se dice
      // cuál sería, pero no se corrige solo: hay que confirmarlo.
      const otroAnio = construye(salidaF.getDate(), salidaF.getMonth() + 1, salidaF.getFullYear() + 1)
      const pista = f2[3] && otroAnio && otroAnio > entrada
        ? `: el mensaje dice ${formato(salidaF)}, ¿es el ${formato(otroAnio)}? Corrígelo en lo pegado`
        : ''
      salida.push({ ...base, checkIn: iso(entrada), checkOut: iso(salidaF), problema: `La salida es anterior a la entrada${pista}` })
      continue
    }
    if (noches > 400) { salida.push({ ...base, checkIn: iso(entrada), checkOut: iso(salidaF), nights: noches, problema: 'Más de un año de estancia: revísalo' }); continue }

    // Las fechas salen siempre del mensaje. Solo el año, si no viene escrito,
    // se deduce del día en que se pega: se dice para que se pueda comprobar.
    const sinAnio = !f1[3] && !f2[3]
    salida.push({
      ...base, checkIn: iso(entrada), checkOut: iso(salidaF), nights: noches,
      ...(sinAnio ? { nota: `El mensaje no trae el año: se ha puesto ${anios(entrada, salidaF)}, compruébalo` } : {}),
    })
  }

  return salida
}

// ─── Avisos de reserva de Airbnb ─────────────────────────────────────────────

/**
 * El único piso publicado en Airbnb hoy. El aviso de la aplicación no dice de
 * qué vivienda habla —no hace falta, quien lo lee ya está dentro de ese
 * anuncio—, así que si no se nombra ninguna se da por hecho esta. El día que
 * haya un segundo anuncio, esto deja de valer y hay que enseñar un selector.
 */
export const AIRBNB_POR_DEFECTO = 'AP2B'

const MESES_LARGOS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

/** «sept», «sep.», «septiembre», «SEPT» → 9. Devuelve 0 si no es un mes. */
function mesDe(txt: string): number {
  const t = txt.toLowerCase().replace(/\./g, '').trim()
  // «sept» es el único que no encaja recortando a tres letras.
  const corto = t.slice(0, 3)
  const i = MESES_LARGOS.findIndex(m => m.startsWith(corto))
  return i + 1
}

/**
 * ¿Esto es un aviso de Airbnb y no un mensaje de la inmobiliaria?
 *
 * Se pide más de una señal a propósito: un mensaje de WhatsApp puede decir
 * «6 noches» de pasada, y no queremos que por eso se lea como si fuera Airbnb.
 */
export function pareceAirbnb(texto: string): boolean {
  const t = (texto || '').toLowerCase()
  const señales = [
    /llega\s+en\s+\d+\s+d[ií]as/.test(t),
    /c[oó]digo\s+de\s+la\s+puerta/.test(t),
    /\bllegada\b[\s\S]{0,60}\bsalida\b/.test(t),
    /\btus\s+notas\b/.test(t),
    /\bgrupo\s+de\b.*\bpersonas?\b/.test(t),
    /\b\d+\s+noches?\b/.test(t),
    /\breserva\s+confirmada\b/.test(t),
    // La ficha de la reserva en la app de Airbnb (también la de «Viajeros
    // anteriores», que ya no dice «Llega en…»; Luis, 01/12/2026).
    /\bco?anfitri[oó]n\b/.test(t),
    /pol[ií]tica\s+de\s+cancelaci[oó]n/.test(t),
    /total\s+por\s+\d+\s+noches?/.test(t),
    /viajeros\s+anteriores/.test(t),
  ].filter(Boolean).length
  return señales >= 2
}

/** Todas las fechas tipo «16 sept» o «mié, 16 sept» que haya en el texto. */
function fechasConMes(texto: string): { dia: number; mes: number; indice: number }[] {
  const re = /(\d{1,2})\s*(?:de\s+)?([a-záéíóúñ]{3,10})\.?/gi
  const salida: { dia: number; mes: number; indice: number }[] = []
  for (const m of texto.matchAll(re)) {
    const mes = mesDe(m[2])
    const dia = Number(m[1])
    if (mes >= 1 && dia >= 1 && dia <= 31) salida.push({ dia, mes, indice: m.index ?? 0 })
  }
  return salida
}

/**
 * Lee el aviso de reserva de la aplicación de Airbnb, pegado tal cual.
 *
 * El formato no trae ni año ni vivienda, así que las dos cosas se deducen: el
 * año, entendiendo que la reserva es futura; la vivienda, porque de momento
 * solo hay un anuncio publicado. Las dos deducciones se avisan en pantalla.
 *
 * Ejemplo de lo que llega:
 *
 *   Llega en 23 días
 *   Grupo de Rosario de 4 personas
 *   16–22 sept · 6 noches
 *   Llegada        Salida
 *   mié, 16 sept   mar, 22 sept
 *   15:00          10:00
 *   Código de la puerta sugerido
 *   8286
 */
export function analizaAirbnb(texto: string, hoy = new Date()): LineaPegada | null {
  const bruto = (texto || '').trim()
  if (!bruto || !pareceAirbnb(bruto)) return null

  const plano = bruto.replace(/\s+/g, ' ')
  const base: LineaPegada = {
    texto: bruto.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 4).join(' · '),
    apartmentId: null, checkIn: null, checkOut: null, nights: 0, problema: '', origen: 'airbnb',
  }

  // ── Vivienda ───────────────────────────────────────────────────────────────
  // Si el texto nombra una, manda; si no, la única publicada en Airbnb.
  let apartmentId: string | null = null
  for (const { id, patrones } of INMUEBLES) {
    if (patrones.some(p => p.test(despega(plano)))) { apartmentId = id; break }
  }
  const notas: string[] = []
  if (!apartmentId) {
    apartmentId = AIRBNB_POR_DEFECTO
    notas.push('El aviso de Airbnb no dice el apartamento: se usa Arenal 2-B, el único publicado')
  }

  // ── Huésped ────────────────────────────────────────────────────────────────
  const nombreM =
    plano.match(/grupo\s+de\s+(.+?)\s+de\s+\d+\s+personas?/i) ??
    plano.match(/reserva\s+de\s+(.+?)(?:\s+de\s+\d|\s*[·|]|$)/i)
  const personasM = plano.match(/de\s+(\d+)\s+personas?/i)
  // La captura de la reserva en la app de Airbnb: «¿Quién viene? Lele Nitti…».
  const quienM = plano.match(/qui[eé]n\s+viene\??\s+([A-Za-zÁÉÍÓÚÑáéíóúñü'-]+)/i)
  const guestName = nombreM ? nombreM[1].trim() : quienM ? quienM[1] : ''
  const importeM = plano.match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*€\s*total\s+por\s+\d+\s+noches?/i)
  const importe = importeM ? Number(importeM[1].replace(/\./g, '').replace(',', '.')) : undefined

  // ── Noches declaradas ──────────────────────────────────────────────────────
  const nochesM = plano.match(/(\d+)\s+noches?\b/i)
  const nochesDicho = nochesM ? Number(nochesM[1]) : 0

  // ── Fechas ─────────────────────────────────────────────────────────────────
  // Se prefiere el bloque «Llegada … Salida …», que trae el mes de cada una.
  // El resumen de arriba («16–22 sept») comparte mes y engaña si la estancia
  // cambia de mes.
  // 1) El bloque «Llegada … Salida», que es el único que trae el mes de cada
  //    una. Admite las dos formas en que puede salir transcrito: una fecha a
  //    cada lado —si se leyó columna por columna— o las dos seguidas después
  //    de «Salida», si se leyó por filas, que es como está puesto en pantalla.
  const bloque = plano.match(/llegada\b([\s\S]{0,160}?)salida\b([\s\S]{0,160})/i)
  let par: { dia: number; mes: number; indice: number }[] = []
  if (bloque) {
    const izq = fechasConMes(bloque[1])
    const der = fechasConMes(bloque[2])
    if (izq.length && der.length) par = [izq[0], der[0]]
    else if (der.length >= 2) par = der.slice(0, 2)
    else if (izq.length >= 2) par = izq.slice(0, 2)
  }

  // 2) «16–22 sept»: los dos días comparten el mes, que solo se escribe al
  //    final, así que el primero no se ve como fecha por sí solo. Va antes que
  //    el barrido de abajo precisamente por eso: ahí el «16» se pierde y la
  //    primera fecha que aparece es el 22, con lo que entrada y salida salen
  //    del revés.
  if (par.length < 2) {
    const compacto = plano.match(/(\d{1,2})\s*[–—-]\s*(\d{1,2})\s*(?:de\s+)?([a-záéíóúñ]{3,10})\.?/i)
    if (compacto) {
      const mes = mesDe(compacto[3])
      if (mes >= 1) par = [
        { dia: Number(compacto[1]), mes, indice: 0 },
        { dia: Number(compacto[2]), mes, indice: 1 },
      ]
    }
  }

  // 3) Las dos primeras fechas que haya en el texto.
  if (par.length < 2) par = fechasConMes(plano).slice(0, 2)

  // 4) La captura de la app no trae fechas: «Llega en 2 días» y «Total por 5
  //    noches» (Luis, 01/12/2026). Se cuentan desde hoy; si la captura es de
  //    otro día, se ve en el aviso y se corrige.
  const llegaM = plano.match(/llega\s+en\s+(\d+)\s+d[ií]as/i)
  if (par.length < 2 && llegaM && nochesDicho) {
    const e = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + Number(llegaM[1]))
    const sF = new Date(e.getFullYear(), e.getMonth(), e.getDate() + nochesDicho)
    notas.push(`La captura no trae las fechas: salen de «llega en ${llegaM[1]} días» contando desde hoy, compruébalo`)
    return {
      ...base, apartmentId, guestName, importe,
      guests: personasM ? Number(personasM[1]) : undefined,
      checkIn: iso(e), checkOut: iso(sF), nights: nochesDicho,
      nota: notas.join('. '),
    }
  }

  if (par.length < 2) {
    // Sin fechas: quien lo use puede buscar la reserva por el huésped y las
    // noches (la captura de una estancia ya pasada no las trae).
    return { ...base, apartmentId, guestName, importe, nights: nochesDicho,
      problema: 'No se encuentran las fechas de llegada y salida' }
  }

  // ── Año ────────────────────────────────────────────────────────────────────
  // El aviso nunca lo trae. Se toma el año en curso y, si la entrada ya quedó
  // atrás, el siguiente: estos avisos son siempre de reservas por venir.
  let entrada = construye(par[0].dia, par[0].mes, hoy.getFullYear())
  if (!entrada) return { ...base, apartmentId, guestName, problema: 'La fecha de llegada no existe' }
  const margen = new Date(hoy); margen.setDate(margen.getDate() - 30)
  if (entrada < margen) entrada = new Date(entrada.setFullYear(entrada.getFullYear() + 1))

  let salidaF = construye(par[1].dia, par[1].mes, entrada.getFullYear())
  if (!salidaF) return { ...base, apartmentId, guestName, problema: 'La fecha de salida no existe' }
  if (salidaF <= entrada) salidaF = new Date(salidaF.setFullYear(salidaF.getFullYear() + 1))
  notas.push(`El aviso de Airbnb no trae el año: se ha puesto ${anios(entrada, salidaF)}, compruébalo`)

  const noches = Math.round((salidaF.getTime() - entrada.getTime()) / 86400000)
  if (noches <= 0 || noches > 400) {
    return {
      ...base, apartmentId, guestName, checkIn: iso(entrada), checkOut: iso(salidaF), nights: noches,
      problema: 'Las fechas no cuadran: revísalo',
    }
  }
  // El aviso dice las noches; si no coinciden con las fechas leídas, algo se ha
  // entendido mal y más vale decirlo que crear una reserva con fechas erróneas.
  if (nochesDicho && nochesDicho !== noches) {
    notas.push(`El aviso dice ${nochesDicho} noches y de las fechas salen ${noches}: compruébalo`)
  }

  return {
    ...base,
    apartmentId,
    guestName,
    importe,
    guests: personasM ? Number(personasM[1]) : undefined,
    checkIn: iso(entrada),
    checkOut: iso(salidaF),
    nights: noches,
    nota: notas.join('. '),
  }
}

// ─── Avisos de anulación ─────────────────────────────────────────────────────

/** De qué vivienda habla un texto, si lo dice. */
function viviendaDe(texto: string): string | null {
  const t = despega(texto)
  for (const { id, patrones } of INMUEBLES) {
    if (patrones.some(p => p.test(t))) return id
  }
  return null
}

export interface AnulacionPegada {
  /** El aviso recortado, para poder enseñarlo y guardarlo en la nota. */
  texto: string
  apartmentId: string | null
  checkIn: string | null
  checkOut: string | null
  /** El código de la reserva, cuando el aviso lo trae («HMHJT5K3D4»). */
  codigo?: string
  /** El viajero, cuando se puede leer. */
  guestName?: string
  problema: string
  nota?: string
}

/**
 * ¿Esto es un aviso de que una reserva se ha caído?
 *
 * Se piden frases enteras, no la palabra «cancelar» suelta: el aviso de una
 * reserva NUEVA de Airbnb habla de «tu política de cancelación» al final, y
 * leerlo como una anulación daría de baja justo la reserva que acaba de entrar.
 */
export function pareceAnulacion(texto: string): boolean {
  const t = (texto || '').toLowerCase().replace(/\s+/g, ' ')
  return [
    /reserva\s+cancelada/,
    /cancelada\s*:\s*reserva/,
    /ha\s+tenido\s+que\s+cancelar/,
    /\bha\s+cancelado\s+(?:la\s+|su\s+)?reserva/,
    /\bcancel[oó]\s+(?:la\s+|su\s+)?reserva/,
    /reserva\s+anulada/,
    /\banulad[ao]s?\b[^.]{0,40}\breservas?\b/,
    /\breservas?\b[^.]{0,40}\banulad[ao]s?\b/,
    // «se anula la reserva», «anular la reserva», «se anulan estas reservas»,
    // «anulación de las reservas». Entre el verbo y «reserva» caben un par de
    // palabras, que es lo que escribe cualquiera; más no, para no juntar dos
    // frases distintas de un correo largo.
    /\banula(?:r|n|mos|ron|d[ao]s?|ción|cion)?\s+(?:\w+\s+){0,2}reservas?\b/,
    // Los verbos de cancelar, pero NO el nombre: «política de cancelación de
    // la reserva» sale en el aviso de una reserva nueva.
    /\bcancel(?:a|ar|an|amos|aron)\s+(?:\w+\s+){0,2}reservas?\b/,
  ].some(re => re.test(t))
}

/**
 * Las anulaciones de un mensaje, **una por línea**, igual que las altas.
 *
 * Un aviso de la inmobiliaria puede traer varias de golpe:
 *
 *   Se anulan estas reservas:
 *   ALAYON 104 del 02/11/26 al 09/11/26
 *   ALAYON 203 del 12/11/26 al 20/11/26
 *
 * Si ninguna línea trae vivienda y fechas a la vez —que es lo que pasa con el
 * correo de Airbnb, donde el piso está en una línea y las fechas en otra— se
 * lee el mensaje entero como una sola anulación.
 */
export function analizaAnulaciones(texto: string, hoy = new Date()): AnulacionPegada[] {
  const bruto = (texto || '').trim()
  if (!bruto || !pareceAnulacion(bruto)) return []

  // La vivienda puede estar en una línea y las fechas en otra (el correo de
  // Airbnb nombra el anuncio arriba y habla del viajero abajo). Lo que diga el
  // mensaje entero vale para las líneas que no la nombran.
  const delMensaje = viviendaDe(bruto.replace(/\s+/g, ' '))

  // El correo de Airbnb repite además las mismas fechas en varias líneas (el
  // asunto, el resumen y el cuerpo): lo que coincide en vivienda y fechas es
  // una sola anulación, y se queda la línea que más datos trae.
  const porLineas = new Map<string, AnulacionPegada>()
  for (const linea of bruto.split(/\r?\n/)) {
    // Cada línea se lee sola, pero la señal de que esto es una anulación es
    // del mensaje entero: «Se anulan estas reservas:» va en la primera y las
    // demás solo traen piso y fechas.
    const leida = analizaAnulacion(`Se anula la reserva. ${linea}`, hoy)
    if (!leida || leida.problema) continue
    // Si la línea no nombraba vivienda y el mensaje sí, manda la del mensaje:
    // el aviso de Airbnb pone «Arenal» arriba, no en la línea de las fechas.
    const una = !viviendaDe(linea) && delMensaje
      ? { ...leida, apartmentId: delMensaje, nota: undefined }
      : leida
    const clave = `${una.apartmentId}|${una.checkIn}|${una.checkOut}`
    const antes = porLineas.get(clave)
    const datos = (x: AnulacionPegada) => (x.codigo ? 1 : 0) + (x.guestName ? 1 : 0)
    if (!antes || datos(una) > datos(antes)) porLineas.set(clave, { ...una, texto: linea.trim() })
  }
  if (porLineas.size) return [...porLineas.values()]

  const entera = analizaAnulacion(bruto, hoy)
  return entera ? [entera] : []
}

/**
 * Las reservas que pueden ser la que se anula.
 *
 * Primero la que cuadra al día; si no hay, las que empiezan y acaban a un par
 * de días (un aviso puede traer la fecha del cambio de huésped y no la del
 * contrato); y en último caso cualquiera de ese apartamento que pise esas
 * fechas. Nunca decide sola si hay más de una: esto solo encuentra.
 */
export function candidatasDeAnulacion(a: AnulacionPegada, reservations: Reservation[]): Reservation[] {
  if (!a.apartmentId || !a.checkIn || !a.checkOut) return []
  const { apartmentId, checkIn, checkOut } = a
  const suyas = reservations.filter(r => r.apartmentId === apartmentId && r.status !== 'cancelada')
  const exactas = suyas.filter(r => r.checkIn === checkIn && r.checkOut === checkOut)
  if (exactas.length) return exactas
  const dias = (x: string, y: string) => Math.abs(Date.parse(x) - Date.parse(y)) / 86400000
  const cerca = suyas.filter(r => dias(r.checkIn, checkIn) <= 2 && dias(r.checkOut, checkOut) <= 2)
  if (cerca.length) return cerca
  return suyas
    .filter(r => r.checkIn < checkOut && checkIn < r.checkOut)
    .sort((x, y) => x.checkIn.localeCompare(y.checkIn))
}

/**
 * Lee el aviso de una reserva anulada, pegado tal cual.
 *
 * Vale el correo de Airbnb —que es el que llega del Arenal— y también el
 * mensaje suelto de la inmobiliaria («Se anula la reserva del 104 del 12/11 al
 * 20/11»). De las dos cosas hace falta lo mismo: qué vivienda y qué fechas,
 * para dar con la reserva que hay que marcar. Nunca anula nada por su cuenta:
 * esto solo encuentra: quien decide es quien lo lee.
 *
 * Ejemplo de lo que llega de Airbnb:
 *
 *   Cancelada: reserva HMHJT5K3D4 (del 22 oct – 10 nov)
 *   Reserva cancelada
 *   Arenal - Céntrico con Aire Acondicionado
 *   22 oct – 10 nov, 3 viajeros
 *   Sentimos informarte de que I Erna, tu viajero, ha tenido que cancelar la
 *   reserva HMHJT5K3D4 para el periodo del 22 oct – 10 nov.
 */
export function analizaAnulacion(texto: string, hoy = new Date()): AnulacionPegada | null {
  const bruto = (texto || '').trim()
  if (!bruto || !pareceAnulacion(bruto)) return null

  const plano = bruto.replace(/\s+/g, ' ')
  // Lo que se guarda en la nota de la reserva. Se tiran las líneas de cabecera
  // del correo (remitente, destinatario, fecha suelta): si no, la nota acaba
  // diciendo «Para: …@gmail.com» en vez de de qué reserva habla.
  const base: AnulacionPegada = {
    texto: bruto.split(/\r?\n/).map(l => l.trim())
      .filter(l => l && !/@/.test(l) && !/^(para|de|cc|cco|asunto|enviado|fecha)\s*:/i.test(l)
        && !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(l))
      .slice(0, 3).join(' · '),
    apartmentId: null, checkIn: null, checkOut: null, problema: '',
  }
  const notas: string[] = []

  // ── Vivienda ───────────────────────────────────────────────────────────────
  let apartmentId = viviendaDe(plano)
  const deAirbnb = /airbnb|anuncio\s+n\.?[ºo°]|viajer[oa]/i.test(plano)
  if (!apartmentId && deAirbnb) {
    apartmentId = AIRBNB_POR_DEFECTO
    notas.push('El aviso no dice el apartamento: se usa Arenal 2-B, el único publicado en Airbnb')
  }

  // ── Código y viajero ───────────────────────────────────────────────────────
  // El código de Airbnb son 10 caracteres en mayúsculas con al menos una letra
  // y una cifra, para no confundirlo con una palabra escrita en mayúsculas.
  const codM = plano.match(/reserva\s+([A-Z0-9]{8,12})\b/)
  const codigo = codM && /[A-Z]/.test(codM[1]) && /\d/.test(codM[1]) ? codM[1] : undefined
  const huespedM = plano.match(/de\s+que\s+(.+?),?\s+tu\s+viajer[oa]/i)
  const guestName = huespedM ? huespedM[1].trim() : undefined

  // ── Fechas ─────────────────────────────────────────────────────────────────
  // Primero las que llevan el mes escrito («22 oct – 10 nov»), que es como las
  // manda Airbnb; si no hay, las numéricas de un mensaje normal.
  let entrada: Date | null = null
  let salidaF: Date | null = null

  const conMes = fechasConMes(plano)
  if (conMes.length >= 2) {
    // El año no viene nunca. Se toma el de hoy y, si la entrada queda muy
    // atrás, el siguiente. El margen es amplio a propósito: una anulación
    // puede llegar con la estancia ya empezada, o hasta terminada.
    entrada = construye(conMes[0].dia, conMes[0].mes, hoy.getFullYear())
    if (entrada) {
      const margen = new Date(hoy); margen.setMonth(margen.getMonth() - 6)
      if (entrada < margen) entrada = new Date(entrada.setFullYear(entrada.getFullYear() + 1))
      salidaF = construye(conMes[1].dia, conMes[1].mes, entrada.getFullYear())
      if (salidaF && salidaF <= entrada) salidaF = new Date(salidaF.setFullYear(salidaF.getFullYear() + 1))
    }
  } else {
    FECHA.lastIndex = 0
    const fechas = [...plano.matchAll(FECHA)]
    if (fechas.length >= 2) {
      const anio = (t: string | undefined) => {
        if (!t) return null
        const n = Number(t)
        return n < 100 ? 2000 + n : n
      }
      entrada = construye(Number(fechas[0][1]), Number(fechas[0][2]), anio(fechas[0][3]) ?? hoy.getFullYear())
      if (entrada) {
        salidaF = construye(Number(fechas[1][1]), Number(fechas[1][2]), anio(fechas[1][3]) ?? entrada.getFullYear())
        if (salidaF && salidaF <= entrada) salidaF = new Date(salidaF.setFullYear(salidaF.getFullYear() + 1))
      }
    }
  }

  const salida: AnulacionPegada = {
    ...base, apartmentId, codigo, guestName,
    checkIn: entrada ? iso(entrada) : null,
    checkOut: salidaF ? iso(salidaF) : null,
    nota: notas.join('. ') || undefined,
  }

  if (!apartmentId) return { ...salida, problema: 'No se reconoce el apartamento' }
  if (!entrada || !salidaF) return { ...salida, problema: 'No se encuentran las fechas de la reserva anulada' }
  return salida
}

// ─── Justificantes de transferencia ──────────────────────────────────────────

export interface CobroPegado {
  apartmentId: string | null
  /** Importe de la transferencia. */
  amount: number
  /** Fecha del pago (la del justificante). */
  paymentDate: string | null
  /** Periodo que dice el concepto, si lo trae: sirve para dar con la reserva. */
  periodoIni: string | null
  periodoFin: string | null
  /** El concepto tal cual, para poder enseñarlo. */
  concepto: string
  /**
   * El nº de asiento: el concepto del recibo («AL106 30/11-31/12»), o «AIRBNB»
   * en los de Airbnb. Null si el recibo no trae un «Concepto» reconocible: un
   * cobro nunca debe quedarse sin asiento (Luis, 01/12/2026), así que entonces
   * se escribe a mano o sale en el Dashboard hasta que se ponga.
   */
  asiento: string | null
  problema: string
  /**
   * Lo paga Airbnb (AIRBNB PAYMENTS LUXEMBOURG S.A.): es del Arenal (AP-2-B)
   * y el concepto no dice el inmueble ni el periodo. Airbnb paga al día
   * siguiente de la entrada, así que la estancia se busca por esa fecha.
   */
  deAirbnb?: boolean
}

/** «Importe 1.435,00 €» → 1435. En castellano el punto son miles y la coma decimales. */
function importeDe(texto: string): number | null {
  // «Importe total 553,38 EUR»: el detalle de movimiento del BBVA.
  const m = texto.match(/importe(?:\s+a\s+adeudar|\s+total|\s+neto)?\s*:?\s*([\d.,]+)/i)
             || texto.match(/([\d]{1,3}(?:\.\d{3})*,\d{2})\s*(?:€|EUR\b)/)
             || texto.match(/([\d.,]+)\s*€/)
  if (!m) return null
  const n = Number(m[1].replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** «Fecha 18 ago 2026» o «18/08/2026». */
function fechaPagoDe(texto: string): string | null {
  // El detalle de movimiento del BBVA: «Fecha valor 09/11/2026» (o «Fecha
  // contable»). Va primero porque trae también la fecha de consulta, que no es
  // la del cobro.
  const v = texto.match(/fecha\s+(?:valor|contable)\s*:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/i)
  if (v) {
    const a = Number(v[3]) < 100 ? 2000 + Number(v[3]) : Number(v[3])
    const d = construye(Number(v[1]), Number(v[2]), a)
    if (d) return iso(d)
  }
  const m = texto.match(/(\d{1,2})\s+([a-záéíóú]{3,10})\.?\s+(\d{4})/i)
  if (m) {
    const mes = MESES_CORTOS.indexOf(m[2].slice(0, 3).toLowerCase())
    if (mes >= 0) {
      const d = construye(Number(m[1]), mes + 1, Number(m[3]))
      if (d) return iso(d)
    }
  }
  const f = texto.match(/fecha\s*:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/i)
  if (f) {
    const a = Number(f[3]) < 100 ? 2000 + Number(f[3]) : Number(f[3])
    const d = construye(Number(f[1]), Number(f[2]), a)
    if (d) return iso(d)
  }
  return null
}

/**
 * Lee un justificante de transferencia, pegado como texto o sacado del PDF.
 * El banco pone el inmueble y el periodo en el concepto («Alayon 402
 * 17/08/26 - 17/09/26»), que es lo que permite colgar el cobro de su reserva.
 */
export function analizaCobro(texto: string): CobroPegado | null {
  const plano = (texto || '').replace(/\s+/g, ' ').trim()
  if (!plano) return null

  // Un aviso de RESERVA de Airbnb («Llega en 2 días… 304,64 € Total por 5
  // noches») trae un importe, pero no es un cobro: el dinero aún no ha llegado.
  // Se deja para analizaAirbnb (Luis, 01/12/2026: la captura de Lele salía
  // como cobro sin apartamento y no se podía anotar).
  if (pareceAirbnb(plano) && !/airbnb\s+payments/i.test(plano)) return null

  const amount = importeDe(plano)
  if (!amount) return null

  // Transferencia de Airbnb: siempre del Arenal (Luis, 11/11/2026).
  if (/airbnb\s+payments/i.test(plano)) {
    const liq = plano.match(/observaciones\s*:?\s*(liq\.?\s*op\.?\s*n\.?\s*\d+)/i)
    return {
      apartmentId: 'AP2B',
      amount,
      paymentDate: fechaPagoDe(plano),
      periodoIni: null,
      periodoFin: null,
      concepto: `Airbnb Payments Luxembourg${liq ? ` · ${liq[1]}` : ''}`,
      asiento: 'AIRBNB',
      problema: '',
      deAirbnb: true,
    }
  }

  const conceptoM = plano.match(/concepto\s*:?\s*(.{0,80}?)(?:\s+periodicidad|\s+fecha\b|$)/i)
  const concepto = (conceptoM ? conceptoM[1] : plano).trim()

  let apartmentId: string | null = null
  const paraBuscar = despega(concepto)
  for (const { id, patrones } of INMUEBLES) {
    if (patrones.some(p => p.test(paraBuscar))) { apartmentId = id; break }
  }

  FECHA.lastIndex = 0
  const fechas = [...concepto.matchAll(FECHA)]
  const aIso = (m: RegExpMatchArray): string | null => {
    const a = m[3] ? (Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3])) : new Date().getFullYear()
    const d = construye(Number(m[1]), Number(m[2]), a)
    return d ? iso(d) : null
  }

  return {
    apartmentId,
    amount,
    paymentDate: fechaPagoDe(plano),
    periodoIni: fechas[0] ? aIso(fechas[0]) : null,
    periodoFin: fechas[1] ? aIso(fechas[1]) : null,
    concepto,
    asiento: conceptoM && concepto ? concepto : null,
    problema: apartmentId ? '' : 'No se reconoce el apartamento en el concepto',
  }
}

// ─── Cobros en efectivo (escritos a mano) ────────────────────────────────────

export interface EfectivoPegado {
  apartmentId: string | null
  amount: number | null
  /** La fecha escrita («05/12»), o la de hoy si no se escribe. */
  paymentDate: string
  /** La fecha no venía escrita: es la de hoy. */
  fechaDeHoy: boolean
  texto: string
  problema: string
}

/** «2026-11-04» → «04 nov 2026»: el nº de asiento de Luis (09/12/2026). */
export function asientoDeFecha(isoDia: string): string {
  const [a, m, d] = isoDia.split('-')
  return `${d} ${MESES_CORTOS[Number(m) - 1]} ${a}`
}

/** Lo que dice que es efectivo: «efectivo», «en mano», «cash». */
const ES_EFECTIVO = /\b(?:efectivo|en\s+mano|cash)\b/i

/** Lo tecleado a mano es corto; un justificante o un informe pegado, no. */
export function pareceEfectivo(texto: string): boolean {
  const t = (texto || '').trim()
  return t.length > 0 && t.length <= 200 && ES_EFECTIVO.test(t)
}

/**
 * Un cobro en efectivo escrito a mano, como sale en el móvil: «106 350
 * efectivo», «efectivo 105 1.200,50», «P3 400 en mano 05/12» (Luis,
 * 11/12/2026). Se quita el apartamento y la fecha, y el número que queda es el
 * importe. Sin fecha, la de hoy: se apunta en el momento de cobrarlo.
 */
export function analizaEfectivo(texto: string, hoy = new Date()): EfectivoPegado | null {
  if (!pareceEfectivo(texto)) return null
  let resto = despega(texto.replace(/\s+/g, ' ').trim())

  // La fecha, si la hay: «05/12» o «05/12/26».
  // Solo una fecha de verdad y suelta: en «1.200,50» el «1.20» no es una fecha.
  FECHA.lastIndex = 0
  let paymentDate = iso(hoy)
  let fechaDeHoy = true
  for (const f of resto.matchAll(FECHA)) {
    const i = f.index ?? 0
    const antes = resto.slice(Math.max(0, i - 2), i), despues = resto.slice(i + f[0].length, i + f[0].length + 2)
    if (/\d$|\d[.,]$/.test(antes) || /^\d|^[.,]\d/.test(despues)) continue
    const a = f[3] ? (Number(f[3]) < 100 ? 2000 + Number(f[3]) : Number(f[3])) : hoy.getFullYear()
    const d = construye(Number(f[1]), Number(f[2]), a)
    if (!d) continue
    paymentDate = iso(d); fechaDeHoy = false
    resto = resto.slice(0, i) + ' ' + resto.slice(i + f[0].length)
    break
  }

  // El apartamento, y se quita del texto para que su número no se lea como importe.
  // Si hay dos números que parecen pisos («106 105 efectivo»: 105 €), manda el
  // primero escrito.
  let apartmentId: string | null = null
  let primero: { id: string; p: RegExp; i: number } | null = null
  for (const { id, patrones } of INMUEBLES) {
    for (const p of patrones) {
      const i = resto.search(p)
      if (i >= 0 && (!primero || i < primero.i)) primero = { id, p, i }
    }
  }
  if (primero) { apartmentId = primero.id; resto = resto.replace(primero.p, ' ') }

  // El importe: el primer número que queda, a la española («1.200,50»).
  const m = resto.replace(ES_EFECTIVO, ' ')
    .match(/(?:^|[^\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d])/)
  const amount = m ? Number(m[1].replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.')) : null
  const valido = amount !== null && Number.isFinite(amount) && amount > 0 ? amount : null

  return {
    apartmentId, amount: valido, paymentDate, fechaDeHoy, texto: texto.trim(),
    problema: !apartmentId ? 'No se reconoce el apartamento: escribe su número (104, 105, 106, 203, 204, 402, P3)'
      : !valido ? 'No se reconoce el importe: escribe la cifra, por ejemplo «106 350 efectivo»'
      : '',
  }
}

// ── Prolongaciones ──

export interface ProlongacionPegada {
  /** El aviso recortado, para el Registro. */
  texto: string
  apartmentId: string | null
  /** La nueva salida. */
  hasta: string | null
  problema: string
}

/**
 * ¿Es el aviso de que el cliente alarga su estancia? (Luis, 03/12/2026: «El
 * cliente del 105 prolonga estancia hasta el 15/12/26».) Se piden las palabras
 * de alargar, no «hasta» suelto, que sale en cualquier alta.
 */
export function pareceProlongacion(texto: string): boolean {
  const t = (texto || '').toLowerCase().replace(/\s+/g, ' ')
  return [
    /\bprolong/,
    /\bampl[ií]a(?:r|n|ción|cion)?\b[^.]{0,30}\b(?:estancia|reserva|salida|hasta)/,
    /\balarga(?:r|n)?\b/,
    /\bextiende\b[^.]{0,30}\b(?:estancia|reserva|hasta)/,
    /\bse\s+queda\b[^.]{0,30}\bhasta\b/,
  ].some(re => re.test(t))
}

/**
 * Lee el aviso: el apartamento y la nueva salida (la última fecha del mensaje).
 * Sin año, el de hoy; si así queda muy atrás, el siguiente.
 */
export function analizaProlongacion(texto: string, hoy = new Date()): ProlongacionPegada | null {
  const bruto = (texto || '').trim()
  if (!bruto || !pareceProlongacion(bruto)) return null
  const plano = bruto.replace(/\s+/g, ' ')
  const fechas = fechasDe(plano)
  const apartmentId = inmuebleDe(plano, fechas) ?? viviendaDe(plano.replace(FECHA, ' '))
  const ultima = fechas[fechas.length - 1]
  let hasta: string | null = null
  if (ultima) {
    const dia = Number(ultima[1]), mes = Number(ultima[2])
    let anio = ultima[3] ? Number(ultima[3]) : hoy.getFullYear()
    if (anio < 100) anio += 2000
    let d = construye(dia, mes, anio)
    if (d && !ultima[3] && d.getTime() < hoy.getTime() - 60 * 86400000) d = construye(dia, mes, anio + 1)
    hasta = d ? iso(d) : null
  }
  const problema = !apartmentId ? 'No se sabe de qué apartamento es.'
    : !hasta ? 'No se lee hasta qué día se queda.' : ''
  return { texto: bruto, apartmentId, hasta, problema }
}

/**
 * La reserva que se prolonga: la de ese apartamento, sin anular,
 * que entra antes de la nueva salida y más cerca de ella (la del cliente que
 * está dentro). Si ya sale ese día o después, no hay nada que alargar: lo dice
 * la caja.
 */
export function reservaQueSeProlonga(p: ProlongacionPegada, reservations: Reservation[]): Reservation | null {
  if (!p.apartmentId || !p.hasta) return null
  return reservations
    .filter(r => r.apartmentId === p.apartmentId && r.status !== 'cancelada' && r.checkIn < p.hasta!)
    .sort((x, y) => y.checkIn.localeCompare(x.checkIn))[0] ?? null
}
