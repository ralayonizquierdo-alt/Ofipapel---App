import { MONTH_NAMES_ES } from './dateUtils'
import {
  ETIQUETA_EXCEL, ORDEN_CONCEPTOS, gastoMes, totalAnual, totalConcepto, type RejillaInmueble,
} from './cuentas'
import type { ExpenseType } from '../types'

/**
 * Las líneas de gasto que salen SIEMPRE, aunque estén a cero, como
 * recordatorio de lo que hay que meter cada año (Luis, 17/12/2026): las que
 * llevaba el ejercicio 2025. Las demás salen solo si tienen algo.
 */
export const LINEAS_FIJAS: (ExpenseType | 'reparaciones')[] = [
  'electricidad', 'comunidad', 'ibi', 'basura', 'otro', 'reparaciones',
]

const conceptosDe = (usados: (ExpenseType | 'reparaciones')[]) =>
  ORDEN_CONCEPTOS.filter(c => LINEAS_FIJAS.includes(c) || usados.includes(c))
import { redondea } from './deducible'

/**
 * La hoja de la asesoría, fila a fila.
 *
 * Es un paso intermedio a propósito: de aquí sale tanto la tabla que se ve y
 * se imprime como el .xlsx que se descarga, así que el papel y el Excel no
 * pueden salir distintos por mucho que se toque uno de los dos. La forma es la
 * del Excel de siempre —conceptos en vertical, los doce meses en horizontal,
 * TOTAL AÑO y TOTAL DEDUCIBLE al final— porque es la que la asesoría lleva
 * años leyendo.
 */

export type TipoFila =
  /** Nombre del inmueble, abre cada bloque. */
  | 'titulo'
  /** % de ocupación y días: van antes de la rejilla, como en el Excel. */
  | 'meta'
  /** CONCEPTO/MES · ENERO … · TOTAL AÑO · TOTAL DEDUCIBLE */
  | 'cabecera'
  /** Rótulo suelto («GASTOS»), sin cifras. */
  | 'seccion'
  | 'dato'
  | 'total'

export type Formato = 'euros' | 'porcentaje' | 'entero' | 'texto' | 'ninguno'

export interface FilaHoja {
  tipo: TipoFila
  etiqueta: string
  /** Los doce meses, de enero a diciembre. null = celda vacía. */
  meses: (number | string | null)[]
  anio: number | string | null
  /** Columna NO DEDUCIBLES (comisiones de las agencias), antes de TOTAL DEDUCIBLE. */
  noDeducible: number | string | null
  deducible: number | string | null
  formato: Formato
}

const vacios = (): null[] => Array(12).fill(null)
const suma = (xs: number[]) => redondea(xs.reduce((s, x) => s + x, 0))
const cero = (): number[] => Array(12).fill(0)
/** La suma de las comisiones de un apartamento, mes a mes. */
const comisionesDe = (lineas: LineaComision[], aptId: string): number[] =>
  lineas.reduce((t, l) => t.map((v, i) => redondea(v + (l.porApt.get(aptId)?.[i] ?? 0))), cero())

const MESES_CORTOS = MONTH_NAMES_ES.map(m => m.toUpperCase())

/**
 * Las comisiones de las agencias (REGLA de Luis, 17/12/2026): son **solo
 * orientativas**, para saber cuánto nos han cobrado, y **no se deducen**, porque
 * se declara el neto. Van como primera línea de GASTOS, mes a mes, y su total
 * va en rojo en la columna **NO DEDUCIBLES**; TOTAL DEDUCIBLE no las lleva, así
 * que el rendimiento no cambia. La cifra es la de Control de gestoras.
 */
/** Las dos comisiones, cada una en su línea (Luis, 17/12/2026). */
export interface LineaComision {
  etiqueta: string
  /** Por apartamento, los doce meses. */
  porApt: Map<string, number[]>
  /** Apartamentos donde la línea sale aunque esté vacía (la de SOC, hasta que funcione). */
  enBlancoPara?: string[]
}
export const COMISION_REALE_STATE = 'Comisión Reale State (15 %)'
export const COMISION_BOOKING = 'Comisión Booking (15 %)'
/** En blanco hasta que se hagan operativos los gastos de SOC (Luis, 17/12/2026). */
export const COMISION_SOC = 'Comisión SOC'
export const CABECERA_NO_DEDUCIBLES = 'NO DEDUCIBLES · Comisiones Agencias'

/** Construye las filas de un ejercicio a partir de la rejilla ya calculada. */
export function hojaAsesoria(
  rejillas: RejillaInmueble[], year: number, comisiones: LineaComision[] = [],
): FilaHoja[] {
  const filas: FilaHoja[] = []
  const conDatos = rejillas.filter(r =>
    r.meses.some(m => m.ingresos || m.gastos || m.diasAlquilados))

  for (const r of conDatos) {
    filas.push({ tipo: 'titulo', etiqueta: r.apt.name, meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'ninguno' })

    const diasTotales = totalAnual(r, m => m.diasTotales)
    const diasAlq = totalAnual(r, m => m.diasAlquilados)
    filas.push({
      tipo: 'meta', etiqueta: '% DE OCUPACIÓN',
      meses: r.meses.map(m => m.ocupacion),
      anio: diasTotales ? diasAlq / diasTotales : 0, noDeducible: null, deducible: null, formato: 'porcentaje',
    })
    filas.push({
      tipo: 'meta', etiqueta: 'DIAS TOTALES',
      meses: r.meses.map(m => m.diasTotales), anio: diasTotales, noDeducible: null, deducible: null, formato: 'entero',
    })
    filas.push({
      tipo: 'meta', etiqueta: 'DIAS ALQUILADO',
      meses: r.meses.map(m => m.diasAlquilados), anio: diasAlq, noDeducible: null, deducible: null, formato: 'entero',
    })

    filas.push({
      tipo: 'cabecera', etiqueta: 'CONCEPTO/MES',
      meses: MESES_CORTOS, anio: 'TOTAL AÑO', noDeducible: CABECERA_NO_DEDUCIBLES, deducible: 'TOTAL DEDUCIBLE', formato: 'texto',
    })

    const ingresos = totalAnual(r, m => m.ingresos)
    filas.push({
      tipo: 'dato', etiqueta: 'Ingresos brutos (NETO Propiedad)',
      meses: r.meses.map(m => m.ingresos), anio: ingresos, noDeducible: null, deducible: ingresos, formato: 'euros',
    })
    filas.push({
      tipo: 'dato', etiqueta: 'IGIC repercutido (7 %)',
      meses: r.meses.map(m => m.igic), anio: totalAnual(r, m => m.igic), noDeducible: null, deducible: null, formato: 'euros',
    })

    filas.push({ tipo: 'seccion', etiqueta: 'GASTOS', meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'ninguno' })

    for (const l of comisiones) {
      const meses = l.porApt.get(r.apt.id) ?? cero()
      const t = suma(meses)
      if (t) filas.push({
        tipo: 'dato', etiqueta: l.etiqueta,
        meses, anio: t, noDeducible: t, deducible: null, formato: 'euros',
      })
      else if (l.enBlancoPara?.includes(r.apt.id)) filas.push({
        tipo: 'dato', etiqueta: l.etiqueta,
        meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'euros',
      })
    }
    const com = comisionesDe(comisiones, r.apt.id)
    const totalCom = suma(com)

    for (const c of conceptosDe(r.conceptos)) {
      const t = totalConcepto(r, c)
      filas.push({
        tipo: 'dato', etiqueta: ETIQUETA_EXCEL[c],
        meses: r.meses.map(m => gastoMes(m, c)),
        anio: t.gasto, noDeducible: null, deducible: t.deducible, formato: 'euros',
      })
    }

    filas.push({
      tipo: 'total', etiqueta: 'TOTAL GASTOS',
      meses: r.meses.map((m, i) => redondea(m.gastos + com[i])),
      anio: redondea(totalAnual(r, m => m.gastos) + totalCom),
      noDeducible: totalCom || null,
      deducible: totalAnual(r, m => m.deducible), formato: 'euros',
    })
  }

  if (conDatos.length > 1) {
    filas.push({ tipo: 'titulo', etiqueta: `TOTAL ${year}`, meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'ninguno' })
    filas.push({
      tipo: 'cabecera', etiqueta: 'CONCEPTO/MES',
      meses: MESES_CORTOS, anio: 'TOTAL AÑO', noDeducible: CABECERA_NO_DEDUCIBLES, deducible: 'TOTAL DEDUCIBLE', formato: 'texto',
    })
    const porMes = (f: (r: RejillaInmueble, i: number) => number) =>
      Array.from({ length: 12 }, (_, i) => redondea(conDatos.reduce((s, r) => s + f(r, i), 0)))

    const ing = porMes((r, i) => r.meses[i].ingresos)
    filas.push({ tipo: 'dato', etiqueta: 'Ingresos brutos (NETO Propiedad)', meses: ing, anio: suma(ing), noDeducible: null, deducible: suma(ing), formato: 'euros' })
    filas.push({ tipo: 'seccion', etiqueta: 'GASTOS', meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'ninguno' })
    for (const l of comisiones) {
      const meses = porMes((r, i) => l.porApt.get(r.apt.id)?.[i] ?? 0)
      if (suma(meses)) filas.push({ tipo: 'dato', etiqueta: l.etiqueta, meses, anio: suma(meses), noDeducible: suma(meses), deducible: null, formato: 'euros' })
      else if (l.enBlancoPara?.some(id => conDatos.some(r => r.apt.id === id)))
        filas.push({ tipo: 'dato', etiqueta: l.etiqueta, meses: vacios(), anio: null, noDeducible: null, deducible: null, formato: 'euros' })
    }
    for (const c of conceptosDe(conDatos.flatMap(r => r.conceptos))) {
      const meses = porMes((r, i) => gastoMes(r.meses[i], c))
      const ded = redondea(conDatos.reduce((s, r) => s + totalConcepto(r, c).deducible, 0))
      filas.push({ tipo: 'dato', etiqueta: ETIQUETA_EXCEL[c], meses, anio: suma(meses), noDeducible: null, deducible: ded, formato: 'euros' })
    }
    const com = porMes((r, i) => comisionesDe(comisiones, r.apt.id)[i])
    const gas = porMes((r, i) => r.meses[i].gastos + comisionesDe(comisiones, r.apt.id)[i])
    const ded = suma(porMes((r, i) => r.meses[i].deducible))
    filas.push({ tipo: 'total', etiqueta: 'TOTAL GASTOS', meses: gas, anio: suma(gas), noDeducible: suma(com) || null, deducible: ded, formato: 'euros' })
    filas.push({
      tipo: 'total', etiqueta: 'RENDIMIENTO NETO',
      meses: vacios(), anio: redondea(suma(ing) - ded), noDeducible: null, deducible: null, formato: 'euros',
    })
  }

  return filas
}
