import { Fragment, useEffect, useState, useMemo, useCallback, type ReactNode } from 'react'
import { mesContable, mesContableCon } from '../lib/mesContable'
import { FileSpreadsheet, Printer, AlertTriangle, Plus, Banknote, Check } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import Modal from '../components/ui/Modal'
import { buscaTarifa, calcIGIC, PRECIO_DE_FUERA } from '../lib/priceCalc'
import PageHeader from '../components/ui/PageHeader'
import { MONTH_NAMES_ES, formatDate, today } from '../lib/dateUtils'
import { EJERCICIO_APP } from '../lib/cuentas'
import { ordenaApartamentos } from '../lib/apartamentos'
import { partesDeAlojamiento, devengoAcumulado, devengoDelMes, nochesEnMes, mesSiguiente } from '../lib/devengo'
import { ofertaDeReserva } from '../lib/oferta'
import { reclamaciones } from '../lib/reclamaciones'
import { useRecordado, useVuelveALaAltura } from '../lib/recordado'
import { useEnHistorial } from '../lib/volver'
import { useLocation, useNavigate } from 'react-router-dom'
import FichaCuadre from '../components/FichaCuadre'
import CeldaDesglose from '../components/CeldaDesglose'
import type { Apartment, Payment, PaymentMethod, Reservation } from '../types'
import { num, numSuelto } from '../lib/formato'
import Operativa from '../components/Operativa'
import { OPERATIVA_COBROS } from '../lib/operativas'

const QUARTERS = [
  { q: 1, months: [1, 2, 3], label: '1T (Ene–Mar)' },
  { q: 2, months: [4, 5, 6], label: '2T (Abr–Jun)' },
  { q: 3, months: [7, 8, 9], label: '3T (Jul–Sep)' },
  { q: 4, months: [10, 11, 12], label: '4T (Oct–Dic)' },
]

const TODOS_LOS_MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
/** Valor del selector de periodo que enseña los doce meses en una sola tabla. */
const ANUAL = -1
/** El que enseña los cobros uno a uno, colgando de su reserva. */
const POR_RESERVA = -2
/** El reporte de pagos: cada reserva con TODOS sus cobros, uno debajo de otro. */
const PAGOS = -3

type SortBy = 'nombre' | 'importe'
/** Un bloque de la pantalla: un trimestre, un mes suelto o el año entero. */
type Bloque = { key: string; months: number[]; label: string; corto: string; totalLabel: string }

/**
 * Un cobro en efectivo cuenta como tal cuando lo dice su forma de pago, y —para
 * los apuntes viejos que no la llevan— cuando la reserva era directa, que es
 * como se cobraban. El mismo criterio que el resumen anual de abajo.
 */
function esEfectivo(p: Payment, canalDirecto: boolean): boolean {
  return p.paymentMethod ? p.paymentMethod === 'efectivo' : canalDirecto
}

/** ¿Está el mes de hoy entre estos? Al entrar en Cobros se va a él (lib/recordado.ts). */
const esMesActual = (year: number, months: number[]) =>
  today().startsWith(String(year)) && months.includes(Number(today().slice(5, 7)))

export default function Collections() {
  const { reservations, payments, apartments: allApartments } = useData()
  const [nuevoCobro, setNuevoCobro] = useState(false)
  /** Al volver a Cobros, a la misma altura en que se dejó (Luis, 11/11/2026). */
  const altura = useVuelveALaAltura<HTMLDivElement>('cobros')
  /** La estancia cuya ficha de cuadre se está mirando (propietario, 02/11/2026). */
  const [cuadre, setCuadre] = useState<Reservation | null>(null)
  /** Cómo se agrupa el listado por reserva: por mes o por apartamento. */
  const [agrupaPor, setAgrupaPor] = useRecordado<'mes' | 'apartamento'>('cobros.agrupaPor', 'mes')
  const [year, setYear] = useState(new Date().getFullYear())
  /**
   * Los apartamentos que salen: los activos, y además cualquiera que tenga
   * reservas o cobros de ese año aunque esté dado de baja. Enseñar solo los
   * activos escondía el dinero de un piso que se deja de alquilar a mitad de
   * ejercicio, que sigue habiendo que declarar.
   */
  const apartments = useMemo(() => {
    const conMovimiento = new Set<string>()
    for (const r of reservations) if (r.checkIn?.startsWith(String(year)) || r.checkOut?.startsWith(String(year))) conMovimiento.add(r.apartmentId)
    for (const p of payments) {
      const r = reservations.find(x => x.id === p.reservationId)
      const apt = p.apartmentId ?? r?.apartmentId
      const cuando = mesContable(p, r)
      if (apt && cuando?.startsWith(String(year))) conMovimiento.add(apt)
    }
    return allApartments.filter(a => a.active || conMovimiento.has(a.id))
  }, [allApartments, reservations, payments, year])
  // La vista elegida se recuerda: es lo primero que se pierde al ir y volver.
  const [filterQ, setFilterQ] = useRecordado<number>('cobros.vista', 0)
  /** 0 = todos. Al elegir mes, el trimestre se ajusta solo al que lo contiene. */
  const [filterMes, setFilterMes] = useRecordado<number>('cobros.mes', 0)
  const [sortBy, setSortBy] = useState<SortBy>('nombre')
  /** '' = todos. Un solo apartamento es como se cuadra contra el Excel. */
  const [filterApt, setFilterApt] = useRecordado('cobros.apartamento', '')
  const navigate = useNavigate()
  // Desde la ficha de un aviso del Dashboard: «Todos los cobros del AP2B en 2026»
  // llega aquí con el piso y el año, y se enseña el listado por reserva.
  const location = useLocation()
  useEffect(() => {
    const v = (location.state as { verCobros?: { apt: string; anio: number } } | null)?.verCobros
    if (!v) return
    setFilterApt(v.apt); setYear(v.anio); setFilterMes(0); setFilterQ(POR_RESERVA)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])
  // Al volver atrás, la pantalla sale como se dejó: los mismos filtros y, si
  // había una ficha abierta, otra vez abierta. Ver lib/volver.ts.
  useEnHistorial('cobros', { year, filterQ, filterMes, filterApt }, f => {
    setYear(f.year); setFilterQ(f.filterQ); setFilterMes(f.filterMes); setFilterApt(f.filterApt)
  })
  useEnHistorial('ficha', cuadre?.id ?? null, id => setCuadre(id ? reservations.find(r => r.id === id) ?? null : null))

  /**
   * Mes al que pertenece un cobro, «AAAA-MM».
   *
   * Manda el mes contable del Excel cuando lo trae. Si no, el mes de la
   * reserva que paga (Luis, 09/11/2026: la de diciembre pagada el 5 de enero
   * es de diciembre). Ver lib/mesContable.ts.
   */
  const mesDe = useMemo(() => mesContableCon(reservations), [reservations])

  /**
   * Apartamento de un cobro: el suyo propio si lo lleva —los del Excel van por
   * apartamento— y si no, el de la estancia de la que cuelga.
   */
  const aptDe = useCallback((p: Payment) => {
    if (p.apartmentId) return p.apartmentId
    const r = reservations.find(x => x.id === p.reservationId)
    return r && r.status !== 'cancelada' ? r.apartmentId : undefined
  }, [reservations])

  const years = [...new Set(payments.map(p => mesDe(p)?.slice(0, 4)).filter(Boolean))].sort((a, b) => b!.localeCompare(a!))

  const getMonthAmount = useCallback((aptId: string, month: number): number => {
    const monthStr = `${year}-${String(month).padStart(2, '0')}`
    return payments
      .filter(p => p.received && mesDe(p) === monthStr && aptDe(p) === aptId)
      .reduce((s, p) => s + p.amount, 0)
  }, [year, payments, mesDe, aptDe])

  const getQuarterTotal = useCallback((aptId: string, months: number[]): number =>
    months.reduce((s, m) => s + getMonthAmount(aptId, m), 0),
  [getMonthAmount])

  // Todo lo que se enseña y se suma respeta el apartamento elegido: si se está
  // mirando el 104, el total de abajo tiene que ser el del 104 y no el de la casa.
  const visibleApts = filterApt ? apartments.filter((a: Apartment) => a.id === filterApt) : apartments
  const visibleAptIds = visibleApts.map(a => a.id)

  /** De lo cobrado ese mes, lo que entró en mano. */
  /**
   * Lo cobrado en un bloque de meses por un apartamento, partido en dos: lo
   * que llegó por banco y lo que llegó en mano. Es la contabilidad de la casa:
   * la transferencia se cuadra con el extracto y el efectivo con el recibo que
   * se le hizo al cliente, y sin separarlos no se puede cuadrar ninguna.
   */
  function desglose(aptId: string, months: number[]): { transf: number; efectivo: number } {
    let transf = 0, efectivo = 0
    for (const m of months) {
      const monthStr = `${year}-${String(m).padStart(2, '0')}`
      for (const p of payments) {
        if (!p.received || mesDe(p) !== monthStr || aptDe(p) !== aptId) continue
        const r = reservations.find(x => x.id === p.reservationId)
        if (esEfectivo(p, r?.channel === 'directo')) efectivo += p.amount
        else transf += p.amount
      }
    }
    return { transf, efectivo }
  }

  function getMonthEfectivo(month: number): number {
    const monthStr = `${year}-${String(month).padStart(2, '0')}`
    return payments
      .filter(p => {
        if (!p.received || mesDe(p) !== monthStr) return false
        const apt = aptDe(p)
        if (!apt || !visibleAptIds.includes(apt)) return false
        const r = reservations.find(x => x.id === p.reservationId)
        return esEfectivo(p, r?.channel === 'directo')
      })
      .reduce((s, p) => s + p.amount, 0)
  }


  function sortApartments(apts: Apartment[], months: number[]): Apartment[] {
    if (sortBy === 'nombre') return ordenaApartamentos(apts)
    return [...apts].sort((a, b) => getQuarterTotal(b.id, months) - getQuarterTotal(a.id, months))
  }


  // Qué tablas se pintan. Un mes elegido manda sobre el trimestre, y «todos los
  // meses» pone los doce en una sola fila, que es como está el Excel.
  const porReserva = filterQ === POR_RESERVA && !filterMes
  const porPagos = filterQ === PAGOS && !filterMes
  const bloques: Bloque[] = filterMes
    ? [{ key: `m${filterMes}`, months: [filterMes], label: `${MONTH_NAMES_ES[filterMes - 1]} ${year}`,
         corto: MONTH_NAMES_ES[filterMes - 1], totalLabel: 'TOTAL MES' }]
    : filterQ === ANUAL || porReserva || porPagos
      ? [{ key: 'anual', months: TODOS_LOS_MESES, label: `Todos los meses de ${year}`,
           corto: 'AÑO', totalLabel: 'TOTAL AÑO' }]
      : (filterQ ? QUARTERS.filter(qt => qt.q === filterQ) : QUARTERS).map(qt => ({
          key: `q${qt.q}`, months: qt.months, label: qt.label, corto: `${qt.q}T`, totalLabel: 'TRIMESTRE' }))

  const yearTotal = visibleApts.reduce((s, a) =>
    s + QUARTERS.reduce((q, qt) => q + getQuarterTotal(a.id, qt.months), 0), 0)

  /**
   * Lo que falta por cobrar del ejercicio.
   *
   * Esta pantalla contaba solo el dinero que ha entrado, así que una reserva
   * cobrada a medias no aparecía por ningún lado — es lo que dejó pasar el
   * pago parcial del 105. Se mira reserva a reserva: total menos lo cobrado.
   */
  const hoy = today()
  /**
  * Lo que falta por cobrar y lo cobrado de más, estancia a estancia.
  *
  * Solo de {EJERCICIO_APP} en adelante. De los años anteriores la app tiene dos
  * cosas que no se pueden restar entre sí: las estancias, que vinieron del
  * calendario de colores y llevan un importe estimado —muchas, cero—, y los
  * cobros, que salen del Excel y son los de verdad. Compararlos daba
  * disparates: 25.776 € «cobrados de más» en 2025, que eran estancias con
  * importe cero a las que se les había enganchado su cobro real.
  */
  const saldos = reservations
    .filter(r => r.status !== 'cancelada' && r.checkIn.startsWith(String(year))
      && year >= EJERCICIO_APP
      && (!filterApt || r.apartmentId === filterApt))
    .map(r => {
      const cobrado = payments
        .filter(p => p.reservationId === r.id && p.received)
        .reduce((s, p) => s + p.amount, 0)
      return { r, cobrado, falta: Math.round((r.total - cobrado) * 100) / 100 }
    })
    .sort((a, b) => a.r.checkOut.localeCompare(b.r.checkOut))
  // Medio céntimo de margen: un redondeo no es un impago.
  const porCobrar = saldos.filter(x => x.falta > 0.005)
  /**
   * Lo cobrado de más. Pasa a menudo —se paga un mes redondo, se adelanta de
   * más— y hasta ahora no se veía en ninguna parte, porque la pantalla solo
   * miraba lo que faltaba. No se devuelve ni se descuenta de nada: la estancia
   * queda cuadrada y el sobrante se queda en casa. Se enseña solo para saber
   * de dónde salió cada euro cuando no cuadre con una reserva.
   */
  const aFavor = saldos.filter(x => x.falta < -0.005)
  const totalAFavor = Math.round(aFavor.reduce((s, x) => s - x.falta, 0) * 100) / 100

  /** Terminadas y a medio cobrar: esto sí hay que reclamarlo. */
  const vencidas = porCobrar.filter(x => x.r.checkOut < hoy)
  const totalVencido = Math.round(vencidas.reduce((s, x) => s + x.falta, 0) * 100) / 100
  /** En marcha o por venir: se cobrarán a su tiempo. */
  const porVenir = porCobrar.filter(x => x.r.checkOut >= hoy)
  const totalPorVenir = Math.round(porVenir.reduce((s, x) => s + x.falta, 0) * 100) / 100
  const nombreApt = (id: string) => allApartments.find(a => a.id === id)?.name ?? id
  const eur = (n: number) =>
    `${num(n, 2)} €`

  function getAnnualBreakdown(aptId: string): { transferencia: number; efectivo: number; total: number } {
    const yearStr = String(year)
    const aptPayments = payments.filter(p =>
      p.received && mesDe(p)?.startsWith(yearStr) && aptDe(p) === aptId
    )
    let efectivo = 0
    let transferencia = 0
    for (const p of aptPayments) {
      const res = reservations.find(r => r.id === p.reservationId)
      if (esEfectivo(p, res?.channel === 'directo')) efectivo += p.amount
      else transferencia += p.amount
    }
    return { transferencia, efectivo, total: efectivo + transferencia }
  }

  function exportCSV() {
    const fmt = (n: number) => n > 0 ? num(n, 2) : '0,00'
    const rows: string[][] = []

    // El reporte de pagos se baja tal cual se ve: una línea por cobro, con su
    // reserva delante. Es lo que pidió el propietario para las estancias que se
    // pagan en varias veces y a lo largo de varios meses.
    if (porPagos) {
      rows.push([`Pagos por reserva — ${year}`])
      rows.push([])
      rows.push(['Apto.', 'Estancia', 'Noches', 'Importe reserva', 'Nº de pagos',
        'Fecha', 'Mes contable', 'Transferencia', 'Efectivo', 'Nº asiento',
        'Cobrado', 'Resto pdte.'])
      const corto = (iso?: string) => iso ? formatDate(iso).replace(/\/\d{2}(\d{2})$/, '/$1') : ''
      const fichas = reservations
        .filter(r => r.status !== 'cancelada' && (!filterApt || r.apartmentId === filterApt))
        .map(r => {
          const suyos = payments
            .filter(p => p.reservationId === r.id && p.received)
            .sort((a, b) => (mesDe(a) ?? '').localeCompare(mesDe(b) ?? '')
              || (a.paymentDate ?? '').localeCompare(b.paymentDate ?? ''))
          const cobrado = Math.round(suyos.reduce((x, p) => x + p.amount, 0) * 100) / 100
          return { r, suyos, cobrado, resto: Math.round((r.total - cobrado) * 100) / 100 }
        })
        .filter(f => f.suyos.some(p => (mesDe(p) ?? '').startsWith(String(year)))
          || (f.r.checkIn <= `${year}-12-31` && f.r.checkOut > `${year}-01-01`))
        .sort((a, b) => a.r.checkIn.localeCompare(b.r.checkIn)
          || a.r.apartmentId.localeCompare(b.r.apartmentId))
      for (const { r, suyos, cobrado, resto } of fichas) {
        const cab = [nombreApt(r.apartmentId), `${corto(r.checkIn)} al ${corto(r.checkOut)}`,
          `${r.nights}-N`, fmt(r.total), String(suyos.length)]
        if (suyos.length === 0) {
          rows.push([...cab, '', '', '', '', 'sin ningún cobro todavía', fmt(0), fmt(resto)])
          continue
        }
        suyos.forEach((p, k) => rows.push([
          ...(k === 0 ? cab : ['', '', '', '', '']),
          corto(p.paymentDate), p.mes ?? '',
          p.paymentMethod === 'efectivo' ? '' : fmt(p.amount),
          p.paymentMethod === 'efectivo' ? fmt(p.amount) : '',
          p.entryNumber ?? '',
          k === suyos.length - 1 ? fmt(cobrado) : '',
          k === suyos.length - 1 ? (Math.abs(resto) > 0.005 ? fmt(resto) : '') : '',
        ]))
      }
      descarga(rows, `pagos_por_reserva_${year}${filterApt ? `_${filterApt}` : ''}.csv`)
      return
    }

    // En la vista por reserva se baja lo que se está viendo: el detalle de cada
    // cobro. Es con lo que se cuadra contra el extracto o contra los recibos.
    if (porReserva) {
      rows.push([`Reservas y cobros — ${year}`])
      rows.push([])
      rows.push(['Mes', 'Apto.', 'Fecha reserva', 'Viene o sigue', 'Noches',
        'Importe reserva', 'Devengado mes',
        'Transferencia', 'Efectivo', 'Resto pdte.', 'Fecha cobro', 'Nº asiento', 'Cobrado mes'])
      const corto = (iso: string) => formatDate(iso).replace(/\/\d{2}(\d{2})$/, '/$1')
      const enMano = (p: Payment) => {
        const r = reservations.find(x => x.id === p.reservationId)
        return esEfectivo(p, r?.channel === 'directo')
      }
      /** El importe en la columna que toca, banco o mano, con el resto detrás. */
      const movimiento = (p: Payment, resto: string) => enMano(p)
        ? ['', fmt(p.amount), resto, p.paymentDate ? corto(p.paymentDate) : '', p.entryNumber ?? 'efectivo']
        : [fmt(p.amount), '', resto, p.paymentDate ? corto(p.paymentDate) : '', p.entryNumber ?? '']
      const delAnio = payments.filter(p => p.received && mesDe(p)?.startsWith(String(year))
        && (!filterApt || aptDe(p) === filterApt))
      for (let m = 1; m <= 12; m++) {
        const mm = `${year}-${String(m).padStart(2, '0')}`
        const usados = new Set<string>()
        for (const apt of visibleApts) {
          // Las que ocupan el mes, empiecen cuando empiecen: igual que en
          // pantalla, para que el papel y la pantalla digan lo mismo.
          const reservas = reservations
            .filter(r => r.apartmentId === apt.id && r.status !== 'cancelada'
              && r.checkIn <= `${mm}-31` && r.checkOut > `${mm}-01`)
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
          if (reservas.length === 0) {
            rows.push([MONTH_NAMES_ES[m - 1], apt.id, 'sin reservas', '', '', '', '', '', '', '', '', '', ''])
            continue
          }
          for (const r of reservas) {
            // Los cobros DE ESE MES. Antes se bajaban todos los del año en cada
            // mes que ocupaba la estancia, así que una reserva de tres meses
            // repetía su cobro tres veces en el Excel.
            const cobros = delAnio.filter(p => p.reservationId === r.id && mesDe(p) === mm)
            cobros.forEach(p => usados.add(p.id))
            const antes = r.checkIn.startsWith(mm) ? ''
              : Number(r.checkIn.slice(0, 4)) < year
                ? `viene de ${r.checkIn.slice(0, 4)}`
                : `viene de ${MONTH_NAMES_ES[Number(r.checkIn.slice(5, 7)) - 1].toLowerCase()}`
            const sigue = nochesEnMes(r, mesSiguiente(mm)) > 0
              ? `sigue en ${Number(mesSiguiente(mm).slice(0, 4)) > year
                  ? mesSiguiente(mm).slice(0, 4)
                  : MONTH_NAMES_ES[Number(mesSiguiente(mm).slice(5, 7)) - 1].toLowerCase()}`
              : ''
            // Las mismas columnas que la pantalla: el importe de la reserva con
            // su limpieza, lo devengado de ese mes (la limpieza entra en el mes
            // de entrada) y lo que queda por cobrar a final de ese mes.
            const cobradoHasta = payments
              .filter(p => p.reservationId === r.id && p.received && (mesDe(p) ?? '') <= mm)
              .reduce((x, p) => x + p.amount, 0)
            const pdte = Math.round((r.total - cobradoHasta) * 100) / 100
            const resto = pdte > 0.005 ? fmt(pdte) : ''
            const base = [MONTH_NAMES_ES[m - 1], apt.id,
              `${corto(r.checkIn)} al ${corto(r.checkOut)}`,
              [antes, sigue].filter(Boolean).join(' · '),
              `${nochesEnMes(r, mm)}-N`,
              fmt(r.total),
              fmt(devengoDelMes(r, mm))]
            if (cobros.length === 0) {
              const otros = delAnio.filter(x => x.reservationId === r.id)
              const hoy = today()
              const donde = otros.length === 0
                ? (r.checkIn > hoy ? 'aún no ha entrado'
                  : r.checkOut > hoy ? 'estancia en curso' : 'sin cobrar en todo el año')
                : `se cobró en ${[...new Set(otros.map(x => x.mes))].sort()
                    .map(x => MONTH_NAMES_ES[Number(x!.slice(5, 7)) - 1].toLowerCase()).join(' y ')}`
              rows.push([...base, '', '', resto, '', '', donde])
              continue
            }
            const cobrado = cobros.reduce((x, p) => x + p.amount, 0)
            cobros.forEach((p, k2) => rows.push([
              ...(k2 === 0 ? base : [MONTH_NAMES_ES[m - 1], apt.id, '', '', '', '', '']),
              ...movimiento(p, k2 === 0 ? resto : ''), k2 === 0 ? fmt(cobrado) : '']))
          }
        }
        for (const p of delAnio.filter(p => mesDe(p) === mm && !usados.has(p.id))) {
          rows.push([MONTH_NAMES_ES[m - 1], aptDe(p) ?? '', 'cobro sin reserva asociada', '', '', '', '',
            ...movimiento(p, ''), ''])
        }
      }
      rows.push([])
      rows.push(['TOTAL', '', '', '', '', '', '', '', '', '', '', '', fmt(delAnio.reduce((s, p) => s + p.amount, 0))])
      descarga(rows, `reservas_y_cobros_${year}${filterApt ? `_${filterApt}` : ''}.csv`)
      return
    }
    rows.push([`Cobros por Trimestres — ${year}`])
    rows.push([])

    for (const { months, label, corto, totalLabel } of bloques) {
      rows.push([label])
      rows.push(['Apartamento', ...months.map(m => MONTH_NAMES_ES[m - 1]),
        'Transferencia', 'Efectivo', 'IGIC 7%', totalLabel])
      const sorted = sortApartments(visibleApts, months)
      for (const apt of sorted) {
        const monthAmounts = months.map(m => getMonthAmount(apt.id, m))
        const total = monthAmounts.reduce((s, a) => s + a, 0)
        if (total === 0) continue
        const { transf, efectivo } = desglose(apt.id, months)
        rows.push([apt.name, ...monthAmounts.map(fmt),
          fmt(transf), fmt(efectivo), fmt(calcIGIC(total)), fmt(total)])
      }
      const qTotal = visibleApts.reduce((s, a) => s + getQuarterTotal(a.id, months), 0)
      const qIGIC = calcIGIC(qTotal)
      const qEfec = months.reduce((s, m) => s + getMonthEfectivo(m), 0)
      rows.push(['TOTAL ' + corto,
        ...months.map(m => fmt(visibleApts.reduce((s, a) => s + getMonthAmount(a.id, m), 0))),
        fmt(qTotal - qEfec), fmt(qEfec), fmt(qIGIC), fmt(qTotal)])
      // De ese total, lo cobrado en mano. Va en su propia fila, igual que en
      // pantalla: no es dinero aparte, es una parte de lo ya contado.
      rows.push(['DE ESO, EN EFECTIVO',
        ...months.map(m => fmt(getMonthEfectivo(m))), '', fmt(qEfec), '', ''])
      rows.push([])
    }

    rows.push(['Resumen anual ' + year])
    rows.push(['Apartamento', 'Transferencia', 'Efectivo', 'Total', 'IGIC 7%', 'Total con IGIC'])
    for (const apt of visibleApts) {
      const { transferencia, efectivo, total } = getAnnualBreakdown(apt.id)
      if (total === 0) continue
      const igic = calcIGIC(total)
      rows.push([apt.name, fmt(transferencia), fmt(efectivo), fmt(total), fmt(igic), fmt(total + igic)])
    }
    const igicTotal = calcIGIC(yearTotal)
    rows.push(['TOTAL ANUAL', '', '', fmt(yearTotal), fmt(igicTotal), fmt(yearTotal + igicTotal)])

    descarga(rows, `cobros_${year}${filterQ > 0 ? `_${filterQ}T` : ''}${filterMes ? `_${MONTH_NAMES_ES[filterMes - 1]}` : ''}${filterApt ? `_${filterApt}` : ''}.csv`)
  }

  /** El punto y coma y el BOM son lo que hace que Excel lo abra en columnas. */
  function descarga(rows: string[][], nombre: string) {
    const csv = rows.map(r => r.map(c => `"${c}"`).join(';')).join('\r\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    a.click()
    URL.revokeObjectURL(url)
  }

  function handlePrint() {
    window.print()
  }

  return (
    <div className="p-6" ref={altura}>
      {/* Con la ficha de cuadre abierta se imprime la ficha, no el listado: esta
          regla oculta toda la aplicación y dejaba la ficha en blanco (Luis,
          06/11/2026). La ficha se imprime sola con `solo-esto-al-imprimir`. */}
      <style>{`
        ${cuadre ? '' : `@media print {
          body > * { display: none !important; }
          #collections-print { display: block !important; }
          #collections-print { position: fixed; inset: 0; background: white; padding: 20px; }
        }`}
        #collections-print { display: none; }
      `}</style>

      <PageHeader
        title="Total Cobrado por Trimestres"
        subtitle="IGIC incluido al 7%"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <select value={year} onChange={e => setYear(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              {(years.length ? years : [String(year)]).map(y => <option key={y} value={y!}>{y}</option>)}
            </select>
            <select value={filterQ} onChange={e => { setFilterQ(Number(e.target.value)); setFilterMes(0) }}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value={0}>Trimestres (4 tablas)</option>
              <option value={ANUAL}>Todos los meses (una tabla)</option>
              <option value={POR_RESERVA}>Cobros según reserva</option>
              <option value={PAGOS}>Pagos por reserva (detalle)</option>
              {QUARTERS.map(qt => <option key={qt.q} value={qt.q}>{qt.label}</option>)}
            </select>
            <select value={filterMes} onChange={e => { setFilterMes(Number(e.target.value)); setFilterQ(0) }}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value={0}>Todos los meses</option>
              {MONTH_NAMES_ES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select value={filterApt} onChange={e => setFilterApt(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="">Todos los apartamentos</option>
              {apartments.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            {porReserva && (
              <select value={agrupaPor} onChange={e => setAgrupaPor(e.target.value as 'mes' | 'apartamento')}
                className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
                <option value="mes">Agrupar por mes</option>
                <option value="apartamento">Agrupar por apartamento</option>
              </select>
            )}
            <select value={sortBy} onChange={e => setSortBy(e.target.value as SortBy)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="nombre">Orden de la casa</option>
              <option value="importe">Ordenar por importe</option>
            </select>
            <button onClick={() => setNuevoCobro(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">
              <Plus size={15} /> Nuevo cobro
            </button>
            <button onClick={exportCSV}
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700 font-medium">
              <FileSpreadsheet size={15} /> Excel
            </button>
            <button onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-2 text-sm bg-slate-600 text-white rounded-lg hover:bg-slate-700 font-medium">
              <Printer size={15} /> Imprimir / PDF
            </button>
          </div>
        }
      />
      <Operativa titulo="Cobros" reglas={OPERATIVA_COBROS} />

      {/* Un descubierto es una estancia TERMINADA y sin cobrar del todo. Lo
          que está en marcha o por venir no es un descubierto —lo normal es
          cobrarlo durante la estancia o a la salida—, así que va aparte, en
          gris y plegado: se consulta, no avisa. */}
      {vencidas.length > 0 && (
        <div className="mb-6 bg-white rounded-xl shadow-sm border border-amber-200 overflow-hidden print:hidden">
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-3 flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-600 shrink-0" />
            <p className="text-sm font-semibold text-amber-900">
              Falta por cobrar de estancias ya terminadas: {eur(totalVencido)}
            </p>
          </div>
          <TablaSaldos filas={vencidas} nombreApt={nombreApt} eur={eur} vencidas onAbrir={setCuadre} />
        </div>
      )}

      {porVenir.length > 0 && (
        <details className="mb-6 bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden print:hidden">
          <summary className="px-5 py-3 text-sm text-slate-600 cursor-pointer select-none hover:bg-slate-50">
            Por cobrar de {porVenir.length === 1 ? 'una estancia que aún no ha terminado'
              : `${porVenir.length} estancias que aún no han terminado`}:{' '}
            <b className="text-slate-800">{eur(totalPorVenir)}</b>
            <span className="text-slate-400"> · no es un descubierto</span>
          </summary>
          <TablaSaldos filas={porVenir} nombreApt={nombreApt} eur={eur} onAbrir={setCuadre} />
        </details>
      )}

      {nuevoCobro && <NuevoCobro onClose={() => setNuevoCobro(false)} />}
      {cuadre && (
        <FichaCuadre
          reserva={cuadre}
          onClose={() => setCuadre(null)}
          onVerCobros={(apt, anio) => {
            // Deja la pantalla puesta en ese apartamento y ese año, con el
            // listado por reserva: la relación de cobros que pidió ver cuando
            // hay un descuadre. Es un paso nuevo: «← Volver» devuelve a como
            // estaba, con la ficha abierta (Luis, 06/11/2026).
            navigate('/cobros')
            setFilterApt(apt)
            setYear(anio)
            setFilterMes(0)
            setFilterQ(POR_RESERVA)
          }}
        />
      )}

      {aFavor.length > 0 && (
        <div className="mb-6 bg-white rounded-xl shadow-sm border border-blue-200 overflow-hidden print:hidden">
          <div className="bg-blue-50 border-b border-blue-200 px-5 py-3">
            <p className="text-sm font-semibold text-blue-900">
              Cobrado de más en {year}: {eur(totalAFavor)}
            </p>
            <p className="text-xs text-blue-800/80 mt-0.5">
              Estancias que se pagaron por encima de su importe. Están cuadradas y el sobrante se
              queda; esto es solo para saber de dónde salió.
            </p>
          </div>
          <table className="w-full text-sm" translate="no">
            <tbody className="tabular-nums">
              {aFavor.map(({ r, cobrado, falta }) => (
                <tr key={r.id} onClick={() => setCuadre(r)}
                  title="Ver el cuadre de esta estancia: de dónde sale el importe y cómo se ha cobrado"
                  className="border-b border-slate-100 last:border-0 cursor-pointer hover:bg-slate-50">
                  <td className="py-2 px-5 font-medium text-slate-700">{nombreApt(r.apartmentId)}</td>
                  <td className="py-2 px-4 text-slate-500 text-xs">
                    {formatDate(r.checkIn)} → {formatDate(r.checkOut)}
                    <span className="ml-2 text-blue-600">ver el cuadre</span>
                  </td>
                  <td className="py-2 px-4 text-right text-slate-700">{eur(r.total)}</td>
                  <td className="py-2 px-4 text-right text-slate-500">{eur(cobrado)}</td>
                  <td className="py-2 px-5 text-right font-semibold text-blue-700">+{eur(-falta)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-6" id="collections-screen">
        {porPagos && (
          <PagosPorReserva
            year={year} filterApt={filterApt} apartments={apartments}
            reservations={reservations} payments={payments} eur={eur} mesDe={mesDe}
          />
        )}

        {porReserva && (
          <CobrosPorReserva
            year={year} filterApt={filterApt} apartments={apartments}
            reservations={reservations} payments={payments}
            eur={eur} mesDe={mesDe} aptDe={aptDe} agrupaPor={agrupaPor} onCuadre={setCuadre}
          />
        )}

        {!porReserva && !porPagos && bloques.map(({ key, months, label, corto, totalLabel }) => {
          // Doce meses no caben en un portátil con el ancho de siempre: se
          // aprietan las celdas, se abrevian los meses y el apartamento pasa a
          // su número, que es como lo llama todo el mundo y como está el Excel.
          const apretada = months.length > 6
          const celda = apretada ? 'py-2 px-1 text-xs' : 'py-2.5 px-4'
          // Apretada, el € se repetiría doce veces por fila y es lo primero que
          // sobra: se queda en los totales y se avisa en la cabecera.
          // Siempre con los dos decimales: una columna con «470,5» al lado de
          // «13.406,89» no se lee, se descifra.
          const imp = (n: number) => apretada ? num(n) : `${num(n)} €`
          const sorted = sortApartments(visibleApts, months)
          const qTotal = visibleApts.reduce((s, a) => s + getQuarterTotal(a.id, months), 0)
          const qEfectivo = months.reduce((s, m) => s + getMonthEfectivo(m), 0)
          const qTransf = Math.round((qTotal - qEfectivo) * 100) / 100
          const qIGIC = calcIGIC(qTotal)
          return (
            // Al imprimir, cada trimestre en su hoja (index.css, `hoja-nueva`).
            <div key={key} data-mes-actual={bloques.length > 1 && esMesActual(year, months) ? '' : undefined}
              className={`bg-white rounded-xl shadow-sm border border-slate-200 overflow-clip w-max min-w-full ${
              key === bloques[0].key ? '' : 'hoja-nueva'}`}>
              <div className="flex items-center justify-between px-5 py-3 bg-slate-700">
                <h3 className="font-semibold text-white">{label}</h3>
                <div className="text-right">
                  <span className="text-white font-bold">{numSuelto(qTotal)} €</span>
                  <span className="text-slate-300 text-xs ml-3">IGIC: {numSuelto(qIGIC)} €</span>
                </div>
              </div>
              <div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50">
                      <th className={`text-left font-medium text-slate-600 ${celda} ${apretada ? 'w-16' : 'w-40'}`}>
                        {apretada ? 'Apto. €' : 'Apartamento'}
                      </th>
                      {months.map(m => (
                        <th key={m} className={`text-right font-medium text-slate-600 ${celda}`}>
                          {apretada ? MONTH_NAMES_ES[m - 1].slice(0, 3) : MONTH_NAMES_ES[m - 1]}
                        </th>
                      ))}
                      {/* Lo cobrado, partido en dos: banco y mano. Es lo que
                          hace falta para cuadrar la contabilidad de la casa —
                          la transferencia contra el extracto, el efectivo
                          contra el recibo que se le hizo al cliente. */}
                      <th className={`text-right font-medium text-blue-700 bg-blue-50/60 ${celda}`}>Transf.</th>
                      <th className={`text-right font-medium text-red-600 bg-red-50/60 ${celda}`}>Efectivo</th>
                      <th className={`text-right font-medium text-slate-500 ${celda}`}>IGIC</th>
                      <th className={`text-right font-semibold text-slate-700 bg-slate-100 ${celda}`}>
                        {totalLabel}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map(apt => {
                      const monthAmounts = months.map(m => getMonthAmount(apt.id, m))
                      const total = monthAmounts.reduce((s, a) => s + a, 0)
                      if (total === 0) return null
                      const igic = calcIGIC(total)
                      const { transf, efectivo } = desglose(apt.id, months)
                      return (
                        <tr key={apt.id} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className={`font-medium text-slate-700 text-xs ${celda}`} title={apt.name}>
                            {apretada ? apt.id : apt.name}
                          </td>
                          {monthAmounts.map((amount, i) => (
                            <td key={i} className={`text-right text-slate-600 whitespace-nowrap tabular-nums ${celda}`}>
                              {amount > 0 ? imp(amount) : <span className="text-slate-300">—</span>}
                            </td>
                          ))}
                          <td className={`text-right text-blue-700 bg-blue-50/60 whitespace-nowrap tabular-nums ${celda}`}>
                            {transf > 0 ? imp(transf) : <span className="text-slate-300">—</span>}
                          </td>
                          <td className={`text-right font-medium text-red-600 bg-red-50/60 whitespace-nowrap tabular-nums ${celda}`}>
                            {efectivo > 0 ? imp(efectivo) : <span className="text-slate-300">—</span>}
                          </td>
                          <td className={`text-right text-slate-500 text-xs whitespace-nowrap tabular-nums ${celda}`}>
                            {imp(igic)}
                          </td>
                          <td className={`text-right font-bold text-slate-800 bg-slate-100 whitespace-nowrap tabular-nums ${celda}`}>
                            {imp(total)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-300 bg-slate-50">
                    <tr className={apretada ? 'text-xs' : ''}>
                      <td className={`font-semibold text-slate-700 ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>TOTAL{!apretada && ` ${corto}`}</td>
                      {months.map(m => {
                        const mTotal = visibleApts.reduce((s, a) => s + getMonthAmount(a.id, m), 0)
                        return (
                          <td key={m} className={`text-right font-semibold text-slate-700 whitespace-nowrap tabular-nums ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>
                            {mTotal > 0 ? imp(mTotal) : '—'}
                          </td>
                        )
                      })}
                      <td className={`text-right font-bold text-blue-700 bg-blue-50/60 whitespace-nowrap tabular-nums ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>
                        {imp(qTransf)}
                      </td>
                      <td className={`text-right font-bold text-red-600 bg-red-50/60 whitespace-nowrap tabular-nums ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>
                        {imp(qEfectivo)}
                      </td>
                      <td className={`text-right font-semibold text-slate-600 whitespace-nowrap tabular-nums ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>
                        {imp(qIGIC)}
                      </td>
                      <td className={`text-right font-bold text-slate-900 bg-slate-100 whitespace-nowrap tabular-nums ${apretada ? 'py-2 px-1.5' : 'py-3 px-4'}`}>
                        {imp(qTotal)}
                      </td>
                    </tr>
                    {/* De lo de arriba, lo que entró en mano. Va debajo del
                        total y no en una columna aparte: el efectivo no es
                        dinero distinto, es una parte de lo ya contado. */}
                    {qEfectivo > 0 && (
                      <tr className={`text-red-600 ${apretada ? 'text-xs' : 'text-sm'}`}>
                        <td className={`font-medium ${apretada ? 'py-1.5 px-1.5' : 'py-2 px-4'}`}>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Banknote size={13} className="shrink-0" /> {apretada ? 'Efectivo' : 'En efectivo'}
                          </span>
                        </td>
                        {months.map(m => {
                          const e = getMonthEfectivo(m)
                          return (
                            <td key={m} className={`text-right whitespace-nowrap tabular-nums ${apretada ? 'py-1.5 px-1.5' : 'py-2 px-4'}`}>
                              {e > 0 ? imp(e) : <span className="text-slate-300">—</span>}
                            </td>
                          )
                        })}
                        <td />
                        <td className={`text-right font-semibold whitespace-nowrap tabular-nums bg-red-50/60 ${apretada ? 'py-1.5 px-1.5' : 'py-2 px-4'}`}>
                          {imp(qEfectivo)}
                        </td>
                        <td colSpan={2} />
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>
            </div>
          )
        })}

        {/* Annual summary by apartment */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-clip w-max min-w-full">
          <div className="px-5 py-3 bg-slate-600">
            <h3 className="font-semibold text-white">Cobros Anuales {year} — Transferencia vs Efectivo</h3>
          </div>
          <div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="text-left py-2.5 px-4 font-medium text-slate-600">Apartamento</th>
                  <th className="text-right py-2.5 px-4 font-medium text-blue-700">Transferencia</th>
                  <th className="text-right py-2.5 px-4 font-medium text-green-700">Efectivo</th>
                  <th className="text-right py-2.5 px-4 font-semibold text-slate-700">Total</th>
                  <th className="text-right py-2.5 px-4 font-medium text-slate-500">IGIC 7%</th>
                  <th className="text-right py-2.5 px-4 font-medium text-amber-700 bg-amber-50">Total con IGIC</th>
                </tr>
              </thead>
              <tbody>
                {visibleApts.map(apt => {
                  const { transferencia, efectivo, total } = getAnnualBreakdown(apt.id)
                  if (total === 0) return null
                  const igic = calcIGIC(total)
                  return (
                    <tr key={apt.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-700 text-xs">{apt.name}</td>
                      <td className="py-2.5 px-4 text-right text-blue-700 whitespace-nowrap">{transferencia > 0 ? `${numSuelto(transferencia)} €` : '—'}</td>
                      <td className="py-2.5 px-4 text-right text-green-700 whitespace-nowrap">{efectivo > 0 ? `${numSuelto(efectivo)} €` : '—'}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-slate-800 whitespace-nowrap">{numSuelto(total)} €</td>
                      <td className="py-2.5 px-4 text-right text-slate-500 text-xs whitespace-nowrap">{numSuelto(igic)} €</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-amber-700 bg-amber-50 whitespace-nowrap">{numSuelto(total + igic)} €</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-700">TOTAL ANUAL</td>
                  <td className="py-3 px-4 text-right font-bold text-blue-700 whitespace-nowrap">
                    {numSuelto(visibleApts.reduce((s, a) => s + getAnnualBreakdown(a.id).transferencia, 0))} €
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-green-700 whitespace-nowrap">
                    {numSuelto(visibleApts.reduce((s, a) => s + getAnnualBreakdown(a.id).efectivo, 0))} €
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-slate-900 whitespace-nowrap">{numSuelto(yearTotal)} €</td>
                  <td className="py-3 px-4 text-right font-semibold text-slate-600 whitespace-nowrap">{numSuelto(calcIGIC(yearTotal))} €</td>
                  <td className="py-3 px-4 text-right font-bold text-amber-700 bg-amber-50 whitespace-nowrap">{numSuelto(yearTotal + calcIGIC(yearTotal))} €</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

      </div>
    </div>
  )
}

/**
 * Alta de un cobro a mano, pensada para el dinero en efectivo.
 *
 * Lo que entra por transferencia llega solo, con su PDF o con el Excel de
 * Luis. El efectivo no deja rastro en ninguna parte, así que si no se anota
 * aquí, la caja no cuadra y nadie sabe por qué.
 *
 * El cobro se puede colgar de una estancia o quedarse suelto a nombre del
 * apartamento, igual que los del Excel: no todo lo que se cobra en mano
 * corresponde a una reserva identificable.
 */
/** La tabla de saldos: la misma para las vencidas y para las que están por venir. */
function TablaSaldos({ filas, nombreApt, eur, vencidas, onAbrir }: {
  filas: { r: Reservation; cobrado: number; falta: number }[]
  nombreApt: (id: string) => string
  eur: (n: number) => string
  vencidas?: boolean
  /** Pinchar una fila abre su ficha de cuadre (propietario, 02/11/2026). */
  onAbrir?: (r: Reservation) => void
}) {
  return (
    <table className="w-full text-sm" translate="no">
      <thead>
        <tr className="border-b border-slate-200 text-xs text-slate-500">
          <th className="text-left py-2 px-5 font-medium">Apartamento</th>
          <th className="text-left py-2 px-4 font-medium">Estancia</th>
          <th className="text-right py-2 px-4 font-medium">Total</th>
          <th className="text-right py-2 px-4 font-medium">Cobrado</th>
          <th className="text-right py-2 px-5 font-medium">Falta</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {filas.map(({ r, cobrado, falta }) => (
          <tr key={r.id} onClick={() => onAbrir?.(r)}
            title={onAbrir ? 'Ver el cuadre de esta estancia: de dónde sale el importe y cómo se ha cobrado' : undefined}
            className={`border-b border-slate-100 last:border-0 ${onAbrir ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
            <td className="py-2 px-5 font-medium text-slate-700">{nombreApt(r.apartmentId)}</td>
            <td className="py-2 px-4 text-slate-500 text-xs">
              {formatDate(r.checkIn)} → {formatDate(r.checkOut)}
              {vencidas && <span className="ml-2 text-red-600 font-semibold">ya terminó</span>}
              {onAbrir && <span className="ml-2 text-blue-600">ver el cuadre</span>}
            </td>
            <td className="py-2 px-4 text-right text-slate-700">{eur(r.total)}</td>
            <td className="py-2 px-4 text-right text-slate-500">{eur(cobrado)}</td>
            <td className={`py-2 px-5 text-right font-semibold ${vencidas ? 'text-red-600' : 'text-slate-600'}`}>
              {eur(falta)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function NuevoCobro({ onClose }: { onClose: () => void }) {
  const { apartments: todos, reservations, addPayment, anotaVolcado } = useData()
  const apartments = todos.filter(a => a.active)
  const hoy = today()

  const [apartmentId, setApartmentId] = useState(apartments[0]?.id ?? '')
  const [importe, setImporte] = useState('')
  const [fecha, setFecha] = useState(hoy)
  const [metodo, setMetodo] = useState<PaymentMethod>('efectivo')
  const [reservationId, setReservationId] = useState('')
  const [asiento, setAsiento] = useState('')
  const [mes, setMes] = useState(hoy.slice(0, 7))
  const [guardando, setGuardando] = useState(false)

  // Las estancias de ese apartamento que tocan la fecha del cobro, y las de
  // alrededor: se cobra al entrar, al salir y a veces semanas después.
  const candidatas = reservations
    .filter(r => r.apartmentId === apartmentId && r.status !== 'cancelada')
    .filter(r => r.checkOut >= fecha.slice(0, 4) + '-01-01')
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
    .slice(0, 40)

  const cantidad = Number(importe.replace(',', '.'))
  const vale = apartmentId && Number.isFinite(cantidad) && cantidad > 0 && /^\d{4}-\d{2}$/.test(mes)

  async function guardar() {
    if (!vale || guardando) return
    setGuardando(true)
    addPayment({
      reservationId, apartmentId, mes,
      amount: Math.round(cantidad * 100) / 100,
      paymentDate: fecha || undefined,
      entryNumber: asiento.trim() || undefined,
      received: true,
      paymentMethod: metodo,
    })
    const apt = apartments.find(a => a.id === apartmentId)
    anotaVolcado({
      origen: 'correcciones',
      year: Number(mes.slice(0, 4)),
      cobros: 1,
      resumen: `Cobro a mano · ${apt?.name ?? apartmentId} · `
        + `${num(cantidad, 2)} € en ${metodo}`,
    })
    onClose()
  }

  const campo = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm'

  return (
    <Modal title="Nuevo cobro" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Apartamento *</label>
            <select value={apartmentId} onChange={e => { setApartmentId(e.target.value); setReservationId('') }} className={campo}>
              {apartments.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Importe (€) *</label>
            <input value={importe} onChange={e => setImporte(e.target.value)} inputMode="decimal"
              placeholder="0,00" className={`${campo} text-right tabular-nums`} autoFocus />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Fecha del cobro</label>
            <input type="date" value={fecha}
              onChange={e => { setFecha(e.target.value); if (e.target.value) setMes(e.target.value.slice(0, 7)) }}
              className={campo} />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Forma de pago</label>
            <select value={metodo} onChange={e => setMetodo(e.target.value as PaymentMethod)} className={campo}>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="otro">Otro</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Estancia (opcional)</label>
          <select value={reservationId} onChange={e => setReservationId(e.target.value)} className={campo}>
            <option value="">Sin estancia — solo a nombre del apartamento</option>
            {candidatas.map(r => (
              <option key={r.id} value={r.id}>
                {formatDate(r.checkIn)} → {formatDate(r.checkOut)} · {eurLargo(r.total)}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-400 mt-1">
            Colgarlo de una estancia hace que cuente como cobrada. Sin estancia, el dinero
            se ve igual en esta pantalla, por apartamento y por mes.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Cuenta en el mes de</label>
            <input type="month" value={mes} onChange={e => setMes(e.target.value)} className={campo} />
            <p className="text-[11px] text-slate-400 mt-1">
              Normalmente el de la fecha. Se cambia cuando el cobro es de otro mes, como en el Excel.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Nº de asiento</label>
            <input value={asiento} onChange={e => setAsiento(e.target.value)} className={campo} placeholder="El concepto del recibo: AL106 30/11-31/12" />
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">Cancelar</button>
          <button onClick={guardar} disabled={!vale || guardando}
            className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium disabled:opacity-40">
            {guardando ? 'Guardando…' : 'Anotar el cobro'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

const eurLargo = (n: number) =>
  `${num(n, 2)} €`

/**
 * El listado del año: reservas y cobros, agrupados por mes o por apartamento.
 *
 * Es el formato que pidió el propietario y el orden en que mira las cuentas:
 * de cada reserva sus fechas, sus noches, el importe y la limpieza, y al lado
 * el cobro con el que se pagó, en la columna de banco o en la de mano.
 *
 * Una reserva aparece en TODOS los meses que ocupa, no solo en el que empieza.
 * El 106 entró el 30/11/25 y salió el 27/02/26: en enero ese piso está
 * alquilado y cobra, así que decir «sin reservas» era falso — y además mandaba
 * su cobro al cajón de los huérfanos. Las que vienen de antes se marcan con
 * «◀» para no confundirlas con una entrada de ese mes.
 *
 * Se puede agrupar por mes (y dentro, los apartamentos en el orden de la casa)
 * o por apartamento (y dentro, los meses). Es la misma tabla mirada por sus dos
 * lados: una sirve para cuadrar el mes, la otra para seguir un piso.
 */
function CobrosPorReserva({ year, filterApt, apartments, reservations, payments, eur, mesDe, aptDe, agrupaPor, onCuadre }: {
  year: number
  filterApt: string
  apartments: Apartment[]
  reservations: Reservation[]
  payments: Payment[]
  eur: (n: number) => string
  mesDe: (p: Payment) => string | undefined
  aptDe: (p: Payment) => string | undefined
  agrupaPor: 'mes' | 'apartamento'
  /** Pinchar las noches o el importe abre la ficha de cuadre de esa estancia. */
  onCuadre: (r: Reservation) => void
}) {
  // Las tarifas, para poder marcar las estancias que van a precio de oferta.
  const { prices: precios, offerPrices: ofertas, reservations: todasReservas, payments: todosCobros } = useData()
  const visibles = filterApt ? apartments.filter(a => a.id === filterApt) : apartments
  const delAnio = payments.filter(p => p.received && mesDe(p)?.startsWith(String(year))
    && (!filterApt || aptDe(p) === filterApt))

  const hoy = today()

  /** dd/mm/aa, como lo escribe el propietario en el Excel. */
  const fecha = (iso: string) => formatDate(iso).replace(/\/\d{2}(\d{2})$/, '/$1')
  const imp = (n: number) => n ? num(n, 2) : ''
  const celda = 'py-1.5 px-3 text-xs whitespace-nowrap'

  const esEfectivoDe = (p: Payment) => {
    const r = reservations.find(x => x.id === p.reservationId)
    return esEfectivo(p, r?.channel === 'directo')
  }

  /**
   * De dónde viene una reserva que ya estaba en marcha: «de 2025» si arrancó el
   * año pasado, «de noviembre» si fue un mes anterior de este año. Una flecha
   * sola no dice nada; con el mes o el año delante se entiende de un vistazo
   * que ese piso no se alquiló ese mes, que seguía alquilado.
   */
  const vieneDe = (r: Reservation, mes: number): string => {
    const mm = `${year}-${String(mes).padStart(2, '0')}`
    if (r.checkIn.startsWith(mm)) return ''
    const anio = Number(r.checkIn.slice(0, 4))
    if (anio < year) return `de ${anio}`
    return `de ${MONTH_NAMES_ES[Number(r.checkIn.slice(5, 7)) - 1].toLowerCase()}`
  }

  /**
   * «▶ sigue en abril»: la estancia continúa el mes que viene.
   *
   * Con el importe repartido por meses, una cifra pequeña en marzo ya no es un
   * error ni un cobro a medias: es que marzo solo se queda con sus noches. Esto
   * lo dice en la propia línea, para no tener que buscarlo.
   */
  const sigueEn = (r: Reservation, mes: number): string => {
    const siguiente = mesSiguiente(mm(mes))
    if (nochesEnMes(r, siguiente) === 0) return ''
    const anio = Number(siguiente.slice(0, 4))
    if (anio > year) return String(anio)
    return MONTH_NAMES_ES[Number(siguiente.slice(5, 7)) - 1].toLowerCase()
  }

  /** El reparto por meses de cada estancia, calculado una sola vez. */
  const partesDe = (() => {
    const cache = new Map<string, Map<string, number>>()
    return (r: Reservation) => {
      let p = cache.get(r.id)
      if (!p) { p = partesDeAlojamiento(r, buscaTarifa(precios, r.apartmentId, r.checkIn, r.nights, ofertas)); cache.set(r.id, p) }
      return p
    }
  })()

  const mm = (mes: number) => `${year}-${String(mes).padStart(2, '0')}`

  /**
   * Lo cobrado de una estancia hasta el final de ese mes, y en total.
   *
   * «Hasta ese mes» cuenta también los años anteriores, igual que el devengo:
   * una estancia que entró en diciembre pudo cobrarse en diciembre. El total
   * cuenta además lo que llegó después, que es lo que evita marcar como
   * descubierto algo que se cobró al mes siguiente.
   */
  const cobradoDe = (r: Reservation, hasta?: string) => {
    const suyos = payments.filter(p => p.reservationId === r.id && p.received)
    const vale = (p: Payment) => !hasta || (mesDe(p) ?? '') <= hasta
    return Math.round(suyos.filter(vale).reduce((x, p) => x + p.amount, 0) * 100) / 100
  }

  /**
   * La celda de estado de una estancia, mes a mes.
   *
   * Cada mes enseña su parte devengada (ver `lib/devengo.ts`), así que el
   * estado también es de ese mes: **lo cobrado contra lo devengado hasta ahí**,
   * acumulado. Se mira acumulado a propósito, porque los cobros mensuales del
   * propietario no son el prorrateo exacto por noches —el ático cobró 1.435 €
   * en agosto cuando le tocaban 691— y compararlos mes contra mes pintaría de
   * rojo una estancia que va al día.
   *
   * Cuatro señales, y cada una dice una cosa distinta:
   *   ✓ verde   — a esa altura está cubierto
   *   ◆ azul    — prepago: han pagado más de lo devengado hasta ese mes (el
   *                propietario lo llama así desde el 26/10/2026; antes ponía
   *                «pagado por delante», que no se entendía)
   *   — raya    — la estancia sigue en marcha (o no ha entrado): nada que reclamar
   *   cifra     — el mes cerró y, contando todo lo cobrado, sigue faltando
   *
   * Lo cobrado por encima del importe de la estancia sale en su último mes,
   * en morado y con un «+» delante, también con la estancia en curso: pasar
   * del total ya no es un adelanto. Lo que falta lleva un «−» (Luis,
   * 11/11/2026: «deberia de estar con signo menos»).
   */
  /**
   * Las diferencias ya resueltas, para decirlo debajo de su cifra (Luis,
   * 17/12/2026: «+0,14 y debajo F. cuadre»). Sin esto, un +0,14 o un −363
   * regularizado se leían igual que lo que hay que reclamar.
   *   · «F. cuadre»: la diferencia fue al fondo de cuadre (pequeña, o
   *     regularizada), según `reclamaciones()`.
   *   · «Regularizada»: se decidió no reclamarla, pero el fondo no la suma
   *     porque la estancia entró antes de 2026 (el Piso 3 de 2025-26).
   */
  const alFondoDeCuadre = useMemo(() => new Map(
    reclamaciones(todasReservas, todosCobros, precios, ofertas, hoy)
      .filter(x => x.que === 'fondo').map(x => [x.r.id, x]),
  ), [todasReservas, todosCobros, precios, ofertas, hoy])
  const resuelta = (r: Reservation): 'fondo' | 'regularizada' | null =>
    alFondoDeCuadre.has(r.id) ? 'fondo' : r.regularizada ? 'regularizada' : null
  const porQueNoSeReclama = (r: Reservation) => {
    const como = resuelta(r)
    if (!como) return ''
    const reg = r.regularizada
      ? ` · regularizada el ${formatDate(r.regularizada.fecha.slice(0, 10))}${r.regularizada.motivo ? `: ${r.regularizada.motivo}` : ''}`
      : ''
    return como === 'fondo'
      ? `. No se reclama: va al fondo de cuadre${reg || ' por ser una diferencia pequeña'}`
      : `. No se reclama${reg}`
  }
  const Resuelta = ({ r }: { r: Reservation }) => {
    const como = resuelta(r)
    if (!como) return null
    return (
      <span className="block text-[10px] text-slate-400 font-normal">
        {como === 'fondo' ? 'F. cuadre' : 'Regularizada'}
      </span>
    )
  }

  const Estado = ({ r, mes }: { r: Reservation; mes: number }) => {
    const hasta = mm(mes)
    const partes = partesDe(r)
    const devengado = devengoAcumulado(r, hasta, partes)
    const cobradoHasta = cobradoDe(r, hasta)
    const cobradoTodo = cobradoDe(r)
    const falta = Math.round((devengado - cobradoTodo) * 100) / 100
    const sobra = Math.round((cobradoTodo - r.total) * 100) / 100
    const esUltimoMes = nochesEnMes(r, hasta) > 0 && !partes.has(mesSiguiente(hasta))

    if (sobra > 0.005 && esUltimoMes) {
      return (
        <td className={`${celda} text-right font-semibold text-purple-700`}
          title={`Cobrado de más: ${imp(sobra)} € por encima de los ${imp(r.total)} € de la estancia${porQueNoSeReclama(r)}`}>
          +{imp(sobra)}
          <Resuelta r={r} />
        </td>
      )
    }
    // El último mes de la estancia dice siempre el saldo final, aunque el
    // inquilino aún no haya salido (Luis, 17/12/2026: el 402 del 17/08 al
    // 21/12 tenía su último cobro hecho y le faltaban 66,34 €, pero diciembre
    // ponía «—» hasta que saliera; el Piso 3 sí lo enseñaba, porque ya había
    // terminado). En ese mes ya no queda ningún pago por llegar: lo que falta
    // es lo que hay que reclamar a la agencia.
    if (esUltimoMes && hasta <= hoy.slice(0, 7)) {
      const saldo = Math.round((r.total - cobradoTodo) * 100) / 100
      if (saldo > 0.005) {
        return (
          <td className={`${celda} text-right font-semibold text-purple-700`}
            title={`Último mes de la estancia: de sus ${imp(r.total)} € faltan ${imp(saldo)} € por cobrar${porQueNoSeReclama(r) || (PRECIO_DE_FUERA.includes(r.apartmentId) ? '. Se reclaman a SOC' : '. Se reclaman a la agencia')}`}>
            −{imp(saldo)}
            <Resuelta r={r} />
          </td>
        )
      }
      return (
        <td className={`${celda} text-right`} title={`Último mes de la estancia: los ${imp(r.total)} € están cobrados`}>
          <Check size={15} className="inline text-green-600" strokeWidth={3} />
        </td>
      )
    }
    if (falta > 0.005) {
      if (r.checkOut >= hoy) {
        const aviso = r.checkIn > hoy
          ? `Aún no ha entrado: se devengarán ${imp(devengado)} € hasta ${MONTH_NAMES_ES[mes - 1].toLowerCase()}`
          : `Estancia en curso: de los ${imp(devengado)} € devengados hasta ${MONTH_NAMES_ES[mes - 1].toLowerCase()} faltan ${imp(falta)} €`
        return <td className={`${celda} text-right text-slate-300`} title={aviso}>—</td>
      }
      return (
        <td className={`${celda} text-right font-semibold text-purple-700`}
          title={`La estancia terminó y de lo devengado hasta ${MONTH_NAMES_ES[mes - 1].toLowerCase()} faltan ${imp(falta)} €${porQueNoSeReclama(r)}`}>
          −{imp(falta)}
          <Resuelta r={r} />
        </td>
      )
    }
    // Cobrada entera: el rombo sobra. Una estancia que se paga de una vez el
    // primer mes tenía más cobrado que devengado a fin de mes y salía ◆ todos
    // los meses, como si quedara algo por cuadrar («se han cobrado según las
    // reservas y el precio coincide, ¿por qué el rombo?», propietario,
    // 02/11/2026). El rombo es para lo que va por delante y AÚN no está
    // pagado del todo; lo pagado entero es ✓.
    const pagadaEntera = cobradoTodo + 0.005 >= r.total
    const porDelante = Math.round((cobradoHasta - devengado) * 100) / 100
    if (porDelante > 0.005 && !pagadaEntera) {
      return (
        <td className={`${celda} text-right text-sky-600 font-semibold`}
          title={`Prepago: ${imp(porDelante)} € pagados por encima de lo devengado a ${MONTH_NAMES_ES[mes - 1].toLowerCase()}`}>
          ◆
        </td>
      )
    }
    return (
      <td className={`${celda} text-right`}
        title={pagadaEntera
          ? `Cobrada entera: los ${imp(r.total)} € de la estancia están cobrados`
          : cobradoHasta + 0.005 < devengado
            ? `Cubierto: lo devengado hasta ${MONTH_NAMES_ES[mes - 1].toLowerCase()} se cobró después`
            : 'Cubierto: lo devengado hasta este mes está cobrado'}>
        <Check size={15} className="inline text-green-600" strokeWidth={3} />
      </td>
    )
  }

  /**
   * Qué poner cuando una reserva no tiene cobros en ese mes.
   *
   * «Sin cobro este mes» mezclaba dos cosas que no se parecen en nada: una
   * estancia que se paga de una vez y por eso los demás meses están vacíos —lo
   * normal, y no hay nada que mirar— y una estancia que no se ha cobrado en
   * todo el año, que sí es un aviso. Ahora la primera dice dónde se cobró y la
   * segunda avisa de verdad.
   */
  const dondeSeCobro = (r: Reservation): { texto: string; aviso: boolean } => {
    const suyos = delAnio.filter(p => p.reservationId === r.id)
    if (suyos.length === 0) {
      // Una estancia que todavía no ha terminado no es un descuido: lo normal
      // es que se cobre durante la estancia o al salir. Se dice en qué punto
      // está, en gris, y el aviso rojo se guarda para las que ya terminaron.
      const hoy = today()
      if (r.checkIn > hoy) return { texto: 'aún no ha entrado', aviso: false }
      if (r.checkOut > hoy) return { texto: 'estancia en curso', aviso: false }
      return { texto: 'sin cobrar en todo el año', aviso: true }
    }
    const meses = [...new Set(suyos.map(p => mesDe(p)).filter(Boolean))]
      .sort()
      .map(m => MONTH_NAMES_ES[Number(m!.slice(5, 7)) - 1].toLowerCase())
    return { texto: `se cobró en ${meses.join(' y ')}`, aviso: false }
  }

  /** Una línea del listado: una reserva con sus cobros de ese mes, o un hueco. */
  type Linea = { mes: number; apt: string; r?: Reservation; vieneDeAntes: boolean; cobros: Payment[] }

  const lineas: Linea[] = []
  for (let mes = 1; mes <= 12; mes++) {
    const mm = `${year}-${String(mes).padStart(2, '0')}`
    for (const apt of visibles) {
      // Las que ocupan el mes, empiecen cuando empiecen.
      const ocupan = reservations
        .filter(r => r.apartmentId === apt.id && r.status !== 'cancelada'
          && r.checkIn <= `${mm}-31` && r.checkOut > `${mm}-01`)
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
      const cobrosMes = delAnio.filter(p => mesDe(p) === mm && aptDe(p) === apt.id)
      const colocados = new Set<string>()

      for (const r of ocupan) {
        const suyos = cobrosMes.filter(p => p.reservationId === r.id)
        suyos.forEach(p => colocados.add(p.id))
        lineas.push({ mes, apt: apt.id, r, cobros: suyos, vieneDeAntes: !r.checkIn.startsWith(mm) })
      }
      // Lo cobrado ese mes que no cuelga de ninguna de ellas.
      const sueltos = cobrosMes.filter(p => !colocados.has(p.id))
      if (sueltos.length > 0) lineas.push({ mes, apt: apt.id, cobros: sueltos, vieneDeAntes: false })
      if (ocupan.length === 0 && sueltos.length === 0) {
        lineas.push({ mes, apt: apt.id, cobros: [], vieneDeAntes: false })
      }
    }
  }

  const porMes = agrupaPor === 'mes'
  const grupos = porMes
    ? MONTH_NAMES_ES.map((n, i) => ({ clave: `m${i + 1}`, titulo: n, lineas: lineas.filter(l => l.mes === i + 1) }))
    : visibles.map(a => ({ clave: a.id, titulo: a.name, lineas: lineas.filter(l => l.apt === a.id) }))

  const suma = (ls: Linea[], filtro?: (p: Payment) => boolean) =>
    ls.reduce((s, l) => s + l.cobros.filter(p => !filtro || filtro(p)).reduce((x, p) => x + p.amount, 0), 0)

  /** Un cobro: su importe en la columna que toca, el resto, su fecha y su asiento. */
  const Movimiento = ({ p, resto }: { p: Payment; resto: ReactNode }) => {
    const enMano = esEfectivoDe(p)
    return (
      <>
        <td className={`${celda} text-right text-blue-700`}>{enMano ? '' : imp(p.amount)}</td>
        <td className={`${celda} text-right font-medium text-red-600`}>{enMano ? imp(p.amount) : ''}</td>
        {resto}
        <td className={`${celda} text-slate-600`}>
          {p.paymentDate ? fecha(p.paymentDate) : <span className="text-slate-400">sin fecha</span>}
        </td>
        <td className={`${celda} text-slate-500`}>{p.entryNumber || (enMano ? 'efectivo' : '')}</td>
      </>
    )
  }

  /** La primera columna: el apartamento si se agrupa por mes, y al revés. */
  const Cruce = ({ l }: { l: Linea }) => (
    <td className={`${celda} ${porMes ? 'font-medium text-slate-700 pl-6' : 'text-slate-500 pl-6 capitalize'}`}>
      {porMes ? l.apt : MONTH_NAMES_ES[l.mes - 1]}
    </td>
  )

  return (
    // `overflow-clip` y no `overflow-hidden`: recorta igual las esquinas, pero no
    // hace de caja con desplazamiento propio, así que la cabecera se pega a la
    // pantalla. La caja crece a lo ancho de la tabla (`w-max`) y lo que no cabe
    // se ve con la barra horizontal de la pantalla, siempre abajo a la vista.
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-clip w-max min-w-full">
      <div className="flex items-center justify-between px-5 py-3 bg-slate-700">
        <h3 className="font-semibold text-white">Reservas y cobros · {year}</h3>
        <span className="text-white font-bold">{eur(suma(lineas))}</span>
      </div>
      {/* Las señales de la última columna, dichas una vez. Son cuatro y no se
          adivinan: el jefe mira este listado para cuadrar el mes, no para
          aprenderse una leyenda de memoria. */}
      <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
        <span>Cada mes lleva <b className="text-slate-700">su parte</b> de la estancia: las noches que duerme en él.</span>
        <span><Check size={13} className="inline text-green-600" strokeWidth={3} /> cubierto</span>
        <span><b className="text-sky-600">◆</b> prepago (han pagado por delante)</span>
        <span><b className="text-slate-300">—</b> en curso o sin entrar</span>
        <span><b className="text-purple-700">cifra</b> lo que falta</span>
      </div>
      {/* El listado es largo —doce meses por ocho inmuebles— y sin la cabecera
          a la vista no hay quien sepa qué columna está mirando a mitad de
          agosto. Antes la caja desplazaba por dentro para que la cabecera se
          pegara, y eso daba dos barras verticales y la horizontal escondida al
          pie de la caja (Luis, 08/11/2026). Ahora desplaza solo la pantalla y
          la cabecera se pega a ella: ninguna caja de por medio con `overflow`. */}
      <div>
        <table className="w-full text-sm" translate="no">
          <thead className="sticky top-0 z-20 shadow-sm">
            <tr className="border-b border-slate-200 bg-slate-100 text-xs text-slate-600">
              <th className="text-left py-2 px-3 font-medium">{porMes ? 'Apto.' : 'Mes'}</th>
              <th className="text-left py-2 px-3 font-medium">Fecha reserva</th>
              <th className="text-left py-2 px-3 font-medium" title="Si la estancia viene del mes anterior o sigue en el siguiente">
                Viene o sigue
              </th>
              <th className="text-right py-2 px-3 font-medium"
                title="Arriba, las noches de toda la estancia; debajo, las que caen en este mes. Para el desglose completo, para el ratón encima de una fila">
                Noches
              </th>
              <th className="text-right py-2 px-3 font-medium"
                title="Arriba, el importe de toda la reserva con su limpieza; debajo, lo que le toca a este mes (por noches, y la limpieza en el mes de entrada)">
                Importe reserva
              </th>
              <th className="text-right py-2 px-3 font-medium text-blue-700">Transferencia</th>
              <th className="text-right py-2 px-3 font-medium text-red-600">Efectivo</th>
              <th className="text-right py-2 px-3 font-medium text-purple-700"
                title="Lo que quedaba por cobrar de la reserva a final de este mes: el importe menos lo cobrado hasta aquí">
                Resto pdte.
              </th>
              <th className="text-left py-2 px-3 font-medium">Fecha cobro</th>
              <th className="text-left py-2 px-3 font-medium">Nº asiento</th>
              <th className="text-right py-2 px-3 font-medium" title="Lo cobrado en este mes de esta reserva">Cobrado mes</th>
              <th className="text-right py-2 px-3 font-medium text-purple-700"
                title="✓ cubierto · ◆ prepago · — en curso · cifra: lo que falta">
                Estado
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {grupos.map(g => {
              const efec = suma(g.lineas, esEfectivoDe)
              const todo = suma(g.lineas)
              // Lo devengado: la suma de las partes de ese mes, con la limpieza
              // de las que entran. Es la cifra que tiene que cuadrar con lo
              // declarado, y ahora sale debajo de su propia columna.
              const devengado = g.lineas.reduce((x, l) =>
                l.r ? x + devengoDelMes(l.r, mm(l.mes), partesDe(l.r)) : x, 0)
              return (
                <Fragment key={g.clave}>
                  {/* Arriba, solo el nombre: las cifras del mes son un
                      sumatorio y van debajo de lo que suman, como en cualquier
                      listado de cuentas. */}
                  <tr className="bg-slate-100 border-y border-slate-200"
                    data-mes-actual={porMes && esMesActual(year, [Number(g.clave.slice(1))]) ? '' : undefined}>
                    <td className="py-2 px-3 font-bold text-slate-800 capitalize" colSpan={12}>{g.titulo}</td>
                  </tr>

                  {g.lineas.map((l, i) => {
                    const { r, cobros } = l
                    const clave = `${g.clave}-${i}`
                    if (!r && cobros.length === 0) return (
                      <tr key={clave} className="border-b border-slate-50">
                        <Cruce l={l} />
                        <td className={`${celda} text-slate-400 italic`} colSpan={11}>sin reservas</td>
                      </tr>
                    )
                    if (!r) return cobros.map((p, k) => (
                      <tr key={`${clave}-${p.id}`} className="border-b border-slate-50 bg-amber-50/40">
                        {k === 0 ? <Cruce l={l} /> : <td className={celda} />}
                        <td className={`${celda} text-amber-800 italic`} colSpan={4}>cobro sin reserva asociada</td>
                        <Movimiento p={p} resto={<td className={celda} />} />
                        <td className={celda} />
                        <td className={celda} />
                      </tr>
                    ))

                    const cobrado = cobros.reduce((x, p) => x + p.amount, 0)
                    // Lo que quedaba a final de ESTE mes, no lo que queda hoy: en
                    // una estancia que se paga por meses, restar también los
                    // cobros de después dejaba la columna vacía desde el primer
                    // mes (propietario, 04/11/2026: 3.291 − 1.240 son 2.051).
                    const resto = Math.round((r.total - cobradoDe(r, mm(l.mes))) * 100) / 100
                    const celdaResto = (
                      <td className={`${celda} text-right ${resto > 0.005 ? 'text-purple-700 font-semibold' : 'text-slate-300'}`}
                        title={resto > 0.005
                          ? `De los ${imp(r.total)} € de la estancia faltaban por cobrar ${imp(resto)} € a final de ${MONTH_NAMES_ES[l.mes - 1].toLowerCase()}`
                          : `A final de ${MONTH_NAMES_ES[l.mes - 1].toLowerCase()} no quedaba nada por cobrar de esta estancia`}>
                        {resto > 0.005 ? imp(resto) : '—'}
                      </td>
                    )
                    const datos = (
                      <>
                        <td className={`${celda} ${l.vieneDeAntes ? 'text-slate-400' : 'text-slate-600'}`}>
                          {fecha(r.checkIn)} al {fecha(r.checkOut)}
                        </td>
                        {/* «Viene o Sigue», en su propia columna (lo pidió el
                            propietario el 23/10/2026): pegadas a las fechas se
                            leían de corrido, «◀ de septiembre19/09/26 al
                            28/11/26▶ sigue en noviembre». */}
                        <td className={`${celda} text-slate-500`}>
                          {l.vieneDeAntes && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-medium"
                              title="La reserva no empieza en este mes: ya estaba en marcha">
                              ◀ {vieneDe(r, l.mes)}
                            </span>
                          )}
                          {sigueEn(r, l.mes) && (
                            <span className={`${l.vieneDeAntes ? 'ml-1 ' : ''}px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-medium`}
                              title="La estancia no termina en este mes: el resto está en el siguiente">
                              ▶ sigue en {sigueEn(r, l.mes)}
                            </span>
                          )}
                        </td>
                        {/* Las noches de TODA la estancia, no las del mes: son
                            las noches reservadas, las que tienen que cuadrar
                            con el importe de la reserva (lo pidió el
                            propietario el 26/10/2026 — una reserva del 23/10
                            al 03/11 son 11 noches, no las 9 de octubre). Lo
                            que cae en este mes va debajo, en pequeño, igual
                            que el importe. */}
                        <CeldaDesglose reserva={r} onClick={() => onCuadre(r)} desglose={false}
                          className={`${celda} text-right cursor-pointer hover:bg-blue-50 ${l.vieneDeAntes ? 'text-slate-400' : 'text-slate-600'}`}>
                          {r.nights}-N
                          <span className="block text-[10px] text-slate-400 font-normal">
                            mes {nochesEnMes(r, mm(l.mes))}-N
                          </span>
                        </CeldaDesglose>
                        {/* El importe de toda la reserva —limpieza incluida,
                            que es lo que hay que cobrar y contra lo que se
                            mide el resto pendiente— y, debajo, lo que le toca
                            a este mes por sus noches, que es lo que tiene que
                            cuadrar con lo declarado. La limpieza no se parte:
                            se cobra una vez y va en el mes de entrada. No tiene
                            columna propia porque ya está en el importe. */}
                        <CeldaDesglose reserva={r} onClick={() => onCuadre(r)}
                          className={`${celda} text-right cursor-pointer hover:bg-blue-50 ${l.vieneDeAntes ? 'text-slate-400' : 'text-slate-600'}`}>
                          {/* Ancho fijo, el de un importe de cinco cifras, para que los
                              «+» queden en columna; la etiqueta de oferta va en el
                              margen, sin empujar la cifra (Luis, 02/12/2026). */}
                          <span className="relative inline-block min-w-[8.2ch]">
                            {imp(r.total)}
                            {ofertaDeReserva(r, precios, ofertas) && (
                              <span className="absolute left-full top-0 text-[10px] text-violet-700" title="Precio de una tarifa de oferta">🏷️</span>
                            )}
                          </span>
                          {/* Lo que le toca a este mes, con la limpieza si es el
                              de entrada: es la cifra que suma el «Total» de abajo. */}
                          <span className="block text-[10px] text-slate-400 font-normal">
                            mes {imp(devengoDelMes(r, mm(l.mes), partesDe(r)))}
                          </span>
                        </CeldaDesglose>
                      </>
                    )
                    if (cobros.length === 0) {
                      const { texto, aviso } = dondeSeCobro(r)
                      return (
                        <tr key={clave} className="border-b border-slate-50">
                          <Cruce l={l} />
                          {datos}
                          <td className={`${celda} ${aviso ? 'text-amber-700 font-medium' : 'text-slate-400 italic'}`} colSpan={2}>
                            {texto}
                          </td>
                          {celdaResto}
                          <td className={celda} colSpan={3} />
                          <Estado r={r} mes={l.mes} />
                        </tr>
                      )
                    }
                    return cobros.map((p, k) => (
                      <tr key={`${clave}-${p.id}`} className="border-b border-slate-50">
                        {k === 0 ? <Cruce l={l} /> : <td className={celda} />}
                        {k === 0 ? datos : <td className={celda} colSpan={4} />}
                        <Movimiento p={p} resto={k === 0 ? celdaResto : <td className={celda} />} />
                        <td className={`${celda} text-right font-semibold text-slate-800`}>
                          {k === 0 ? imp(cobrado) : ''}
                        </td>
                        {/* En la primera línea, con el «Cobrado» del mes y los
                            datos de la reserva. Cuando una estancia tiene dos
                            cobros en el mismo mes, antes iba en la última y
                            quedaba un renglón por debajo de su propia cifra,
                            como si fuera de otra cosa. */}
                        {k === 0 ? <Estado r={r} mes={l.mes} /> : <td className={celda} />}
                      </tr>
                    ))
                  })}

                  <tr className="bg-slate-50 border-y-2 border-slate-300 text-sm">
                    <td className="py-2 px-3 font-semibold text-slate-600 capitalize" colSpan={4}>
                      Total {g.titulo.toLowerCase()}
                    </td>
                    {/* De la columna del importe se suma lo devengado, no el
                        importe de cada reserva: ese se repite en todos los
                        meses que ocupa y sumarlo no significaría nada. */}
                    <td className="py-2 px-3 text-right font-bold text-slate-600"
                      title="Lo devengado: lo que le toca a este periodo, con la limpieza de las estancias que entran en él">
                      {imp(Math.round(devengado * 100) / 100)}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-blue-700">{imp(todo - efec)}</td>
                    <td className="py-2 px-3 text-right font-bold text-red-600">{imp(efec)}</td>
                    <td colSpan={3} />
                    <td className="py-2 px-3 text-right font-bold text-slate-800">{imp(todo)}</td>
                    <td />
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/**
 * El reporte de pagos: cada reserva con TODOS sus cobros, uno debajo de otro.
 *
 * Lo pidió el propietario el 23/10/2026, y con estas palabras: «reportes de
 * pagos, sobre todo para los pagos de reservas que se componen de varios pagos
 * y de más de un mes: fechas, importes, nº asiento». Ese caso —una estancia
 * larga que se va pagando por meses— es el que no se ve en ninguna otra
 * pantalla: en el listado por meses sus cobros salen repartidos por el año, uno
 * en cada mes, y hay que ir juntándolos a mano.
 *
 * Aquí cada estancia es un bloque: sus datos arriba y debajo sus cobros en
 * orden, con el mes contable al lado de la fecha real —que no siempre es el
 * mismo— y el nº de asiento, que es con lo que se cuadra contra Gestión. Las
 * que llevan más de un pago salen marcadas, porque son las que hay que mirar.
 *
 * Entran las reservas con algún cobro del año y las que tocan el año y aún no
 * han cobrado nada: lo que falta por cobrar también es un reporte de pagos.
 */
function PagosPorReserva({ year, filterApt, apartments, reservations, payments, eur, mesDe }: {
  year: number
  filterApt: string
  apartments: Apartment[]
  reservations: Reservation[]
  payments: Payment[]
  eur: (n: number) => string
  mesDe: (p: Payment) => string | undefined
}) {
  const nombreApt = (id: string) => apartments.find(a => a.id === id)?.name ?? id
  const fecha = (iso?: string) => iso ? formatDate(iso).replace(/\/\d{2}(\d{2})$/, '/$1') : '—'
  const mesCorto = (p: Payment) => {
    const m = mesDe(p)
    return m ? `${MONTH_NAMES_ES[Number(m.slice(5, 7)) - 1].slice(0, 3).toLowerCase()} ${m.slice(2, 4)}` : '—'
  }

  const delAnio = `${year}`
  const fichas = reservations
    .filter(r => r.status !== 'cancelada' && (!filterApt || r.apartmentId === filterApt))
    .map(r => {
      const suyos = payments
        .filter(p => p.reservationId === r.id && p.received)
        .sort((a, b) => (mesDe(a) ?? '').localeCompare(mesDe(b) ?? '')
          || (a.paymentDate ?? '').localeCompare(b.paymentDate ?? ''))
      const cobrado = Math.round(suyos.reduce((x, p) => x + p.amount, 0) * 100) / 100
      const meses = new Set(suyos.map(p => mesDe(p)).filter(Boolean))
      return { r, suyos, cobrado, meses: meses.size, resto: Math.round((r.total - cobrado) * 100) / 100 }
    })
    // Del año: la que cobra en él o la que lo ocupa.
    .filter(f => f.suyos.some(p => (mesDe(p) ?? '').startsWith(delAnio))
      || (f.r.checkIn <= `${year}-12-31` && f.r.checkOut > `${year}-01-01`))
    .sort((a, b) => a.r.checkIn.localeCompare(b.r.checkIn)
      || a.r.apartmentId.localeCompare(b.r.apartmentId))

  const varios = fichas.filter(f => f.suyos.length > 1).length
  const aPlazos = fichas.filter(f => f.meses > 1).length
  const totalCobrado = Math.round(fichas.reduce((x, f) => x + f.cobrado, 0) * 100) / 100

  const celda = 'py-1.5 px-3 text-xs whitespace-nowrap'

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-clip w-max min-w-full">
      <div className="flex items-center justify-between px-5 py-3 bg-slate-700">
        <h3 className="font-semibold text-white">Pagos por reserva · {year}</h3>
        <span className="text-white font-bold">{eur(totalCobrado)}</span>
      </div>
      <div className="px-5 py-2 bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
        {fichas.length} reservas · <b className="text-slate-700">{varios}</b> con más de un pago ·{' '}
        <b className="text-slate-700">{aPlazos}</b> repartidas en varios meses
      </div>
      <div>
        <table className="w-full text-sm" translate="no">
          <thead className="sticky top-0 z-20 shadow-sm">
            <tr className="border-b border-slate-200 bg-slate-100 text-xs text-slate-600">
              <th className="text-left py-2 px-3 font-medium">Apto.</th>
              <th className="text-left py-2 px-3 font-medium">Estancia</th>
              <th className="text-right py-2 px-3 font-medium">Importe</th>
              <th className="text-right py-2 px-3 font-medium">Pagos</th>
              <th className="text-left py-2 px-3 font-medium">Fecha</th>
              <th className="text-left py-2 px-3 font-medium" title="El mes en el que cuenta el cobro, que no siempre es el de su fecha">Mes contable</th>
              <th className="text-right py-2 px-3 font-medium text-blue-700">Transferencia</th>
              <th className="text-right py-2 px-3 font-medium text-red-600">Efectivo</th>
              <th className="text-left py-2 px-3 font-medium">Nº asiento</th>
              <th className="text-right py-2 px-3 font-medium">Cobrado</th>
              <th className="text-right py-2 px-3 font-medium text-purple-700">Resto pdte.</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {fichas.map(({ r, suyos, cobrado, meses, resto }) => (
              <Fragment key={r.id}>
                <tr className="border-t-2 border-slate-200 bg-slate-50/60">
                  <td className={`${celda} font-medium text-slate-700`}>{nombreApt(r.apartmentId)}</td>
                  <td className={`${celda} text-slate-600`}>
                    {fecha(r.checkIn)} al {fecha(r.checkOut)} · {r.nights}-N
                    {meses > 1 && (
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-medium"
                        title="Se ha ido pagando a lo largo de varios meses">
                        a plazos · {meses} meses
                      </span>
                    )}
                  </td>
                  <td className={`${celda} text-right text-slate-700 font-semibold`}>{eur(r.total)}</td>
                  <td className={`${celda} text-right ${suyos.length > 1 ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                    {suyos.length}
                  </td>
                  <td className={celda} colSpan={5} />
                  <td className={`${celda} text-right font-semibold text-slate-800`}>{eur(cobrado)}</td>
                  <td className={`${celda} text-right font-semibold ${resto > 0.005 ? 'text-purple-700' : resto < -0.005 ? 'text-blue-700' : 'text-slate-300'}`}>
                    {resto > 0.005 ? eur(resto) : resto < -0.005 ? `+${eur(-resto)}` : '—'}
                  </td>
                </tr>
                {suyos.length === 0 && (
                  <tr className="border-b border-slate-50">
                    <td className={celda} colSpan={4} />
                    <td className={`${celda} text-slate-400 italic`} colSpan={7}>sin ningún cobro todavía</td>
                  </tr>
                )}
                {suyos.map(p => (
                  <tr key={p.id} className="border-b border-slate-50">
                    <td className={celda} colSpan={4} />
                    <td className={`${celda} text-slate-600`}>{fecha(p.paymentDate)}</td>
                    <td className={`${celda} text-slate-500`}>{mesCorto(p)}</td>
                    <td className={`${celda} text-right text-blue-700`}>
                      {p.paymentMethod !== 'efectivo' ? eur(p.amount) : ''}
                    </td>
                    <td className={`${celda} text-right text-red-600`}>
                      {p.paymentMethod === 'efectivo' ? eur(p.amount) : ''}
                    </td>
                    <td className={`${celda} text-slate-500`}>{p.entryNumber ?? ''}</td>
                    <td className={celda} colSpan={2} />
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
