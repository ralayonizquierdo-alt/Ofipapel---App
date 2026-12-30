import type { OfferPrice, Payment, PriceEntry, Reservation } from '../types'
import { reclamaciones } from './reclamaciones'
import { formatDate, today } from './dateUtils'
import { num } from './formato'

/**
 * El registro de lo reclamado a la agencia (Luis, 30/12/2026: «si en un momento
 * dado se olvidan de enviar el pago, mandarle un listado de las reclamaciones
 * pendientes»). Sale de la fecha de envío que cada reserva guarda en
 * `reclamada`; no se guarda nada aparte.
 */
export type EstadoReclamada = 'pendiente' | 'cobrada' | 'regularizada' | 'anulada'

export interface Reclamada {
  r: Reservation
  /** Día en que se envió, AAAA-MM-DD. */
  enviada: string
  estado: EstadoReclamada
  /** Lo que falta hoy; 0 si ya no se debe. */
  falta: number
  /** Lo que se reclamó, si se apuntó (desde el 30/12/2026). */
  importe?: number
  /** El día del último cobro que llegó después de reclamarla. */
  cobradaEl?: string
}

export function registroReclamaciones(
  reservations: Reservation[], payments: Payment[], prices: PriceEntry[], offerPrices: OfferPrice[], hoy = today(),
): Reclamada[] {
  const cuadre = new Map(reclamaciones(reservations, payments, prices, offerPrices, hoy).map(x => [x.r.id, x]))
  const salida: Reclamada[] = []
  for (const r of reservations) {
    if (!r.reclamada) continue
    const x = cuadre.get(r.id)
    // Mandar el cuadre de algo cobrado de más no es una deuda de la agencia.
    if (x?.que === 'de-mas') continue
    const suyos = payments.filter(p => p.reservationId === r.id && p.received)
    const falta = x ? -x.diferencia : r.total - suyos.reduce((s, p) => s + p.amount, 0)
    const estado: EstadoReclamada = r.status === 'cancelada' ? 'anulada'
      : x?.que === 'fondo' ? 'regularizada'
      : falta > 1 ? 'pendiente' : 'cobrada'
    const despues = suyos.filter(p => p.createdAt > r.reclamada!.fecha && p.paymentDate).map(p => p.paymentDate!).sort()
    salida.push({
      r, enviada: r.reclamada.fecha.slice(0, 10), estado, importe: r.reclamada.importe,
      falta: estado === 'pendiente' ? Math.round(falta * 100) / 100 : 0,
      cobradaEl: estado === 'cobrada' ? despues[despues.length - 1] : undefined,
    })
  }
  return salida.sort((a, b) => b.enviada.localeCompare(a.enviada) || a.r.checkIn.localeCompare(b.r.checkIn))
}

export const pendientesDeCobro = (l: Reclamada[]) => l.filter(x => x.estado === 'pendiente')
  .sort((a, b) => a.enviada.localeCompare(b.enviada) || a.r.checkIn.localeCompare(b.r.checkIn))

const eur = (n: number) => `${num(n, 2)} €`
const total = (l: Reclamada[]) => l.reduce((s, x) => s + x.falta, 0)

/** El listado para pegar en WhatsApp. */
export function textoPendientes(l: Reclamada[], nombre: (id: string) => string): string {
  return [
    `RECLAMACIONES PENDIENTES DE COBRO · ${formatDate(today())}`, '',
    ...l.map(x => `• ${nombre(x.r.apartmentId)}, del ${formatDate(x.r.checkIn)} al ${formatDate(x.r.checkOut)}: `
      + `faltan ${eur(x.falta)} (reclamado el ${formatDate(x.enviada)})`),
    '', `TOTAL PENDIENTE: ${eur(total(l))}`,
  ].join('\n')
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Imprime el listado en una hoja A4 (o lo guarda en PDF desde la misma ventana). */
export function imprimePendientes(l: Reclamada[], nombre: (id: string) => string) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>Reclamaciones pendientes de cobro ${formatDate(today()).replace(/\//g, '-')}</title><style>
@page{size:A4;margin:16mm}body{font:13px Arial,sans-serif;color:#1e293b;margin:0}
h1{font-size:19px;margin:0}p{margin:4px 0 16px;color:#475569}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
th{background:#fed7aa;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.n{text-align:right;white-space:nowrap}tr{break-inside:avoid}.t td{font-weight:bold;font-size:15px}</style></head><body>
<h1>Reclamaciones pendientes de cobro</h1><p>Luis Alayón · ${formatDate(today())}</p>
<table><thead><tr><th>Apartamento</th><th>Reserva</th><th>Reclamado el</th><th class="n">Falta por cobrar</th></tr></thead><tbody>
${l.map(x => `<tr><td>${esc(nombre(x.r.apartmentId))}</td><td>${formatDate(x.r.checkIn)} al ${formatDate(x.r.checkOut)}</td><td>${formatDate(x.enviada)}</td><td class="n">${eur(x.falta)}</td></tr>`).join('\n')}
<tr class="t"><td colspan="3">TOTAL PENDIENTE</td><td class="n">${eur(total(l))}</td></tr></tbody></table></body></html>`
  document.getElementById('marco-reclamaciones')?.remove()
  const marco = document.createElement('iframe')
  marco.id = 'marco-reclamaciones'
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  marco.srcdoc = html
  marco.onload = () => { marco.contentWindow!.focus(); marco.contentWindow!.print() }
  document.body.appendChild(marco)
}
