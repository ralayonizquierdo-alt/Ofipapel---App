import type { Justificante } from './justificantes'

/**
 * Los locales comerciales alquilados (Luis, 28/12/2026): el Local Plaza (bajo
 * del edificio del Piso 3) y el Local Arenal (bajo del Edf. Arenal).
 *
 * No son viviendas vacacionales y no se mezclan con ellas: van en sus propias
 * colecciones (`locales`, `cobrosLocales`, `gastosLocales`) y no entran en las
 * cuentas ni en la hoja de cada apartamento. Lo que tienen distinto:
 *
 * - El inquilino es una **empresa**, así que **retiene el 19 %** (IRPF) y nos
 *   paga la renta menos esa retención.
 * - **Sin IGIC** (decisión de Luis).
 * - La renta sube cuando y como diga el contrato (IPC u otra cosa): la app
 *   **no se inventa el IPC**, avisa en el mes de la subida y la renta nueva se
 *   apunta a mano.
 * - El **IBI** se le puede repercutir al inquilino, en el mes que se diga.
 * - Facturan Luis y Carmen; la factura se hace en la oficina.
 */

export const COL_LOCALES = 'locales'
export const COL_COBROS_LOCALES = 'cobrosLocales'
export const COL_GASTOS_LOCALES = 'gastosLocales'

/** Retención que practica una empresa inquilina, salvo que el contrato diga otra. */
export const RETENCION_POR_DEFECTO = 19

export type SubidaRenta = 'ipc' | 'fija' | 'contrato' | 'ninguna'

export const SUBIDA_LABEL: Record<SubidaRenta, string> = {
  ipc: 'Según el IPC',
  fija: 'Un % fijo',
  contrato: 'Lo que diga el contrato',
  ninguna: 'No sube',
}

/** Una renta y desde qué mes vale. La más reciente que ya ha empezado manda. */
export interface TramoRenta {
  /** AAAA-MM */
  desde: string
  /** Renta mensual SIN retención (la base de la factura). */
  importe: number
  nota?: string
}

export interface Local {
  id: string
  nombre: string
  /** Dónde está, para la fachada de Edificios. */
  edificio?: string
  activo: boolean

  inquilino: string
  /** CIF de la empresa, para la factura. */
  cif?: string
  contacto?: string

  /** AAAA-MM-DD */
  inicio: string
  fin?: string

  rentas: TramoRenta[]
  /** Día del mes en que se paga (1–31). */
  diaPago: number
  fianza?: number

  subida: SubidaRenta
  /** Si la subida es fija, el %. */
  subidaPct?: number
  /** Mes del año (1–12) en que toca la subida. */
  mesSubida?: number

  /** % de retención; 19 salvo que el contrato diga otro. */
  retencionPct: number
  /** El tipo de impuesto que aplica, tal como lo diga el gestor. Texto libre. */
  impuestoNota?: string

  ibiRepercutido: boolean
  ibiAnual?: number
  /** Mes (1–12) en que se le repercute el IBI. */
  ibiMes?: number

  /** Quién factura. Por defecto, Luis y Carmen. */
  facturan?: string
  notas?: string

  /** El contrato firmado, guardado como los justificantes. */
  contrato?: Justificante & { subidoAt: string; subidoPor: string }

  createdAt: string
}

export interface CobroLocal {
  id: string
  localId: string
  /** Mes al que corresponde: AAAA-MM. */
  mes: string
  /** Cuándo llegó el dinero: AAAA-MM-DD. */
  fecha: string
  /** Base de la factura: renta (+ IBI si se repercute ese mes). */
  base: number
  /** Lo retenido. */
  retencion: number
  /** Lo que entra: base − retención. */
  cobrado: number
  /** Pagado en efectivo, no por el banco. */
  efectivo?: boolean
  nota?: string
  by: string
  createdAt: string
}

export interface GastoLocal {
  id: string
  localId: string
  /** AAAA-MM-DD */
  fecha: string
  concepto: string
  importe: number
  by: string
  createdAt: string
}

const r2 = (n: number) => Math.round(n * 100) / 100

export const mesDe = (fecha: string) => fecha.slice(0, 7)

export function mesActual(hoy = new Date()): string {
  return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`
}

/** La renta que vale en ese mes, o 0 si el contrato aún no había empezado. */
export function rentaDelMes(local: Local, mes: string): number {
  if (mes < mesDe(local.inicio)) return 0
  if (local.fin && mes > mesDe(local.fin)) return 0
  const vale = [...local.rentas].filter(t => t.desde <= mes).sort((a, b) => b.desde.localeCompare(a.desde))[0]
  return vale ? vale.importe : 0
}

export interface PrevistoMes {
  mes: string
  renta: number
  ibi: number
  base: number
  retencion: number
  aCobrar: number
}

/**
 * Lo que toca facturar y cobrar ese mes.
 *
 * El IBI repercutido va **dentro de la base** de ese mes, y la retención se
 * aplica sobre todo (renta + IBI), que es como lo trata Hacienda.
 */
export function previstoDelMes(local: Local, mes: string): PrevistoMes {
  const renta = rentaDelMes(local, mes)
  const ibi = renta > 0 && local.ibiRepercutido && local.ibiAnual && local.ibiMes === Number(mes.slice(5, 7))
    ? local.ibiAnual : 0
  const base = r2(renta + ibi)
  const retencion = r2(base * (local.retencionPct ?? RETENCION_POR_DEFECTO) / 100)
  return { mes, renta, ibi, base, retencion, aCobrar: r2(base - retencion) }
}

export function mesesDelAnio(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
}

/** El primer año que se lleva: lo anterior no se reclama desde aquí. */
export const LOCALES_DESDE = '2027-01'

export interface FilaMesLocal extends PrevistoMes {
  cobros: CobroLocal[]
  cobrado: number
  baseCobrada: number
  retenido: number
  /** a cobrar − cobrado */
  falta: number
  estado: 'sin-renta' | 'anterior' | 'futuro' | 'pendiente' | 'vencido' | 'cobrado' | 'de-mas'
}

/** Ya pasó el día de pago de ese mes. */
export function vencido(local: Local, mes: string, hoy = new Date()): boolean {
  const [y, m] = mes.split('-').map(Number)
  const ultimo = new Date(y, m, 0).getDate()
  const limite = new Date(y, m - 1, Math.min(local.diaPago || 1, ultimo), 23, 59, 59)
  return hoy > limite
}

export function filasDelAnio(local: Local, cobros: CobroLocal[], year: number, hoy = new Date()): FilaMesLocal[] {
  const actual = mesActual(hoy)
  return mesesDelAnio(year).map(mes => {
    const p = previstoDelMes(local, mes)
    const suyos = cobros.filter(c => c.localId === local.id && c.mes === mes)
    const cobrado = r2(suyos.reduce((s, c) => s + c.cobrado, 0))
    const baseCobrada = r2(suyos.reduce((s, c) => s + c.base, 0))
    const retenido = r2(suyos.reduce((s, c) => s + c.retencion, 0))
    const falta = r2(p.aCobrar - cobrado)
    let estado: FilaMesLocal['estado']
    if (p.base === 0 && !suyos.length) estado = 'sin-renta'
    else if (falta < -0.5) estado = 'de-mas'
    else if (Math.abs(falta) <= 0.5) estado = 'cobrado'
    else if (mes < LOCALES_DESDE) estado = 'anterior'
    else if (mes > actual) estado = 'futuro'
    else estado = vencido(local, mes, hoy) ? 'vencido' : 'pendiente'
    return { ...p, cobros: suyos, cobrado, baseCobrada, retenido, falta, estado }
  })
}

export interface AvisoLocal {
  local: Local
  tipo: 'sin-cobrar' | 'subida' | 'fin-contrato'
  texto: string
  meses?: string[]
}

/**
 * Lo que sale en el Dashboard:
 * - meses ya vencidos sin cobrar del todo (desde que se lleva en la app);
 * - el mes de la subida, si la renta no se ha actualizado todavía este año;
 * - un contrato que se acaba en los próximos 90 días.
 */
export function avisosLocales(locales: Local[], cobros: CobroLocal[], hoy = new Date()): AvisoLocal[] {
  const avisos: AvisoLocal[] = []
  const actual = mesActual(hoy)
  const year = hoy.getFullYear()
  for (const l of locales) {
    if (!l.activo) continue
    const meses: string[] = []
    for (let y = Number(LOCALES_DESDE.slice(0, 4)); y <= year; y++) {
      for (const f of filasDelAnio(l, cobros, y, hoy)) {
        if (f.mes < LOCALES_DESDE || f.mes > actual) continue
        if (f.estado === 'vencido') meses.push(f.mes)
      }
    }
    if (meses.length) avisos.push({ local: l, tipo: 'sin-cobrar', meses, texto: '' })

    if (l.subida !== 'ninguna' && l.mesSubida) {
      const mesSubida = `${year}-${String(l.mesSubida).padStart(2, '0')}`
      const empezo = mesDe(l.inicio)
      // La primera subida es al año de empezar, no el mismo año del contrato.
      const toca = mesSubida >= LOCALES_DESDE && actual >= mesSubida && mesSubida > empezo && Number(mesSubida.slice(0, 4)) > Number(empezo.slice(0, 4))
      const yaSubida = l.rentas.some(t => t.desde >= mesSubida)
      if (toca && !yaSubida) avisos.push({ local: l, tipo: 'subida', texto: SUBIDA_LABEL[l.subida] + (l.subida === 'fija' && l.subidaPct ? ` (${l.subidaPct} %)` : '') })
    }

    if (l.fin) {
      const dias = (new Date(l.fin).getTime() - hoy.getTime()) / 86400000
      if (dias >= 0 && dias <= 90) avisos.push({ local: l, tipo: 'fin-contrato', texto: l.fin })
    }
  }
  return avisos
}

export interface TotalesLocalAnio {
  local: Local
  meses: FilaMesLocal[]
  base: number
  retencion: number
  cobrado: number
  gastos: number
  /** base − gastos: lo que el local deja antes de impuestos. */
  beneficio: number
}

export function totalesDelAnio(locales: Local[], cobros: CobroLocal[], gastos: GastoLocal[], year: number, hoy = new Date()): TotalesLocalAnio[] {
  return locales
    .filter(l => l.activo || cobros.some(c => c.localId === l.id && c.mes.startsWith(String(year))))
    .map(l => {
      const meses = filasDelAnio(l, cobros, year, hoy)
      const base = r2(meses.reduce((s, m) => s + m.baseCobrada, 0))
      const retencion = r2(meses.reduce((s, m) => s + m.retenido, 0))
      const cobrado = r2(meses.reduce((s, m) => s + m.cobrado, 0))
      const g = r2(gastos.filter(x => x.localId === l.id && x.fecha.startsWith(String(year))).reduce((s, x) => s + x.importe, 0))
      return { local: l, meses, base, retencion, cobrado, gastos: g, beneficio: r2(base - g) }
    })
}

/** Gastos de un local en ese mes (AAAA-MM). */
export function gastosDelMes(gastos: GastoLocal[], mes: string, localId?: string): number {
  return r2(gastos.filter(g => g.fecha.startsWith(mes) && (!localId || g.localId === localId)).reduce((s, g) => s + g.importe, 0))
}

/** Base cobrada de todos los locales en ese mes. */
export function baseLocalesDelMes(cobros: CobroLocal[], mes: string, efectivo?: boolean): number {
  return r2(cobros.filter(c => c.mes === mes && (efectivo === undefined || !!c.efectivo === efectivo)).reduce((s, c) => s + c.base, 0))
}

// ─── Leer el contrato ─────────────────────────────────────────────────────────

/** Lo que se ha podido sacar del texto del contrato. Todo es una propuesta. */
export interface DatosContrato {
  inquilino?: string
  cif?: string
  renta?: number
  fianza?: number
  diaPago?: number
  inicio?: string
  fin?: string
  subida?: SubidaRenta
  ibiRepercutido?: boolean
  /** De dónde salió cada dato, para enseñarlo al lado. */
  pistas: Record<string, string>
}

const MESES_TXT = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** «1.234,56» o «1234.56» → número. */
export function leeImporte(s: string): number | undefined {
  let t = s.replace(/[^\d.,]/g, '')
  if (!t) return undefined
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{3}(\D|$)/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '')
  else t = t.replace(/,/g, '')
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function leeFecha(s: string): string | undefined {
  const num = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
  if (num) {
    const y = num[3].length === 2 ? `20${num[3]}` : num[3]
    return `${y}-${num[2].padStart(2, '0')}-${num[1].padStart(2, '0')}`
  }
  const txt = s.toLowerCase().match(/(\d{1,2})\s+de\s+([a-záéíóú]+)\s+de\s+(\d{4})/)
  if (txt) {
    const m = MESES_TXT.indexOf(txt[2])
    if (m >= 0) return `${txt[3]}-${String(m + 1).padStart(2, '0')}-${txt[1].padStart(2, '0')}`
  }
  return undefined
}

/**
 * Saca del texto del contrato lo que se pueda reconocer con seguridad. No es
 * una lectura perfecta: lo que encuentra se propone en la ficha, con la frase
 * de donde salió, y **se revisa antes de guardar**.
 */
export function leeContrato(texto: string): DatosContrato {
  const t = texto.replace(/\s+/g, ' ')
  const d: DatosContrato = { pistas: {} }
  const frase = (i: number) => t.slice(Math.max(0, i - 60), i + 120).trim()

  const cif = t.match(/\b(?:C\.?I\.?F\.?|N\.?I\.?F\.?)[:\s nº°.-]*([A-HJ-NP-SUVW]-?\d{7}-?[0-9A-J])\b/i)
  if (cif) { d.cif = cif[1].replace(/-/g, '').toUpperCase(); d.pistas.cif = frase(cif.index ?? 0) }

  const emp = t.match(/([A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 .,&-]{2,60}?,?\s+S\.?\s?L\.?U?\.?|[A-ZÁÉÍÓÚÑ0-9][A-ZÁÉÍÓÚÑ0-9 .,&-]{2,60}?,?\s+S\.?\s?A\.?)(?=[\s,;])/)
  if (emp) { d.inquilino = emp[1].replace(/\s+/g, ' ').trim(); d.pistas.inquilino = frase(emp.index ?? 0) }

  const renta = t.match(/(?:renta|alquiler|precio)[^.]{0,120}?(\d{1,3}(?:[.]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(?:€|euros|eur)/i)
  if (renta) { d.renta = leeImporte(renta[1]); d.pistas.renta = frase(renta.index ?? 0) }

  const fianza = t.match(/fianza[^.]{0,140}?(\d{1,3}(?:[.]\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s?(?:€|euros|eur)/i)
  if (fianza) { d.fianza = leeImporte(fianza[1]); d.pistas.fianza = frase(fianza.index ?? 0) }

  const dia = t.match(/(?:dentro de los|antes del(?: día)?|el día)\s+(\d{1,2})\s+(?:primeros días|de cada mes|días)/i)
  if (dia) { const n = Number(dia[1]); if (n >= 1 && n <= 31) { d.diaPago = n; d.pistas.diaPago = frase(dia.index ?? 0) } }

  const ini = t.match(/(?:entrar[áa] en vigor|comenzar[áa]|con efectos? desde|a partir del?|desde el)\s+(?:el\s+)?(?:d[ií]a\s+)?([0-9]{1,2}(?:[/.-][0-9]{1,2}[/.-][0-9]{2,4}|\s+de\s+[a-záéíóú]+\s+de\s+[0-9]{4}))/i)
  if (ini) { d.inicio = leeFecha(ini[1]); d.pistas.inicio = frase(ini.index ?? 0) }

  const fin = t.match(/(?:hasta el|finalizar[áa](?: el)?|vencimiento el)\s+(?:d[ií]a\s+)?([0-9]{1,2}(?:[/.-][0-9]{1,2}[/.-][0-9]{2,4}|\s+de\s+[a-záéíóú]+\s+de\s+[0-9]{4}))/i)
  if (fin) { d.fin = leeFecha(fin[1]); d.pistas.fin = frase(fin.index ?? 0) }

  const ipc = t.match(/(?:I\.?P\.?C\.?|[ií]ndice de precios)/i)
  if (ipc) { d.subida = 'ipc'; d.pistas.subida = frase(ipc.index ?? 0) }

  const ibi = t.match(/\bI\.?B\.?I\.?\b|impuesto sobre bienes inmuebles/i)
  if (ibi) { d.ibiRepercutido = true; d.pistas.ibiRepercutido = frase(ibi.index ?? 0) }

  return d
}
