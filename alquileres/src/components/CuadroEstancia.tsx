import { PRECIO_DE_FUERA, TRAMO_LABEL, calcPrices, cuentaPorPartes } from '../lib/priceCalc'
import { hayPacto } from '../lib/limpieza'
import { getSeason, formatDate, formatDateMes, addDays, today } from '../lib/dateUtils'
import { num } from '../lib/formato'
import type { CuadreEstancia, IngresoMes } from '../lib/cuadreEstancia'
import type { Season } from '../types'
import { textoDiferencia } from '../lib/precioReserva'
import { LIMITE_FONDO } from '../lib/reclamaciones'
import { estanciaInicial, nochesDe } from '../lib/prolongacion'

const eur = (n: number) => `${num(n, 2)} €`
const dec = (n: number) => num(n, 2)
/** Días desde la entrada en los que la agencia suele mandar el cobro. */
const DIAS_PAGO_AGENCIA = 5

/**
 * La línea que dice de dónde sale el importe: de la tarifa, de un precio
 * pactado (con su motivo) o de ninguno de los dos (Luis, 06/11/2026: «yo sé lo
 * que hay, tiene que decírmelo la aplicación»). Ver `lib/precioReserva.ts`.
 */
function EstadoDelPrecio({ cuadre, compacto }: { cuadre: CuadreEstancia; compacto: boolean }) {
  const p = cuadre.precio
  const r = cuadre.reserva
  // Las mismas condiciones que en lib/reclamaciones.ts, que es quien decide.
  const alFondo = p.tipo === 'descuadre' && Math.abs(cuadre.diferencia) <= LIMITE_FONDO
    && Math.abs(cuadre.cobrado - cuadre.guardado) <= LIMITE_FONDO && r.checkOut.slice(0, 10) <= today() && !r.notaCuadre?.trim()
  // Es para nosotros, no para la agencia: no sale al imprimir ni al copiar el
  // cuadro para el correo (ni el aviso de tarifa ni el motivo de un pactado).
  const caja = `rounded border px-2 print:hidden ${compacto ? 'py-0.5 mt-1' : 'py-1.5 mt-2'}`
  if (p.tipo === 'tarifa') {
    return <p className={`${caja} border-green-300 bg-green-50 text-green-800`}>✅ El importe sale de la tarifa.</p>
  }
  if (p.tipo === 'pactado') {
    const quien = [p.pactado.por, p.pactado.con ? `con ${p.pactado.con}` : '', p.pactado.fecha ? formatDate(p.pactado.fecha) : '']
      .filter(Boolean).join(', ')
    return (
      <p className={`${caja} border-blue-300 bg-blue-50 text-blue-900`}>
        🔵 <b>Precio pactado</b>: «{p.pactado.motivo}»{quien ? ` (${quien})` : ''}.
        {p.esperado !== null && p.diferencia !== null && Math.abs(p.diferencia) >= 1 && (
          <> Por tarifa serían {eur(p.esperado)}: {textoDiferencia(p.diferencia, eur)}.</>
        )}
      </p>
    )
  }
  if (p.tipo === 'descuadre') {
    return (
      <p className={`${caja} border-amber-400 bg-amber-50 text-amber-900`}>
        ⚠️ <b>En la reserva hay guardados {eur(cuadre.guardado)}</b>: {textoDiferencia(p.diferencia, eur)}.
        {' '}{r.regularizada ? 'Regularizada: no se reclama, va al fondo de cuadre.'
          : alFondo ? 'Es poco: va al fondo de cuadre, no hay que hacer nada.' : 'No consta como precio pactado.'}
      </p>
    )
  }
  if (p.tipo === 'sin-tarifa') {
    return <p className={`${caja} border-slate-300 bg-slate-50 text-slate-600`}>No se puede comprobar: no hay tarifa para estas fechas.</p>
  }
  return <p className={`${caja} border-slate-300 bg-slate-50 text-slate-600`}>No se compara con la tarifa. {p.motivo}</p>
}

/**
 * En la conformidad que se manda a la agencia, del precio solo se dice si fue
 * pactado: qué importe, cuándo y con quién (Luis, 07/11/2026). Lo de si cuadra
 * con la tarifa es cosa nuestra y no sale.
 */
function PactadoParaLaAgencia({ cuadre }: { cuadre: CuadreEstancia }) {
  const p = cuadre.precio
  if (p.tipo !== 'pactado') return null
  const { motivo, fecha, con } = p.pactado
  return (
    <p className="rounded border border-blue-300 bg-blue-50 text-blue-900 px-2 py-1.5 mt-2 print:bg-transparent">
      <b>Precio pactado: {eur(cuadre.reserva.total)}</b>
      {fecha && <>, acordado el {formatDate(fecha)}</>}
      {con && <> con {con}</>}
      {motivo && <>. {motivo}</>}.
    </p>
  )
}

/**
 * Debajo de lo cobrado en el mes, la fecha de cada ingreso (Luis, 02/12/2026:
 * para que la agencia lo revise más fácil). Con varios, también su importe.
 */
function FechasDeIngreso({ ingresos }: { ingresos: IngresoMes[] }) {
  return ingresos.filter(i => i.fecha).map(i => (
    <span key={i.id} className="block text-[11px] leading-tight text-slate-600 whitespace-nowrap">
      {i.descuento && <span title={i.descuento}>🔧 descontado (gasto) </span>}
      {formatDateMes(i.fecha)}{ingresos.length > 1 ? `: ${dec(i.importe)}` : ''}
    </span>
  ))
}

/**
 * El cuadro de una estancia, con el formato de la hoja de Excel del propietario:
 * la reserva, la operativa del importe, el desglose por meses con sus cobros y
 * la diferencia. `compacto` es para el recuadro que sale al pasar el ratón, que
 * tiene que caber en pantalla sin desplazarse.
 */
export default function CuadroEstancia({ cuadre, compacto = false, onTarifa, conformidad = false, conWeb = false, onCobroEfectivo }: {
  cuadre: CuadreEstancia
  compacto?: boolean
  /** Con esto la tarifa se puede pinchar para ir a verla en Precios (Luis, 06/11/2026). */
  onTarifa?: () => void
  /**
   * La «conformidad» que se manda a la agencia cuando envía una reserva, para
   * corroborar precio y noches (Luis, 07/11/2026): el mismo cuadro sin cobros,
   * sin resto, sin lo cobrado ni la diferencia, y sin la comparación con la
   * tarifa. Del precio, solo si fue pactado.
   */
  conformidad?: boolean
  /**
   * La columna «Web (publicar)» (Luis, 13/11/2026): el precio con el que se
   * publica ese tramo, de orientación para él y para la agencia. Sale de la
   * misma cuenta que Precios (`calcPrices`): base + las dos comisiones del 15 %;
   * en las reservas desde el 18/11/2026, (base + limpieza) × 1,30.
   * Se pone o se quita con la casilla de la ficha.
   */
  conWeb?: boolean
  /** Estancia prolongada: apuntar en efectivo lo que falta de una parte (`parte`, importe). */
  onCobroEfectivo?: (parte: number, importe: number) => void
}) {
  const { reserva: r, tarifa, visibles, suma, cobrado, diferencia, mesCorto, partes } = cuadre
  /** Lo que queda por cobrar de toda la estancia; en negativo, lo cobrado de más. */
  const resto = 0 - diferencia
  /** Lo que se decidió no reclamar (solo lo que falta, no lo cobrado de más). */
  const regularizado = r.regularizada && diferencia < 0 ? -diferencia : 0
  /** Si se prolongó: la estancia como era y cada prolongación. */
  const inicial = estanciaInicial(r)
  const prolongaciones = r.prolongaciones ?? []
  /**
   * La agencia suele pagar a los DIAS_PAGO_AGENCIA días de la entrada (Luis,
   * 13/11/2026): hasta entonces lo que falta es «pendiente de cobro», no un
   * descubierto, y no va en rojo.
   */
  const plazoCobro = addDays(r.checkIn, DIAS_PAGO_AGENCIA)
  const nombreDeTemporada = (s: Season) => (s === 'VERANO' ? 'Verano' : 'Invierno')
  /** Cada temporada con su color, para verla de un vistazo (Luis, 03/12/2026): invierno azul, verano naranja. */
  const temporadas: Season[] = tarifa ? [...new Set(tarifa.partes.map(x => x.entry.season))] : [getSeason(r.checkIn)]
  /**
   * El Arenal no tiene tarifa (Luis, 09/12/2026): su precio por noche sale del
   * neto que paga SOC entre las noches.
   */
  const deFuera = PRECIO_DE_FUERA.includes(r.apartmentId)
  const precioNoche = deFuera && r.nights > 0 ? Math.round(r.total / r.nights * 100) / 100 : null
  const precioTarifa = tarifa ? tarifa.partes.map(x => dec(x.precioTramo)).join(' y ')
    : precioNoche ? `${dec(precioNoche)} / noche` : '—'
  const aunEnPlazo = today() <= plazoCobro
  const celda = `${compacto ? 'py-0.5 px-1.5' : 'py-1.5 px-2'} border border-slate-300`

  return (
    <>
      {/* ── Cabecera: la reserva de un vistazo ── */}
      <table className="cabecera-reserva w-full text-xs tabular-nums">
        <thead>
          <tr className="bg-slate-100 text-slate-600">
            <th className={`${celda} text-left font-medium`}>Apto.</th>
            <th className={`${celda} text-left font-medium`}>Reserva</th>
            <th className={`${celda} text-right font-medium`}>Noches</th>
            <th className={`${celda} text-right font-medium`}>{deFuera ? 'Precio' : 'Tarifa'}</th>
            <th className={`${celda} text-right font-medium`}>Cargos</th>
            <th className={`${celda} text-left font-medium`}>Temporada</th>
            {conWeb && tarifa && (
              <th className={`${celda} text-right font-medium text-green-700 bg-green-50`}>Web (publicar)</th>
            )}
          </tr>
        </thead>
        <tbody>
          <tr className="font-medium text-slate-800">
            <td className={celda}>{r.apartmentId}</td>
            <td className={celda}>{formatDate(r.checkIn)} al {formatDate(r.checkOut)}</td>
            <td className={`${celda} text-right`}>{r.nights}</td>
            {/* Toda la casilla lleva a Precios, no solo la cifra: pinchando un poco
                al lado de los números se abría la ficha (Luis, 06/11/2026). */}
            {tarifa && onTarifa ? (
              <td role="link" tabIndex={0} title="Ver esta tarifa en Precios"
                onClick={e => { e.stopPropagation(); onTarifa() }}
                onKeyDown={e => { if (e.key === 'Enter') { e.stopPropagation(); onTarifa() } }}
                className={`${celda} text-right cursor-pointer bg-blue-50 hover:bg-blue-100 font-medium text-blue-700 underline print:bg-transparent print:no-underline print:text-inherit`}>
                {precioTarifa}
              </td>
            ) : (
              <td className={`${celda} text-right`}>{precioTarifa}</td>
            )}
            <td className={`${celda} text-right`}>{dec(r.cleaningFee || 0)}</td>
            <td className={celda}>
              {temporadas.map(s => (
                <span key={s} className={`inline-block mr-1 px-2 py-0.5 rounded font-bold ${s === 'VERANO'
                  ? 'bg-orange-500 text-white print:bg-transparent print:text-orange-700'
                  : 'bg-blue-600 text-white print:bg-transparent print:text-blue-700'}`}>{nombreDeTemporada(s)}</span>
              ))}
            </td>
            {conWeb && tarifa && (
              <td className={`${celda} text-right font-bold text-green-700 bg-green-50`}>
                {/* Con el pacto (reservas desde el 18/11/2026) la limpieza va dentro de la web: en la primera parte. */}
                {tarifa.partes.map((x, i) => dec(hayPacto(r.createdAt ?? '')
                  ? calcPrices(x.precioTramo, i === 0 ? Number(r.cleaningFee) || 0 : 0, true).webPrice
                  : calcPrices(x.precioTramo).webPrice)).join(' y ')}
              </td>
            )}
          </tr>
        </tbody>
      </table>

      {/* ── La operativa: de dónde sale el importe ── */}
      <div className="border border-slate-300 rounded">
        <p className={`bg-slate-100 text-xs font-semibold text-slate-700 ${compacto ? 'px-2 py-0.5' : 'px-3 py-1.5'}`}>
          Operativa del importe
        </p>
        <div className={`tabular-nums ${compacto ? 'px-2 py-1 text-xs space-y-0.5' : 'p-3 text-sm space-y-1'}`}>
          {tarifa ? (
            <p className="text-slate-700">
              {tarifa.partes.length > 1 || (tarifa.meses?.length ?? 0) > 1 ? (
                // Dos temporadas: una línea por cada una y la suma (Luis, 02/12/2026).
                // Un mes o más: una línea por mes completo (regla del 28/12/2026).
                <>
                  <span>{tarifa.meses
                    ? <>Tarifa de 1 mes, <b>por meses completos</b> (cada mes vale su precio entero, tenga 30 o 31 días):</>
                    : <>Tarifa de {TRAMO_LABEL[tarifa.tramo]}, cada noche en su temporada:</>}</span>
                  {cuentaPorPartes(tarifa).map(l => <span key={l} className="block">{l}</span>)}
                  <span className="block">Alojamiento: <b>{dec(tarifa.base)}</b></span>
                </>
              ) : (
                <>
                  Tarifa de {TRAMO_LABEL[tarifa.tramo]} <b>{dec(tarifa.precioTramo)}</b> ÷ {tarifa.diasTramo} días
                  = <b>{dec(tarifa.precioTramo / tarifa.diasTramo)}</b> por noche × {tarifa.partes[0].noches} noches
                  = <b>{dec(tarifa.base)}</b>
                  {tarifa.mesJusto && <span className="text-slate-500"> · un mes justo: 31 noches se cobran como 30</span>}
                </>
              )}
              {tarifa.oferta && (
                <span className="ml-2 text-violet-700">🏷️ tarifa de oferta «{tarifa.oferta.label}»</span>
              )}
            </p>
          ) : precioNoche !== null ? (
            r.total > 0 ? (
              <p className="text-slate-700">
                Neto que paga SOC <b>{dec(r.total)}</b> ÷ {r.nights} noches = <b>{dec(precioNoche)}</b> por noche
              </p>
            ) : (
              <p className="text-amber-700">Falta el neto que paga SOC: sin él no hay precio por noche.</p>
            )
          ) : (
            // Antes ponía «Precio pactado a mano» siempre que no hubiera tarifa,
            // aunque nadie lo hubiera pactado: ahora lo dice la línea de abajo.
            <p className="text-slate-700">No hay tarifa en Precios para estas fechas. Precio base de la reserva: <b>{dec(r.basePrice)}</b></p>
          )}
          {!!r.discountPct && (
            <p className="text-slate-700">Descuento del {r.discountPct} %</p>
          )}
          <p className="text-slate-700">Cargos (limpieza): <b>{dec(r.cleaningFee || 0)}</b></p>
          {inicial && (
            // Prolongada (Luis, 03/12/2026): la cuenta de arriba es la de la estancia
            // inicial; cada prolongación suma lo suyo, calculado al prolongar.
            <div className="text-slate-700 border-t border-slate-200 pt-1 mt-1">
              <p className="flex justify-between gap-3">
                <span>Estancia inicial {formatDate(r.checkIn)} al {formatDate(inicial.checkOut)} ({inicial.nights} noches)</span>
                <b>{dec(inicial.total)}</b>
              </p>
              {prolongaciones.map(p => (
                <p key={p.desde} className="flex justify-between gap-3 text-sky-800">
                  <span>➕ Prolongación {formatDate(p.desde)} al {formatDate(p.hasta)} (+{nochesDe(p)} noches)</span>
                  <b>{dec(p.importe)}</b>
                </p>
              ))}
            </div>
          )}
          <p className={`flex justify-between border-t border-slate-200 font-bold text-slate-900 ${compacto ? 'pt-0.5 mt-0.5' : 'pt-1.5 mt-1.5'}`}>
            {/* Bruto: lo que paga el cliente, antes de la comisión de la agencia,
                que va aparte como gasto (Luis, 08/11/2026). El Arenal es la
                excepción: se apunta lo que llega de SOC, ya descontado. */}
            <span>{r.apartmentId === 'AP2B' ? 'IMPORTE NETO DE LA RESERVA (lo que paga SOC)' : 'IMPORTE BRUTO DE LA RESERVA'}</span>
            <span>{eur(r.total)}</span>
          </p>
          {conformidad
            ? <PactadoParaLaAgencia cuadre={cuadre} />
            : <EstadoDelPrecio cuadre={cuadre} compacto={compacto} />}
        </div>
      </div>

      {/* ── Conformidad: el desglose por meses, sin cobros ── */}
      {conformidad && (
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="bg-slate-100 text-slate-600">
              <th className={`${celda} text-left font-medium`} colSpan={5}>
                Importes de la reserva (desglose por mes)
              </th>
            </tr>
            <tr className="bg-slate-50 text-slate-500">
              <th className={`${celda} text-left font-medium`}>Mes</th>
              <th className={`${celda} text-right font-medium`}>Noches</th>
              <th className={`${celda} text-right font-medium`}>Alojamiento</th>
              <th className={`${celda} text-right font-medium`}>Limpieza</th>
              <th className={`${celda} text-right font-medium`}>Total del mes</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map(l => (
              <tr key={l.mes} className="text-slate-700">
                <td className={`${celda} capitalize`}>{mesCorto(l.mes)}</td>
                <td className={`${celda} text-right`}>{l.noches || ''}</td>
                <td className={`${celda} text-right`}>{l.alojamiento ? dec(l.alojamiento) : ''}</td>
                <td className={`${celda} text-right`}>{l.limpieza ? dec(l.limpieza) : ''}</td>
                <td className={`${celda} text-right font-medium`}>{dec(l.alojamiento + (l.limpieza || 0))}</td>
              </tr>
            ))}
            {/* Un renglón en blanco: sin él, los meses y el total se
                confundían a la vista (Luis, 11/11/2026). */}
            <tr aria-hidden="true"><td colSpan={5} className="h-3 p-0 bg-white" /></tr>
            <tr className="bg-slate-50 font-bold text-slate-800">
              <td className={celda}>Totales</td>
              <td className={`${celda} text-right`}>{suma.noches}</td>
              <td className={`${celda} text-right`}>{dec(suma.alojamiento)}</td>
              <td className={`${celda} text-right`}>{dec(suma.limpieza)}</td>
              <td className={`${celda} text-right whitespace-nowrap`}>{eur(suma.alojamiento + suma.limpieza)}</td>
            </tr>
          </tbody>
        </table>
      )}

      {/* ── El desglose por meses y sus cobros ── */}
      {!conformidad && (<>
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="bg-slate-100 text-slate-600">
            <th className={`${celda} text-left font-medium`} colSpan={4}>
              Importes de la reserva (desglose por mes)
            </th>
            <th className={`${celda} text-center font-medium`} colSpan={2}>Cobros</th>
            <th className={`${celda} text-right font-medium`}>Resto</th>
          </tr>
          <tr className="bg-slate-50 text-slate-500">
            <th className={`${celda} text-left font-medium`}>Mes</th>
            <th className={`${celda} text-right font-medium`}>Noches</th>
            <th className={`${celda} text-right font-medium`}>Alojamiento</th>
            <th className={`${celda} text-right font-medium`}>Limpieza</th>
            <th className={`${celda} text-right font-medium text-blue-700`}>Transferencia</th>
            <th className={`${celda} text-right font-medium text-red-600`}>Efectivo</th>
            <th className={`${celda} text-right font-medium`}>pendiente</th>
          </tr>
        </thead>
        <tbody>
          {visibles.map(l => (
            <tr key={l.mes} className="text-slate-700">
              <td className={celda}>
                <span className="capitalize">{mesCorto(l.mes)}</span>
                {l.despues && <span className="block text-[11px] leading-tight text-slate-500">cobrado después de la salida</span>}
              </td>
              <td className={`${celda} text-right`}>{l.noches || ''}</td>
              <td className={`${celda} text-right`}>{l.alojamiento ? dec(l.alojamiento) : ''}</td>
              <td className={`${celda} text-right`}>{l.limpieza ? dec(l.limpieza) : ''}</td>
              <td className={`${celda} text-right text-blue-700`}>
                {l.transferencia ? dec(l.transferencia) : ''}
                {!compacto && <FechasDeIngreso ingresos={l.ingresos.filter(i => !i.efectivo)} />}
              </td>
              <td className={`${celda} text-right text-red-600`}>
                {l.efectivo ? dec(l.efectivo) : ''}
                {!compacto && <FechasDeIngreso ingresos={l.ingresos.filter(i => i.efectivo)} />}
              </td>
              <td className={`${celda} text-right ${l.resto > 0.005 ? 'text-slate-700' : 'text-green-700'}`}>
                {/* Solo donde hay un pago: repetido en cada mes parecía que faltaba dos veces (Luis, 29/12/2026). */}
                {l.ingresos.length > 0 ? dec(l.resto) : ''}
              </td>
            </tr>
          ))}
          {/* Un renglón en blanco: sin él, los meses y el total se
              confundían a la vista (Luis, 11/11/2026). */}
          <tr aria-hidden="true"><td colSpan={7} className="h-3 p-0 bg-white" /></tr>
          <tr className="bg-slate-50 font-bold text-slate-800">
            <td className={celda}>Totales</td>
            <td className={`${celda} text-right`}>{suma.noches}</td>
            <td className={`${celda} text-right`}>{dec(suma.alojamiento)}</td>
            <td className={`${celda} text-right`}>{dec(suma.limpieza)}</td>
            <td className={`${celda} text-right text-blue-700`}>{dec(suma.transferencia)}</td>
            <td className={`${celda} text-right text-red-600`}>{dec(suma.efectivo)}</td>
            <td className={`${celda} text-right ${resto > 0.005 ? '' : 'text-green-700'}`}>{dec(resto)}</td>
          </tr>
        </tbody>
      </table>

      {/* ── Estancia prolongada: cada parte con lo suyo (Luis, 03/12/2026) ──
          La estancia inicial suele estar ya pagada por transferencia y la
          prolongación se paga aparte, a menudo en efectivo. */}
      {partes && !conformidad && (
        <table className={`w-full tabular-nums ${compacto ? 'text-xs' : 'text-sm'}`}>
          <thead>
            <tr className="bg-slate-100 text-slate-600 text-xs">
              <th className={`${celda} text-left font-medium`}>Parte de la estancia</th>
              <th className={`${celda} text-right font-medium`}>Importe</th>
              <th className={`${celda} text-right font-medium`}>Cobrado</th>
              <th className={`${celda} text-right font-medium`}>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {partes.map((p, i) => (
              <tr key={p.desde} className={p.prolongacion ? 'text-sky-900' : 'text-slate-700'}>
                <td className={celda}>
                  {p.prolongacion ? '➕ Prolongación' : 'Estancia inicial'} {formatDate(p.desde)} al {formatDate(p.hasta)}
                  {' '}({p.prolongacion ? '+' : ''}{p.noches} noches)
                </td>
                <td className={`${celda} text-right whitespace-nowrap`}>{eur(p.importe)}</td>
                <td className={`${celda} text-right whitespace-nowrap`}>
                  {p.transferencia > 0.005 && <span className="block text-blue-700">{eur(p.transferencia)} transf.</span>}
                  {p.efectivo > 0.005 && <span className="block text-red-700">{eur(p.efectivo)} efectivo</span>}
                  {p.transferencia + p.efectivo < 0.005 && <span className="text-slate-400">{eur(0)}</span>}
                </td>
                <td className={`${celda} text-right whitespace-nowrap`}>
                  {Math.abs(p.saldo) < 0.005
                    ? <span className="font-semibold text-green-700">✓ pagado</span>
                    : <span className={`font-semibold ${p.saldo < 0 ? 'text-red-700' : 'text-green-700'}`}>
                        {p.saldo < 0 ? 'falta ' : 'de más '}{eur(Math.abs(p.saldo))}
                      </span>}
                  {p.saldo < -0.005 && onCobroEfectivo && (
                    <button type="button" onClick={() => onCobroEfectivo(i, -p.saldo)}
                      className="block ml-auto mt-1 px-2 py-1 text-xs font-semibold rounded bg-red-600 text-white hover:bg-red-700 print:hidden">
                      💶 Cobrado en efectivo
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* ── El cuadre ── */}
      <table className={`w-full tabular-nums ${compacto ? 'text-xs' : 'text-sm'}`}>
        <tbody>
          <tr className="text-slate-700">
            <td className={celda}>Importe de la reserva</td>
            <td className={`${celda} text-right font-medium whitespace-nowrap`}>{eur(r.total)}</td>
          </tr>
          {/* Lo cobrado, por transferencia (azul) y en efectivo (rojo), como en la tabla de
              arriba (Luis, 03/12/2026). Con las dos formas, cada una en su línea y el total. */}
          {suma.transferencia > 0.005 && (
            <tr className="text-blue-700">
              <td className={celda}>Cobrado por transferencia</td>
              <td className={`${celda} text-right font-medium whitespace-nowrap`}>{eur(suma.transferencia)}</td>
            </tr>
          )}
          {suma.efectivo > 0.005 && (
            <tr className="text-red-600">
              <td className={celda}>Cobrado en efectivo</td>
              <td className={`${celda} text-right font-medium whitespace-nowrap`}>{eur(suma.efectivo)}</td>
            </tr>
          )}
          {(suma.transferencia > 0.005 && suma.efectivo > 0.005 || cobrado < 0.005) && (
            <tr className="text-slate-700">
              <td className={celda}>Cobrado</td>
              <td className={`${celda} text-right font-medium whitespace-nowrap`}>{eur(cobrado)}</td>
            </tr>
          )}
          <tr className={`font-bold ${
            Math.abs(diferencia) < 0.005 ? 'text-green-700'
              : regularizado > 0.005 ? 'text-green-700'
              : diferencia < 0 ? (aunEnPlazo ? 'text-amber-600' : 'text-red-600') : 'text-purple-700'}`}>
            <td className={celda}>
              Diferencia{' '}
              <span className="ml-2 font-normal text-slate-500">
                {Math.abs(diferencia) < 0.005 ? 'la estancia queda cuadrada'
                  : regularizado > 0.005 ? ''
                  : diferencia >= 0 ? 'cobrado de más'
                  : aunEnPlazo ? `pendiente de cobro · la agencia suele pagarlo hacia el ${formatDate(plazoCobro)}`
                  // De más de un mes se paga mes a mes: esa fecha solo vale para el primer pago.
                  : r.nights > 31 ? 'falta por cobrar'
                  : `falta por cobrar · debía llegar hacia el ${formatDate(plazoCobro)}`}
              </span>
              {/* La regularización es cosa nuestra: no sale al imprimir ni al enviar (Luis, 03/12/2026). */}
              {regularizado > 0.005 && (
                <span className="ml-2 font-semibold text-green-700 print:hidden">
                  a regularización <span className="font-normal">«{r.regularizada!.motivo}»</span>
                </span>
              )}
            </td>
            <td className={`${celda} text-right whitespace-nowrap`}>{eur(diferencia)}</td>
          </tr>
          {/* Debajo, el saldo cobrado y lo que de verdad llegó al banco: lo cobrado menos el
              recibo de un gasto que la agencia pagó y nos descontó (Luis, 03/12/2026:
              805 − 70 a regularización = 735 de saldo cobrado − 25 de recibo = 710 recibidos). */}
          {(cuadre.descontados.length > 0 || regularizado > 0.005) && (
            <tr className={`font-semibold text-slate-800 ${cuadre.descontados.length > 0 ? '' : 'print:hidden'}`}>
              <td className={celda}>Saldo cobrado</td>
              <td className={`${celda} text-right whitespace-nowrap`}>{eur(cobrado)}</td>
            </tr>
          )}
          {cuadre.descontados.map(p => (
            <tr key={p.id} className="text-slate-700">
              <td className={celda}>
                🔧 Descuento recibo
                <span className="ml-2 text-slate-500">«{p.descuento!.motivo}» · {formatDate(p.paymentDate)}</span>
              </td>
              <td className={`${celda} text-right font-medium whitespace-nowrap`}>{eur(-p.amount)}</td>
            </tr>
          ))}
          {cuadre.descontados.length > 0 && (
            <tr className="font-bold text-blue-700">
              <td className={celda}>Transferencia recibida</td>
              <td className={`${celda} text-right whitespace-nowrap`}>{eur(suma.transferencia - cuadre.descontado)}</td>
            </tr>
          )}
          {cuadre.descontados.length > 0 && suma.efectivo > 0.005 && (
            <tr className="font-bold text-red-600">
              <td className={celda}>Efectivo recibido</td>
              <td className={`${celda} text-right whitespace-nowrap`}>{eur(suma.efectivo)}</td>
            </tr>
          )}
        </tbody>
      </table>
      </>)}
    </>
  )
}
