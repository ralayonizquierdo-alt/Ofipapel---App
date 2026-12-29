import type { Payment, Reservation } from '../types'

/**
 * Conformidades por enviar (Luis, 09/11/2026).
 *
 * Cada reserva que entra por la Entrada rápida del Dashboard tiene que ir a la
 * asesoría con su «Conformidad de la reserva». No sale sola: a las
 * HORAS_ESPERA de entrar, avisa en el Dashboard y con un globo en el icono de
 * Alquileres del hub, y se prepara con un clic desde la ficha. El aviso se va
 * solo al mandarla por correo o WhatsApp desde la ficha
 * (`conformidadPreparada`; sin preguntar desde el 29/12/2026).
 */
export const HORAS_ESPERA = 2

/** Dónde deja la app la lista para el globo del hub (inicio.html, mismo sitio). */
export const CLAVE_HUB = 'ofipapel:alquileres:conformidades'

export interface ConformidadPendiente {
  r: Reservation
  /** Desde cuándo avisa: la hora de entrada más HORAS_ESPERA, en ISO. */
  aviso: string
}

/** Hasta estas noches la agencia paga la estancia de una vez; las más largas, mes a mes. */
export const NOCHES_UN_PAGO = 31

/**
 * Ya pagada: la conformidad no tiene sentido y no avisa. Si cuadra, no hay nada
 * más que hacer (Luis, 09/12/2026); si no cuadra, lo que falta pasa a
 * Reclamaciones y lo que sobra, a «cobrado de más» (Luis, 29/12/2026: «si no
 * coinciden pasen a avisos para reclamar»). Una estancia larga se paga por
 * meses: con el primer pago todavía hay que conformarla, hasta que esté cobrada
 * entera. No se apunta como enviada: no se envió.
 */
function yaPagada(r: Reservation, payments: Payment[]): boolean {
  const cobrado = payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0)
  return cobrado > 0 && (r.nights <= NOCHES_UN_PAGO || cobrado > r.total - 0.005)
}

/** Todas las que faltan por preparar, avisen ya o todavía no. */
export function conformidadesPendientes(reservations: Reservation[], payments: Payment[] = []): ConformidadPendiente[] {
  return reservations
    .filter(r => r.pideConformidad && !r.conformidadPreparada && r.status !== 'cancelada' && r.createdAt)
    .filter(r => !yaPagada(r, payments))
    .map(r => ({ r, aviso: new Date(Date.parse(r.createdAt) + HORAS_ESPERA * 3600_000).toISOString() }))
    .sort((a, b) => a.aviso.localeCompare(b.aviso))
}

/** Las que ya tienen que avisar. */
export function conformidadesPorEnviar(reservations: Reservation[], payments: Payment[], ahora = new Date()): ConformidadPendiente[] {
  const ya = ahora.toISOString()
  return conformidadesPendientes(reservations, payments).filter(p => p.aviso <= ya)
}

/**
 * Deja la lista para el hub. Solo las horas de aviso: el hub cuenta las que ya
 * han llegado, así el globo aparece a su hora aunque Alquileres esté cerrado.
 */
export function publicaParaElHub(reservations: Reservation[], payments: Payment[]) {
  try {
    localStorage.setItem(CLAVE_HUB, JSON.stringify({
      actualizado: new Date().toISOString(),
      avisos: conformidadesPendientes(reservations, payments).map(p => p.aviso),
    }))
  } catch { /* modo privado: el hub se queda sin globo */ }
}
