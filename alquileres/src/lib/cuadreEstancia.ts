import { useMemo } from 'react'
import { mesContable } from './mesContable'
import { useData } from '../contexts/DataContext'
import { buscaTarifa, type TarifaEstancia } from './priceCalc'
import { partesDeAlojamiento, nochesEnMes } from './devengo'
import { MONTH_NAMES_ES } from './dateUtils'
import { estadoPrecio } from './precioReserva'
import { limpiezaDe } from './limpieza'
import type { Payment, PriceEntry, Reservation } from '../types'

/**
 * Las cuentas del cuadre de una estancia: de dónde sale su importe y cómo se ha
 * ido cobrando, mes a mes. Las usan la ficha que se abre al pinchar y el recuadro
 * que sale al pasar el ratón, para que las dos digan siempre lo mismo.
 *
 * No calcula nada nuevo: la tarifa sale de `buscaTarifa()` y el reparto por
 * meses de `lib/devengo.ts`, los mismos que usan Cobros y Reservas. Si una
 * cifra de aquí no cuadra con la tabla, es que no cuadra en la aplicación.
 */

/** Un cobro en efectivo: lo que diga su forma de pago; los viejos, por canal. */
const esEfectivo = (p: Payment, canalDirecto: boolean) =>
  p.paymentMethod ? p.paymentMethod === 'efectivo' : canalDirecto

/** Un ingreso del mes, con su fecha: con ella la agencia lo encuentra en su banco. */
export interface IngresoMes {
  id: string
  fecha: string
  importe: number
  efectivo: boolean
  /** Descontado por la agencia para pagar un gasto: el motivo. */
  descuento?: string
}

export interface LineaMes {
  mes: string
  noches: number
  alojamiento: number
  limpieza: number
  transferencia: number
  efectivo: number
  ingresos: IngresoMes[]
  /** Lo que queda por cobrar de la estancia después de este mes. */
  resto: number
}

export function useCuadreEstancia(guardada: Reservation) {
  const { apartments, payments, prices, offerPrices } = useData()
  const nombre = apartments.find(a => a.id === guardada.apartmentId)?.name ?? guardada.apartmentId

  const tarifa = useMemo(
    () => buscaTarifa(prices, guardada.apartmentId, guardada.checkIn, guardada.nights, offerPrices),
    [prices, offerPrices, guardada.apartmentId, guardada.checkIn, guardada.nights],
  )

  /** Si el importe sale de la tarifa, es un precio pactado o no cuadra. */
  const precio = useMemo(() => estadoPrecio(guardada, prices, offerPrices), [guardada, prices, offerPrices])

  /**
   * La reserva con la que se hace el cuadre. Si su importe no sale de la tarifa
   * ni consta como pactado, se cuadra contra la tarifa: con el guardado, el 105
   * del 03/01/2026 decía 3.555 + 40 = 3.291 y «diferencia 0» (Luis, 02/12/2026).
   * No cambia nada en la base.
   */
  const r = useMemo((): Reservation => {
    if (precio.tipo !== 'descuadre' || !tarifa) return guardada
    const deLaTarifa = Number(tarifa.entry.cleaningFee)
    return {
      ...guardada, total: precio.esperado, basePrice: tarifa.base,
      cleaningFee: limpiezaDe(guardada.apartmentId, Number.isFinite(deLaTarifa) ? deLaTarifa : 40),
    }
  }, [guardada, precio, tarifa])

  const cobros = useMemo(
    () => payments.filter(p => p.reservationId === r.id && p.received),
    [payments, r.id],
  )

  /**
   * El cuadro mes a mes: las noches y el alojamiento que devenga cada mes, y
   * lo cobrado en él por su mes contable.
   *
   * Los meses son los de la estancia y además cualquiera en el que caiga un
   * cobro (solo pasa con el mes contable de un cobro del Excel): un cobro
   * pagado después de la salida cuenta en el último mes de la estancia
   * (lib/mesContable.ts).
   */
  /**
   * Lo que la agencia descontó del pago para un gasto nuestro (Luis, 03/12/2026)
   * no es dinero que entró: no va en Transferencia ni en Cobrado, la diferencia
   * sigue a la vista y debajo se dice que eso no se reclama.
   */
  const dinero = useMemo(() => cobros.filter(p => !p.descuento), [cobros])
  const descontados = useMemo(() => cobros.filter(p => p.descuento), [cobros])
  const descontado = Math.round(descontados.reduce((s, p) => s + p.amount, 0) * 100) / 100

  const lineas = useMemo((): LineaMes[] => {
    const partes = partesDeAlojamiento(r, tarifa)
    const meses = new Set<string>([...partes.keys()])
    for (const p of cobros) {
      const mes = mesContable(p, r)
      if (mes) meses.add(mes)
    }
    const directo = r.channel === 'directo'
    const mesEntrada = r.checkIn.slice(0, 7)
    const salida: LineaMes[] = []
    let cobradoAcum = 0
    for (const mes of [...meses].sort()) {
      const delMes = dinero.filter(p => mesContable(p, r) === mes)
      const transferencia = delMes.filter(p => !esEfectivo(p, directo)).reduce((s, p) => s + p.amount, 0)
      const efectivo = delMes.filter(p => esEfectivo(p, directo)).reduce((s, p) => s + p.amount, 0)
      // El recibo descontado también rebaja lo que queda pendiente.
      const recibos = descontados.filter(p => mesContable(p, r) === mes).reduce((s, p) => s + p.amount, 0)
      cobradoAcum = Math.round((cobradoAcum + transferencia + efectivo + recibos) * 100) / 100
      salida.push({
        mes,
        noches: nochesEnMes(r, mes),
        alojamiento: partes.get(mes) ?? 0,
        // La limpieza no se parte: se cobra una vez, en el mes de entrada.
        limpieza: mes === mesEntrada ? (Number(r.cleaningFee) || 0) : 0,
        transferencia,
        efectivo,
        ingresos: delMes
          .map(p => ({ id: p.id, fecha: p.paymentDate ?? '', importe: p.amount, efectivo: esEfectivo(p, directo), descuento: p.descuento?.motivo }))
          .sort((a, b) => a.fecha.localeCompare(b.fecha)),
        resto: Math.round((r.total - cobradoAcum) * 100) / 100,
      })
    }
    return salida
  }, [r, cobros, dinero, descontados, tarifa])

  /** Sin cobros repartidos: se quitan las líneas que no traen ningún importe. */
  const visibles = lineas.filter(l => l.alojamiento || l.limpieza || l.transferencia || l.efectivo)

  const suma = visibles.reduce((a, l) => ({
    noches: a.noches + l.noches,
    alojamiento: Math.round((a.alojamiento + l.alojamiento) * 100) / 100,
    limpieza: Math.round((a.limpieza + l.limpieza) * 100) / 100,
    transferencia: Math.round((a.transferencia + l.transferencia) * 100) / 100,
    efectivo: Math.round((a.efectivo + l.efectivo) * 100) / 100,
  }), { noches: 0, alojamiento: 0, limpieza: 0, transferencia: 0, efectivo: 0 })

  const cobrado = Math.round((suma.transferencia + suma.efectivo) * 100) / 100
  /** La diferencia: en negativo lo que falta por cobrar, en positivo lo cobrado de más. */
  // Lo descontado por la agencia para un gasto (un recibo de reparación) salda la
  // estancia igual que un cobro: va encima de la diferencia (Luis, 03/12/2026).
  const diferencia = Math.round((cobrado + descontado - r.total) * 100) / 100

  const mesCorto = (mm: string) => {
    const m = MONTH_NAMES_ES[Number(mm.slice(5, 7)) - 1]
    return `${m}${mm.slice(0, 4) !== r.checkIn.slice(0, 4) ? ` ${mm.slice(2, 4)}` : ''}`
  }

  return { reserva: r, guardado: guardada.total, nombre, tarifa, cobros, visibles, suma, cobrado, diferencia, descontados, descontado, mesCorto, precio }
}

export type CuadreEstancia = ReturnType<typeof useCuadreEstancia>

/**
 * Dónde se ve en Precios la tarifa que se aplicó: el año de esa tarifa con su
 * fila y su tramo marcados, o la oferta si fue una oferta (Luis, 06/11/2026).
 * Con dos temporadas, `entry` dice la de cuál de las dos.
 */
export function rutaDeTarifa(tarifa: TarifaEstancia, entry: PriceEntry = tarifa.entry): string {
  return tarifa.oferta
    // Con el tipo y el tramo: una oferta lleva ya todos los tipos en una sola
    // ficha, y sin ellos se quedaba a media altura (Luis, 02/12/2026).
    ? `/precios?oferta=${encodeURIComponent(tarifa.oferta.id)}&tipo=${tarifa.entry.apartmentType}&tramo=${tarifa.tramo}`
    : `/precios?anio=${entry.year}&tarifa=${encodeURIComponent(entry.id)}&tramo=${tarifa.tramo}`
}
