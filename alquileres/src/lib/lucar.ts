/**
 * Estado financiero Lu&Car (Luis, 28/12/2026): lo de Luis y Carmen como
 * propietarios, mes a mes y del año. **De momento solo lo ve Luis**, y por eso
 * sus datos van en colecciones propias que las reglas de Firestore solo le
 * dejan leer a él (`lucarApuntes`, `lucarRegistro`) y con su propio registro:
 * el Registro general lo ve también Rober.
 *
 * Los ingresos y gastos de los alquileres salen solos de la app (viviendas y
 * locales). Lo demás se apunta a mano o se sube en Excel:
 * - **Entregas a cuenta**, **compensación de nóminas** y **pagos de caja**: lo
 *   que Ofipapel les adelanta a Luis y Carmen a cuenta de sus nóminas.
 * - **Impuestos**: lo que diga el gestor.
 * - **Otros gastos** que no sean de un inmueble concreto.
 */

export const COL_LUCAR = 'lucarApuntes'
export const COL_LUCAR_REGISTRO = 'lucarRegistro'

export type TipoLucar = 'gasto' | 'entrega' | 'nomina' | 'caja' | 'impuesto'

export const TIPO_LUCAR: Record<TipoLucar, string> = {
  gasto: 'Otros gastos',
  entrega: 'Entregas a cuenta',
  nomina: 'Compensación de nóminas',
  caja: 'Pagos de caja',
  impuesto: 'Impuestos',
}

export interface ApunteLucar {
  id: string
  /** AAAA-MM-DD */
  fecha: string
  tipo: TipoLucar
  concepto: string
  importe: number
  origen: 'manual' | 'excel'
  fichero?: string
  by: string
  createdAt: string
}

export interface RegistroLucar {
  id: string
  at: string
  by: string
  que: string
  texto?: string
}

const r2 = (n: number) => Math.round(n * 100) / 100

export interface FilaLucar {
  mes: number
  /** Por banco (transferencia u otro). */
  ingresosViviendas: number
  ingresosViviendasEfectivo: number
  ingresosLocales: number
  ingresosLocalesEfectivo: number
  ingresos: number
  gastosViviendas: number
  gastosLocales: number
  otrosGastos: number
  gastos: number
  entregas: number
  nominas: number
  caja: number
  /** ingresos − gastos − entregas − compensación − caja */
  beneficio: number
  impuestos: number
  /** beneficio − impuestos */
  resultado: number
}

export interface DatosMes {
  ingresosViviendas: number
  ingresosViviendasEfectivo: number
  gastosViviendas: number
  ingresosLocales: number
  ingresosLocalesEfectivo: number
  gastosLocales: number
}

export function filaLucar(mes: number, auto: DatosMes, apuntes: ApunteLucar[]): FilaLucar {
  const suma = (t: TipoLucar) => r2(apuntes.filter(a => a.tipo === t).reduce((s, a) => s + a.importe, 0))
  const ingresos = r2(auto.ingresosViviendas + auto.ingresosViviendasEfectivo + auto.ingresosLocales + auto.ingresosLocalesEfectivo)
  const otrosGastos = suma('gasto')
  const gastos = r2(auto.gastosViviendas + auto.gastosLocales + otrosGastos)
  const entregas = suma('entrega'), nominas = suma('nomina'), caja = suma('caja'), impuestos = suma('impuesto')
  const beneficio = r2(ingresos - gastos - entregas - nominas - caja)
  return {
    mes, ...auto, ingresos, otrosGastos, gastos, entregas, nominas, caja,
    beneficio, impuestos, resultado: r2(beneficio - impuestos),
  }
}

export function sumaFilas(filas: FilaLucar[]): Omit<FilaLucar, 'mes'> {
  const k = ['ingresosViviendas', 'ingresosViviendasEfectivo', 'ingresosLocales', 'ingresosLocalesEfectivo', 'ingresos', 'gastosViviendas', 'gastosLocales', 'otrosGastos', 'gastos', 'entregas', 'nominas', 'caja', 'beneficio', 'impuestos', 'resultado'] as const
  const t = {} as Omit<FilaLucar, 'mes'>
  for (const c of k) t[c] = r2(filas.reduce((s, f) => s + f[c], 0))
  return t
}

// ─── Excel ────────────────────────────────────────────────────────────────────

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** De qué tipo es un apunte por lo que dice su columna «Tipo» o su concepto. */
export function tipoDeTexto(s: string): TipoLucar | null {
  const t = sinTildes(s)
  if (/entrega|a cuenta/.test(t)) return 'entrega'
  if (/nomina|compensac/.test(t)) return 'nomina'
  if (/\bcaja\b/.test(t)) return 'caja'
  if (/impuesto|irpf|hacienda|modelo|igic|tributo/.test(t)) return 'impuesto'
  if (/gasto/.test(t)) return 'gasto'
  return null
}

function fechaDe(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
  }
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000)
    return d.toISOString().slice(0, 10)
  }
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    const iso = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  }
  return null
}

function importeDe(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string') {
    let t = v.replace(/[€\s]/g, '')
    if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.')
    const n = Number(t)
    return Number.isFinite(n) && t !== '' ? n : null
  }
  return null
}

export interface LecturaExcelLucar {
  apuntes: Omit<ApunteLucar, 'id' | 'by' | 'createdAt' | 'origen' | 'fichero'>[]
  /** Filas que no se han podido leer, con el motivo. */
  saltadas: string[]
  /** El Excel no trae columna de tipo: hay que elegirlo para todo. */
  sinTipo: boolean
}

/**
 * Lee un Excel con una fila de títulos: Fecha, Concepto, Importe y, si la hay,
 * Tipo. Sin columna de tipo, se deduce del concepto o se elige para todo.
 */
export function leeExcelLucar(filas: unknown[][], tipoPorDefecto: TipoLucar | null): LecturaExcelLucar {
  const cab = filas.findIndex(f => {
    const t = f.map(c => sinTildes(String(c ?? '')))
    return t.some(c => c.includes('fecha')) && t.some(c => c.includes('importe') || c.includes('cantidad') || c === 'euros')
  })
  if (cab < 0) return { apuntes: [], saltadas: ['No encuentro la fila de títulos (Fecha, Concepto, Importe).'], sinTipo: false }
  const t = filas[cab].map(c => sinTildes(String(c ?? '')))
  const col = (...p: string[]) => t.findIndex(c => p.some(x => c.includes(x)))
  const cF = col('fecha'), cC = col('concepto', 'descrip'), cI = col('importe', 'cantidad', 'euros'), cT = col('tipo')
  const apuntes: LecturaExcelLucar['apuntes'] = []
  const saltadas: string[] = []
  filas.slice(cab + 1).forEach((f, i) => {
    if (f.every(c => c === null || c === '')) return
    const n = cab + i + 2
    const fecha = fechaDe(f[cF])
    const importe = importeDe(f[cI])
    const concepto = cC >= 0 ? String(f[cC] ?? '').trim() : ''
    const tipo = (cT >= 0 ? tipoDeTexto(String(f[cT] ?? '')) : null) ?? tipoDeTexto(concepto) ?? tipoPorDefecto
    if (!fecha) { saltadas.push(`Fila ${n}: sin fecha`); return }
    if (importe === null) { saltadas.push(`Fila ${n}: sin importe`); return }
    if (!tipo) { saltadas.push(`Fila ${n}: no sé de qué tipo es («${concepto}»)`); return }
    apuntes.push({ fecha, tipo, concepto: concepto || TIPO_LUCAR[tipo], importe: r2(Math.abs(importe)) })
  })
  return { apuntes, saltadas, sinTipo: cT < 0 }
}
