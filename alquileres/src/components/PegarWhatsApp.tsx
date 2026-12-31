import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowDown, CheckCircle2, Clipboard, ClipboardPaste, FileUp, Ban } from 'lucide-react'
import { useData } from '../contexts/DataContext'
import {
  analizaPegado, analizaAirbnb, analizaAnulaciones, candidatasDeAnulacion, analizaCobro,
  analizaProlongacion, reservaQueSeProlonga, analizaEfectivo, asientoDeFecha,
  type LineaPegada, type AnulacionPegada,
} from '../lib/pegarReservas'
import { textoDePdf } from '../lib/leePdf'
import { esImagen, textoDeImagen, ErrorImagen } from '../lib/leeImagen'
import { subeJustificante, ErrorJustificante, tamanoLegible } from '../lib/justificantes'
import { buscaTarifa, calcTotal, tramoPorNoches, DTO_EFECTIVO } from '../lib/priceCalc'
import { PRECIO_DE_FUERA } from '../lib/precioReserva'
import { limpiezaDe, vaSinLimpieza } from '../lib/limpieza'
import { addDays, formatDate, today } from '../lib/dateUtils'
import type { Payment, Reservation } from '../types'
import Modal from './ui/Modal'
import FichaCuadre from './FichaCuadre'
import { num } from '../lib/formato'
import { calculaProlongacion, cambiosDeSalida } from '../lib/prolongacion'
import { ajustaPendiente } from '../lib/pendiente'
import { rolDe, usuarioActual } from '../lib/auth'
import { useColeccion } from '../lib/useColeccion'
import {
  cambiaSinGrabar, COL_SIN_GRABAR, grabadasDeVerdad, guardaSinGrabar, queHay, quitaSinGrabar, textoConforme,
  type ReservaConforme, type SinGrabar,
} from '../lib/sinGrabar'
import { leeJustificante } from '../lib/justificantes'
import { MensajesSinGrabar, RespuestaReservas } from './SinGrabar'
import { copiarTexto } from '../lib/copiarTexto'
import DesgloseProlongacion from './DesgloseProlongacion'

const eur = (n: number) =>
  `${num(n, 2)} €`

/**
 * Lo que se acaba de cargar y su color dentro de la caja (Luis, 08/11/2026):
 * «OK. RESERVA» en verde, «OK. COBRO» en azul y «OK. ANULACIÓN» en rojo.
 */
type TipoCargado = 'reserva' | 'cobro' | 'anulada' | 'prolongacion' | 'efectivo'
const COLOR_CARGADO: Record<TipoCargado, { texto: string; caja: string; titulo: string; detalle: string }> = {
  reserva: { texto: 'RESERVA', caja: 'border-green-400 bg-green-50', titulo: 'text-green-700', detalle: 'text-green-900' },
  cobro: { texto: 'COBRO', caja: 'border-blue-400 bg-blue-50', titulo: 'text-blue-700', detalle: 'text-blue-900' },
  anulada: { texto: 'ANULACIÓN', caja: 'border-red-400 bg-red-50', titulo: 'text-red-700', detalle: 'text-red-900' },
  prolongacion: { texto: 'PROLONGACIÓN', caja: 'border-sky-400 bg-sky-50', titulo: 'text-sky-700', detalle: 'text-sky-900' },
  efectivo: { texto: 'COBRO EN EFECTIVO', caja: 'border-amber-400 bg-amber-50', titulo: 'text-amber-700', detalle: 'text-amber-900' },
}

/** Qué hacer con la diferencia de un cobro en efectivo que no cuadra. */
type Destino = 'cuenta' | 'reclamar' | 'fondo' | 'de-mas'

const EJEMPLO = `Pega aquí el mensaje, tal cual llega:

ALAYON 104: entra 30/07/2026 y sale 13/08/2026.
ALAYON 105: entra 31/07/2026 y sale 10/08/2026.

O el aviso de reserva de Airbnb, tal cual lo copias de la aplicación.

O el aviso de que una reserva se ha anulado: se busca y se marca.

O el aviso de que un cliente prolonga: «El cliente del 105 prolonga estancia hasta el 15/12/26».

O el justificante de una transferencia, o suelta su PDF.

O un cobro en efectivo, escrito a mano: «106 350 efectivo» (con la fecha detrás si no es de hoy).

También puedes soltar aquí la foto o captura del aviso: se lee sola.`

/**
 * Caja para dar de alta reservas y cobros pegando el mensaje que llega por
 * WhatsApp, sin teclear nada.
 *
 * Reconoce dos cosas distintas y sola: los avisos de entrada de la
 * inmobiliaria (varias reservas por mensaje) y los justificantes de
 * transferencia (un cobro). Nunca guarda sin enseñar antes qué va a guardar.
 */
/** La cuenta de un cobro en efectivo sobre una estancia (ver `cuentaEf`). */
function cuentaEfectivo(r: Reservation, importe: number, fecha: string, payments: Payment[]) {
  const yaTiene = (Number(r.discountPct) || 0) >= DTO_EFECTIVO
  const pactado = !!r.precioPactado?.motivo?.trim()
  const base = Number(r.basePrice) || 0
  const aplica = !yaTiene && !pactado && base > 0
  const cobrado = Math.round(payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0) * 100) / 100
  // Solo lo que se paga en efectivo lleva el −10 % (Luis, 11/12/2026: 1.000 €
  // pendientes se pagan con 900 €): el efectivo salda importe ÷ 0,90 de lo que
  // falta. Nunca más del 10 % de lo pendiente ni del 10 % del precio sin limpieza.
  const faltaAntes = Math.max(0, r.total - cobrado)
  const tope = Math.min(faltaAntes, base - (Number(r.descuentoEfectivo) || 0) * 10) * DTO_EFECTIVO / 100
  const rebaja = aplica ? Math.max(0, Math.round(Math.min(importe / (1 - DTO_EFECTIVO / 100) - importe, tope) * 100) / 100) : 0
  const nuevoTotal = Math.round((r.total - rebaja) * 100) / 100
  const falta = Math.round((nuevoTotal - cobrado) * 100) / 100
  /** Lo cobrado ahora − lo que faltaba: negativo, falta dinero; positivo, sobra. */
  const diferencia = Math.round((importe - falta) * 100) / 100
  return {
    yaTiene, pactado, sinPrecio: !yaTiene && !pactado && base <= 0, aplica, rebaja, nuevoTotal, cobrado, falta, diferencia,
    cuadra: Math.abs(diferencia) < 0.01,
    // Estancia aún en curso: lo que falte puede ser solo un pago a cuenta.
    enCurso: fecha < r.checkOut,
  }
}

export default function PegarWhatsApp({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Pegar desde WhatsApp" onClose={onClose} size="lg">
      <CajaPegar onClose={onClose} />
    </Modal>
  )
}

/**
 * El contenido, sin ventana. Se usa tal cual dentro del dashboard, donde tener
 * la caja a la vista ahorra un clic: llega el mensaje, se pega y listo.
 */
export function CajaPegar({ onClose, compacta = false }: { onClose?: () => void; compacta?: boolean }) {
  const {
    reservations, payments, apartments, prices, offerPrices,
    addReservation, updateReservation, addPayment, updatePayment, anotaVolcado,
  } = useData()
  const [texto, setTexto] = useState('')
  const [leyendo, setLeyendo] = useState<'pdf' | 'imagen' | null>(null)
  /** El PDF o la foto de la que salió el texto, para poder archivarla. */
  const [fichero, setFichero] = useState<File | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [hecho, setHecho] = useState('')
  /**
   * Qué se acaba de cargar, para decirlo dentro de la caja: «RESERVA · Apto. 104».
   * Antes, al guardar, la caja se vaciaba y volvía el ejemplo «ALAYON 104…»,
   * y parecía que no había pasado nada (Luis, 08/11/2026).
   */
  /**
   * Lo que se ha registrado, como lo quiere Luis (12/11/2026): una línea por
   * reserva («Apto. AL203, del 13/11 al 20/11 (7 noches).» o «Reserva: AL106
   * 05/11-21/11») y debajo el recuento («1 reserva registrada»).
   */
  const [cargado, setCargado] = useState<{ tipo: TipoCargado; lineas: string[]; pie: string; aviso?: string } | null>(null)
  const [error, setError] = useState('')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const accionesRef = useRef<HTMLDivElement>(null)

  // ── Lo pegado y sin grabar no se pierde (Luis, 30/12/2026) ──────────────────
  // Se guarda al pegarlo y se queda en rojo hasta grabarlo o descartarlo. Ver
  // lib/sinGrabar.ts. Solo «gestión»: las reglas no dejan a Mónica ni a Cande.
  const esGestion = rolDe(usuarioActual()) === 'gestion'
  const { datos: sinGrabar, cargando: cargandoSinGrabar } = useColeccion<SinGrabar>(COL_SIN_GRABAR, esGestion)
  /** El mensaje guardado que está ahora en la caja. */
  const [borrador, setBorrador] = useState<string | null>(null)
  const borradorRef = useRef<string | null>(null)
  const pegando = useRef(false)
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** La respuesta «RECIBIDAS LAS RESERVAS» de lo que se acaba de grabar. */
  const [respuesta, setRespuesta] = useState<{ texto: string; copiada: boolean } | null>(null)

  const ponBorrador = useCallback((id: string | null) => { borradorRef.current = id; setBorrador(id) }, [])

  function guardaBorrador(t: string, pegado: boolean, f: File | null = null) {
    clearTimeout(espera.current)
    if (!esGestion || !t.trim()) return
    if (borradorRef.current) { cambiaSinGrabar(borradorRef.current, t); return }
    // Lo tecleado solo cuenta cuando ya se entiende; lo pegado, siempre.
    if (!pegado && !queHay(t)) return
    ponBorrador(guardaSinGrabar(t, usuarioActual() ?? '', f,
      () => setError('No se ha podido guardar el mensaje pegado: grábalo antes de salir de esta pantalla.')))
  }

  /** Deja la caja libre para otro mensaje; el que había sigue guardado, en rojo. */
  function sueltaBorrador() { clearTimeout(espera.current); ponBorrador(null); setFichero(null) }

  /** Ya está grabado: se quita de los pendientes. */
  function terminaBorrador() {
    clearTimeout(espera.current)
    const id = borradorRef.current
    if (id) quitaSinGrabar(id, sinGrabar.find(x => x.id === id))
    ponBorrador(null)
  }

  const abreSinGrabar = useCallback((m: SinGrabar) => {
    clearTimeout(espera.current)
    ponBorrador(m.id)
    setTexto(m.texto); setHecho(''); setCargado(null); setError(''); setRespuesta(null); setFichero(null)
    if (m.fichero) {
      leeJustificante(m.fichero.url)
        .then(j => { if (j && borradorRef.current === m.id) setFichero(new File([j.blob], j.nombre, { type: j.blob.type })) })
        .catch(() => { /* sin el papel: se dice en la ficha del cobro */ })
    }
  }, [ponBorrador])

  function descarta(m: SinGrabar) {
    const que = queHay(m.texto) || 'este mensaje'
    if (!confirm(`¿Descartar ${que} SIN GRABAR? El mensaje se quita y no se registra nada.`)) return
    anotaVolcado({ origen: 'correcciones', resumen: `Mensaje descartado sin grabar: ${que}`, texto: m.texto })
    quitaSinGrabar(m.id, m)
    if (borradorRef.current === m.id) { ponBorrador(null); setTexto(''); setFichero(null) }
  }

  // Al abrir la pantalla, lo último que quedó sin grabar vuelve a la caja.
  const repuesto = useRef(false)
  useEffect(() => {
    if (cargandoSinGrabar || repuesto.current) return
    repuesto.current = true
    if (borradorRef.current || texto) return
    const ultimo = [...sinGrabar].sort((a, b) => b.at.localeCompare(a.at))[0]
    if (ultimo) abreSinGrabar(ultimo)
  }, [cargandoSinGrabar, sinGrabar, texto, abreSinGrabar])

  const nombreApt = (id: string | null) => apartments.find(a => a.id === id)?.name || id || '¿?'
  /**
   * El código de siempre, el de los conceptos del banco: «AL104», «ALP3». El
   * Arenal no lleva «AL» (no es de Alayón: lo lleva SOC), va por su nombre.
   */
  const cod = (id: string | null) => !id ? '¿?' : /^\d+$/.test(id) || id === 'P3' ? `AL${id}` : nombreApt(id)
  /** «2026-11-13» → «13/11». */
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
  const cuenta = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

  // Cuatro formatos distintos, y se distinguen solos. La anulación se mira
  // antes que nada: trae fechas y vivienda igual que un alta, y leerla como un
  // alta daría de alta otra vez la reserva que se acaba de caer.
  /**
   * «106 350 efectivo» (Luis, 11/12/2026): un cobro en efectivo escrito a mano,
   * desde el móvil. Va lo primero: lo escrito es corto y dice «efectivo», y
   * leído como otra cosa saldría un justificante o una reserva a medias.
   */
  const efectivo = useMemo(() => analizaEfectivo(texto), [texto])
  const anulaciones = useMemo(() => (efectivo ? [] : analizaAnulaciones(texto)), [texto, efectivo])
  const hayAnulacion = anulaciones.length > 0
  /**
   * «El cliente del 105 prolonga estancia hasta el 15/12/26» (Luis, 03/12/2026).
   * Va antes que el alta: trae apartamento y fecha, y leído como alta saldría
   * una reserva a medias.
   */
  const prolonga = useMemo(() => (hayAnulacion || efectivo ? null : analizaProlongacion(texto)), [texto, hayAnulacion, efectivo])
  const aProlongar = useMemo(() => (prolonga ? reservaQueSeProlonga(prolonga, reservations) : null), [prolonga, reservations])
  const calculoProlonga = useMemo(
    () => (prolonga?.hasta && aProlongar && aProlongar.checkOut < prolonga.hasta
      ? calculaProlongacion(aProlongar, prolonga.hasta, prices, offerPrices) : null),
    [prolonga, aProlongar, prices, offerPrices],
  )
  /** Otra reserva del mismo piso en las noches nuevas: no se puede alargar. */
  const pisaProlonga = calculoProlonga && aProlongar ? reservations.find(x => x.id !== aProlongar.id
    && x.apartmentId === aProlongar.apartmentId && x.status !== 'cancelada'
    && x.checkIn < calculoProlonga.hasta && x.checkOut > calculoProlonga.desde) : undefined
  const cobro = useMemo(() => (hayAnulacion || prolonga || efectivo ? null : analizaCobro(texto)), [texto, hayAnulacion, prolonga, efectivo])
  /**
   * El nº de asiento del cobro: el concepto del recibo, salvo que se corrija a
   * mano. Lo tecleado va atado al texto en el que se escribió, así que al
   * soltar otro recibo vuelve a salir el concepto de ese.
   */
  const [asientoMano, setAsientoMano] = useState<{ texto: string; valor: string } | null>(null)
  const asiento = (asientoMano?.texto === texto ? asientoMano.valor : cobro?.asiento ?? '').trim()
  const airbnb = useMemo(() => (hayAnulacion || prolonga || cobro || efectivo ? null : analizaAirbnb(texto)), [texto, cobro, hayAnulacion, prolonga, efectivo])
  /**
   * La captura de una estancia ya pasada («Viajeros anteriores… Total por 9
   * noches») no trae fechas: se busca la reserva de ese piso por el nombre del
   * huésped que sale en el texto y las noches. Solo si hay una y nada más.
   */
  const airbnbConFechas = useMemo(() => {
    if (!airbnb || airbnb.checkIn || !airbnb.apartmentId || !airbnb.nights) return airbnb
    const t = texto.toLowerCase()
    const posibles = reservations.filter(r => {
      const nombre = (r.guestName ?? '').trim().split(/[\s(]/)[0].toLowerCase()
      return r.apartmentId === airbnb.apartmentId && r.status !== 'cancelada'
        && r.nights === airbnb.nights && nombre.length >= 3 && t.includes(nombre)
    })
    if (posibles.length !== 1) return airbnb
    const r = posibles[0]
    return { ...airbnb, checkIn: r.checkIn, checkOut: r.checkOut, problema: '',
      guestName: airbnb.guestName || (r.guestName ?? '') }
  }, [airbnb, texto, reservations])
  const lineas = useMemo(
    () => (hayAnulacion || prolonga || cobro || efectivo ? [] : airbnbConFechas ? [airbnbConFechas] : analizaPegado(texto)),
    [texto, cobro, airbnbConFechas, hayAnulacion, prolonga, efectivo],
  )

  /**
   * Las estancias a las que puede ir el efectivo: las de ese piso cerca de la
   * fecha (dos meses antes, tres después). Se propone la única cuyo pendiente
   * salda justo lo pagado; si no, la que está en curso ese día; si no hay
   * ninguna, o hay dos, se elige a mano.
   */
  const [elegidaEf, setElegidaEf] = useState<{ texto: string; id: string } | null>(null)
  const [fotoEf, setFotoEf] = useState<File | null>(null)
  const [asientoEfMano, setAsientoEfMano] = useState<{ texto: string; valor: string } | null>(null)
  const candidatasEf = useMemo(() => {
    if (!efectivo?.apartmentId) return []
    const d = efectivo.paymentDate
    const desde = addDays(d, -60), hasta = addDays(d, 90)
    // Y las antiguas que aún deben algo (Luis, 11/12/2026: el efectivo del 104 de
    // septiembre se cobró en diciembre y no salía en la lista).
    const debe = (r: Reservation) => (Number(r.total) || 0)
      - payments.filter(p => p.reservationId === r.id && p.received).reduce((s, p) => s + p.amount, 0) > 0.01
    return reservations
      .filter(r => r.apartmentId === efectivo.apartmentId && r.status !== 'cancelada'
        && r.checkIn <= hasta && (r.checkOut >= desde || (r.checkOut >= `${d.slice(0, 4)}-01-01` && debe(r))))
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
  }, [efectivo, reservations, payments])
  const reservaEf = useMemo((): Reservation | null => {
    if (!efectivo) return null
    if (elegidaEf?.texto === texto) return candidatasEf.find(r => r.id === elegidaEf.id) ?? null
    // Si lo pagado salda justo lo que debe una sola estancia, es esa (Luis,
    // 15/12/2026: «104 297 efectivo» preguntaba entre la de 297 € y una que
    // debía un céntimo). Manda sobre la que está en curso ese día.
    if (efectivo.amount) {
      const saldan = candidatasEf.filter(r => cuentaEfectivo(r, efectivo.amount!, efectivo.paymentDate, payments).cuadra)
      if (saldan.length === 1) return saldan[0]
    }
    const d = efectivo.paymentDate
    const enCurso = candidatasEf.filter(r => r.checkIn <= d && d < r.checkOut)
    return enCurso.length === 1 ? enCurso[0] : null
  }, [efectivo, elegidaEf, texto, candidatasEf, payments])
  const asientoEf = (asientoEfMano?.texto === texto ? asientoEfMano.valor
    : efectivo ? asientoDeFecha(efectivo.paymentDate) : '').trim()
  /** El mismo efectivo ya anotado: misma estancia, importe y día. */
  const efectivoExistente = reservaEf && efectivo?.amount ? payments.find(p => p.received
    && p.reservationId === reservaEf.id && p.paymentDate === efectivo.paymentDate
    && Math.abs(p.amount - efectivo.amount!) < 0.01) ?? null : null

  /**
   * El efectivo lleva un 10 % de descuento (Luis, 11/12/2026): el mismo de la
   * casilla «Pago en efectivo (−10 %)» de la reserva, sobre el precio sin la
   * limpieza (`calcTotal`). Si la reserva aún no lo tiene, al anotar el efectivo
   * se le pone y su importe baja; así Reclamaciones y el Fondo lo cuentan igual.
   * Con precio pactado no se toca: ese importe se dijo a propósito.
   */
  const cuentaEf = useMemo(
    () => (reservaEf && efectivo?.amount ? cuentaEfectivo(reservaEf, efectivo.amount, efectivo.paymentDate, payments) : null),
    [reservaEf, efectivo, payments])

  /** Cuál de las candidatas se anula en cada aviso, cuando hay varias. */
  const [elegidas, setElegidas] = useState<Record<string, string>>({})

  /** Cada anulación leída, con las reservas que pueden ser y la elegida. */
  const porAnular = useMemo(() => anulaciones.map((a, i) => {
    const candidatas = candidatasDeAnulacion(a, reservations)
    const clave = `${i}|${a.apartmentId}|${a.checkIn}`
    const elegida = candidatas.find(r => r.id === elegidas[clave])
      ?? (candidatas.length === 1 ? candidatas[0] : null)
    return { a, clave, candidatas, elegida }
  }), [anulaciones, reservations, elegidas])

  const aAnular = porAnular.filter(x => x.elegida)

  /** Reservas listas para crear, con su precio calculado y sus avisos. */
  const propuestas = useMemo(() => lineas.map(l => {
    if (l.problema || !l.apartmentId || !l.checkIn || !l.checkOut) return { linea: l, total: 0, aviso: l.problema }
    // El Arenal no tiene tarifa publicada: su importe es el neto que paga
    // Airbnb, y se pone al unirle el cobro (Luis, 01/12/2026). Antes cogía la
    // tabla de Precios de su tipo y salían 765 € que no eran de nadie.
    const deFuera = PRECIO_DE_FUERA.includes(l.apartmentId)
    const tarifa = deFuera ? null : buscaTarifa(prices, l.apartmentId, l.checkIn, l.nights, offerPrices)
    // El Arenal va sin limpieza: la cobra Airbnb y se la queda la gestora.
    const limpieza = limpiezaDe(l.apartmentId, tarifa ? Number(tarifa.entry.cleaningFee) || 40 : 40, today())
    const choca = reservations.find(r =>
      r.apartmentId === l.apartmentId && r.status !== 'cancelada' &&
      r.checkIn < l.checkOut! && l.checkIn! < r.checkOut)
    // La misma reserva otra vez (mismo piso, misma entrada y salida): no se crea
    // y se enseña la que ya hay (Luis, 08/11/2026: «¡¡¡YA EXISTE ESTE REGISTRO!!!»).
    const existe = reservations.find(r =>
      r.apartmentId === l.apartmentId && r.status !== 'cancelada' &&
      r.checkIn === l.checkIn && r.checkOut === l.checkOut)
    return {
      linea: l,
      existe,
      // En el Arenal, el importe de la captura de Airbnb (Luis, 01/12/2026).
      total: deFuera ? l.importe ?? 0 : tarifa ? calcTotal(tarifa.base, limpieza, 0) : 0,
      limpieza,
      base: deFuera ? l.importe ?? 0 : tarifa?.base ?? 0,
      aviso: [
        deFuera && l.importe ? `Importe de la captura de Airbnb: ${eur(l.importe)}`
          : deFuera ? 'El Arenal no tiene tarifa y el aviso no trae importe: se crea sin importe'
          : !tarifa ? 'No hay precios cargados para esas fechas: se creará sin importe' : '',
        choca && !existe ? `Ya hay una reserva del ${formatDate(choca.checkIn)} al ${formatDate(choca.checkOut)}` : '',
        l.nota ?? '',
        vaSinLimpieza(l.apartmentId) ? `${l.apartmentId === 'P3' ? 'El Piso 3' : 'El Arenal'} va sin limpieza: no se le suman los 40 €` : '',
        // Airbnb nunca manda el precio, así que conviene decir de dónde sale.
        l.origen === 'airbnb' && tarifa ? 'El aviso de Airbnb no trae importe: es el de la tarifa' : '',
      ].filter(Boolean).join('. '),
    }
  }), [lineas, prices, offerPrices, reservations])

  /** Reserva a la que le corresponde el cobro: misma vivienda y fechas que pisan. */
  const reservaDelCobro = useMemo((): Reservation | null => {
    if (!cobro?.apartmentId) return null
    const candidatas = reservations.filter(r => r.apartmentId === cobro.apartmentId && r.status !== 'cancelada')
    // Airbnb no se une a ninguna: se anota sin reserva y avisa en el
    // Dashboard hasta que se revise (lib/cobrosSinReserva.ts).
    if (cobro.deAirbnb) return null
    if (cobro.periodoIni && cobro.periodoFin) {
      const dentro = candidatas.filter(r => r.checkIn < cobro.periodoFin! && cobro.periodoIni! < r.checkOut)
      if (dentro.length) return dentro.sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]
    }
    if (cobro.paymentDate) {
      const futuras = candidatas.filter(r => r.checkOut >= cobro.paymentDate!)
      if (futuras.length) return futuras.sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]
    }
    return null
  }, [cobro, reservations])

  const validas = propuestas.filter(p => !p.linea.problema && !('existe' in p && p.existe))
  /** Las reservas pegadas que ya estaban cargadas: no se vuelven a crear. */
  const yaCargadas = propuestas.flatMap(p => ('existe' in p && p.existe ? [p.existe] : []))
  /** El importe de la captura de Airbnb para una reserva del Arenal que ya estaba. */
  const importeCaptura = (r: Reservation) => {
    const p = propuestas.find(x => 'existe' in x && x.existe?.id === r.id)
    return PRECIO_DE_FUERA.includes(r.apartmentId) ? p?.linea.importe : undefined
  }
  /** Pone a la reserva el importe de la captura, y al pendiente lo que falte. */
  function ponerImporte(r: Reservation, importe: number) {
    updateReservation(r.id, { total: importe, basePrice: importe })
    const pendiente = payments.find(p => p.reservationId === r.id && !p.received)
    const falta = Math.max(0, Math.round((importe - cobradoDe(r.id)) * 100) / 100)
    if (pendiente) updatePayment(pendiente.id, { amount: falta })
    anotaVolcado({
      origen: 'correcciones',
      resumen: `${nombreApt(r.apartmentId)} ${formatDate(r.checkIn)}: importe ${eur(r.total)} → ${eur(importe)} (captura de Airbnb)`,
      year: Number(r.checkIn.slice(0, 4)),
      reservas: 1,
    })
  }

  /**
   * El cobro que ya está anotado: mismo importe y misma fecha de pago en esa
   * reserva (o en ese piso, si vino del Excel sin reserva). Sin fecha no se
   * puede saber: dos mensualidades iguales son dos cobros distintos.
   */
  const cobroExistente = useMemo((): Payment | null => {
    if (!cobro?.paymentDate || !cobro.apartmentId) return null
    return payments.find(p => p.received && p.paymentDate === cobro.paymentDate
      && Math.abs(p.amount - cobro.amount) < 0.01
      && ((reservaDelCobro && p.reservationId === reservaDelCobro.id)
        || (!p.reservationId && p.apartmentId === cobro.apartmentId))) ?? null
  }, [cobro, payments, reservaDelCobro])

  /** La ficha del registro que ya existe, para verlo entero. */
  const [fichaDe, setFichaDe] = useState<Reservation | null>(null)
  const cobradoDe = (id: string) => payments.filter(p => p.reservationId === id && p.received).reduce((s, p) => s + p.amount, 0)

  /**
   * Trae de un toque lo que haya copiado.
   *
   * En el móvil, y sobre todo en el iPhone, pegar a mano es un acertijo: hay
   * que tocar el recuadro para poner el cursor y volver a tocar para que
   * salga «Pegar». Con esto es un botón. Safari pide permiso la primera vez,
   * y eso no se puede evitar: lo decide el navegador, no la aplicación.
   */
  async function pegaDelPortapapeles() {
    setError(''); setHecho('')
    try {
      const t = await navigator.clipboard.readText()
      if (!t.trim()) { setError('No hay nada copiado.'); return }
      sueltaBorrador(); setCargado(null); setRespuesta(null)
      setTexto(t); guardaBorrador(t, true)
      areaRef.current?.focus()
    } catch {
      setError('El navegador no ha dejado pegar. Toca dentro del recuadro, vuelve a tocar y elige «Pegar».')
    }
  }

  /**
   * Único camino para un fichero, venga del botón, de un arrastre o del
   * portapapeles. Dos cosas valen: el PDF de un justificante y la foto o
   * captura de un aviso de reserva. De las dos sale texto, y a partir de ahí
   * todo lo demás funciona igual que si se hubiera pegado a mano.
   */
  async function leeFichero(f: File) {
    setError(''); setHecho(''); setFichero(null)
    const esPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf'
    if (!esPdf && !esImagen(f)) {
      setError(`«${f.name}» no vale: tiene que ser un PDF o una foto.`)
      return
    }
    setLeyendo(esPdf ? 'pdf' : 'imagen')
    sueltaBorrador(); setCargado(null); setRespuesta(null)
    try {
      const t = esPdf ? await textoDePdf(f) : await textoDeImagen(f)
      setTexto(t)
      // El papel solo hace falta si es un cobro: es lo que se archiva.
      guardaBorrador(t, true, analizaCobro(t) ? f : null)
      // Se guarda el fichero, no solo lo que se ha leído de él: si resulta ser
      // un justificante, al anotar el cobro se sube y queda el papel.
      setFichero(f)
    } catch (e) {
      setError(e instanceof ErrorImagen
        ? e.message
        : esPdf
          ? 'No se ha podido leer el PDF. Prueba a copiar el texto y pegarlo aquí.'
          : 'No se ha podido leer la imagen. Prueba a copiar el texto y pegarlo aquí.')
    }
    setLeyendo(null)
  }

  function elegirFichero(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (f) leeFichero(f)
    e.target.value = ''   // así se puede volver a elegir el mismo fichero
  }

  /** Deja copiado el «RECIBIDAS LAS RESERVAS» para pegarlo en el grupo. */
  async function preparaRespuesta(rs: ReservaConforme[]) {
    const t = textoConforme(ordenadas(rs))
    // Si no se ha podido, sale el botón de copiar.
    setRespuesta({ texto: t, copiada: await copiarTexto(t) })
  }

  async function guardarReservas() {
    setGuardando(true); setError(''); setRespuesta(null)
    let n = 0
    const altas: { id: string; r: ReservaConforme }[] = []
    for (const p of validas) {
      const l = p.linea
      const res = addReservation({
        apartmentId: l.apartmentId!, guestName: l.guestName ?? '', guests: l.guests, checkIn: l.checkIn!, checkOut: l.checkOut!,
        nights: l.nights, stayType: tramoPorNoches(l.nights),
        channel: l.origen === 'airbnb' ? 'airbnb' : 'inmobiliaria',
        basePrice: p.base ?? 0, cleaningFee: p.limpieza ?? 0, discountPct: 0,
        total: p.total, status: 'confirmada',
        // La de la inmobiliaria pide su conformidad a la asesoría; la de Airbnb
        // (el Arenal) la gestiona SOC. Ver lib/conformidades.ts.
        ...(l.origen === 'airbnb' ? {} : { pideConformidad: true }),
        notes: `Alta desde ${l.origen === 'airbnb' ? 'el aviso de Airbnb' : 'el mensaje'}: ${l.texto}`,
      })
      addPayment({ reservationId: res.id, amount: p.total, received: false })
      altas.push({ id: res.id, r: { apartmentId: l.apartmentId!, checkIn: l.checkIn!, checkOut: l.checkOut! } })
      n++
    }
    if (n) {
      anotaVolcado({
        origen: validas.some(p => p.linea.origen === 'airbnb') ? 'pegado-airbnb' : 'pegado-whatsapp',
        resumen: validas
          .map(p => `${nombreApt(p.linea.apartmentId)} ${formatDate(p.linea.checkIn!)} a ${formatDate(p.linea.checkOut!)}`)
          .join(' · '),
        year: Number(validas[0].linea.checkIn!.slice(0, 4)),
        reservas: n, cobros: n,
        // Solo la línea de cada reserva, sin saludos: lo mismo que va a la reserva.
        texto: validas.map(p => p.linea.texto).join('\n'),
      })
    }
    // Se pregunta al servidor si de verdad están (Luis, 30/12/2026): sin eso ni
    // se quita el aviso rojo ni se le dice «conforme» a Reservas.
    const dentro = await grabadasDeVerdad(altas.map(a => a.id))
    const falta = altas.filter(a => !dentro.has(a.id))
    if (falta.length) {
      setGuardando(false)
      setError(`No he podido comprobar que ${falta.length === 1 ? 'haya quedado grabada' : 'hayan quedado grabadas'}: `
        + `${falta.map(a => nombreApt(a.r.apartmentId)).join(', ')}. Mira la conexión: el mensaje sigue en rojo y se quita solo cuando se confirme.`)
      return
    }
    const conProblema = propuestas.filter(p => p.linea.problema).map(p => p.linea.texto)
    const deMensaje = propuestas.length
    const pie = `${deMensaje} en el mensaje · ${n} ${n === 1 ? 'grabada' : 'grabadas'}`
      + (yaCargadas.length ? ` · ${yaCargadas.length} ya ${yaCargadas.length === 1 ? 'estaba' : 'estaban'}` : '')
    if (conProblema.length && borradorRef.current) {
      // Lo que no se ha podido leer se queda en rojo; lo grabado, no.
      cambiaSinGrabar(borradorRef.current, conProblema.join('\n'))
      sueltaBorrador()
    } else terminaBorrador()
    if (validas.some(p => p.linea.origen !== 'airbnb')) {
      await preparaRespuesta([...altas.map(a => a.r), ...yaCargadas])
    }
    setHecho(pie)
    setCargado({
      tipo: 'reserva', pie,
      aviso: conProblema.length ? `${cuenta(conProblema.length, 'línea', 'líneas')} sin grabar: abajo, en rojo` : undefined,
      lineas: validas.map(({ linea: l }) =>
        `Apto. ${cod(l.apartmentId)}, del ${dm(l.checkIn!)} al ${dm(l.checkOut!)} (${cuenta(l.nights, 'noche', 'noches')}).`),
    })
    setTexto(''); setFichero(null); setGuardando(false)
  }

  /**
   * Alarga la reserva: misma reserva, nueva salida, el importe con la regla de
   * Luis (lib/prolongacion.ts) y lo pendiente de cobro al día. En el cuadre sale
   * «Estancia inicial» + «➕ Prolongación».
   */
  function prolongarReserva() {
    const r = aProlongar, c = calculoProlonga
    if (!r || !c || c.total === null || pisaProlonga) return
    setGuardando(true)
    updateReservation(r.id, cambiosDeSalida(r, c.hasta, c.total, usuarioActual() ?? undefined))
    ajustaPendiente(r.id, c.total, payments, addPayment, updatePayment)
    anotaVolcado({
      origen: 'prolongacion', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombreApt(r.apartmentId)} del ${formatDate(r.checkIn)}: prolonga la estancia, salida `
        + `${formatDate(r.checkOut)} → ${formatDate(c.hasta)} (+${c.noches} noches), importe ${eur(r.total)} → ${eur(c.total)}`,
      texto: prolonga?.texto,
    })
    const pie = '1 prolongación registrada'
    setHecho(pie)
    setCargado({
      tipo: 'prolongacion', pie,
      lineas: [`Apto. ${cod(r.apartmentId)}: sale el ${dm(c.hasta)} (+${cuenta(c.noches, 'noche', 'noches')}, +${eur(c.importe ?? 0)})`],
    })
    terminaBorrador(); setTexto(''); setFichero(null); setGuardando(false)
  }

  /**
   * Marca la reserva como anulada. **No borra nada**: la reserva se queda con
   * sus cobros y su historial, deja de ocupar el apartamento y sale del
   * planning. Lo que ya se hubiera cobrado se devuelve o no por otro lado;
   * eso no lo decide la aplicación.
   */
  function anularReservas() {
    if (!aAnular.length) return
    setGuardando(true)
    const hoy = formatDate(today())
    let cobrado = 0
    for (const { a, elegida } of aAnular) {
      const r = elegida!
      const sello = `Anulada el ${hoy}`
        + (a.codigo ? ` (reserva ${a.codigo})` : '')
        + ` desde el aviso: ${a.texto}`
      updateReservation(r.id, {
        status: 'cancelada',
        notes: [r.notes, sello].filter(Boolean).join(' · '),
      })
      cobrado += payments
        .filter(p => p.reservationId === r.id && p.received)
        .reduce((s, p) => s + p.amount, 0)
    }
    const detalle = aAnular
      .map(({ elegida }) => `${nombreApt(elegida!.apartmentId)} ${formatDate(elegida!.checkIn)} a ${formatDate(elegida!.checkOut)}`)
      .join(' · ')
    anotaVolcado({
      origen: 'anulacion',
      resumen: `${aAnular.length === 1 ? 'Reserva anulada' : `${aAnular.length} reservas anuladas`}: ${detalle}`,
      year: Number(aAnular[0].elegida!.checkIn.slice(0, 4)),
      reservas: aAnular.length,
      texto: aAnular.map(x => x.a.texto).join('\n'),
    })
    const pie = cuenta(aAnular.length, 'anulación registrada', 'anulaciones registradas')
    setHecho(pie)
    setCargado({
      tipo: 'anulada', pie,
      lineas: aAnular.map(({ elegida: r }) => `Reserva: ${cod(r!.apartmentId)} ${dm(r!.checkIn)}-${dm(r!.checkOut)}`),
      aviso: cobrado > 0 ? `Ojo: hay ${eur(cobrado)} ya cobrados, míralo` : undefined,
    })
    terminaBorrador(); setTexto(''); setFichero(null); setElegidas({}); setGuardando(false)
  }

  async function guardarCobro() {
    if (!cobro || (!reservaDelCobro && !cobro.deAirbnb)) return
    setGuardando(true)

    // El papel primero: si falla la subida, se dice y el cobro se anota igual.
    // Perder el documento es malo; perder también el cobro sería peor.
    let papel: { url: string; nombre: string } | null = null
    if (fichero) {
      try {
        const j = await subeJustificante(fichero, cobro.paymentDate || undefined)
        papel = { url: j.url, nombre: j.nombre }
      } catch (e) {
        setError(e instanceof ErrorJustificante ? e.message
          : 'No se ha podido guardar el justificante; el cobro sí se anota.')
      }
    }
    const conPapel = papel
      ? { justificanteUrl: papel.url, justificanteNombre: papel.nombre }
      : {}
    // Ningún cobro sin asiento (Luis, 01/12/2026): el concepto del recibo.
    const conAsiento = asiento ? { entryNumber: asiento } : {}
    // De Airbnb: al Arenal 2B, sin reserva y por revisar (Luis, 11/11/2026).
    if (cobro.deAirbnb || !reservaDelCobro) {
      addPayment({
        reservationId: '', apartmentId: cobro.apartmentId ?? undefined,
        mes: cobro.paymentDate?.slice(0, 7), amount: cobro.amount, received: true,
        paymentDate: cobro.paymentDate || undefined, paymentMethod: 'transferencia',
        sinRevisar: true, ...conPapel, ...conAsiento,
      })
      anotaVolcado({
        origen: 'justificante',
        resumen: `${eur(cobro.amount)} en ${nombreApt(cobro.apartmentId)}, sin reserva (por revisar)`,
        year: Number((cobro.paymentDate ?? new Date().toISOString()).slice(0, 4)),
        cobros: 1,
        ...conPapel,
      })
      setHecho('1 cobro registrado')
      setCargado({
        tipo: 'cobro', pie: '1 cobro registrado',
        lineas: [`${cod(cobro.apartmentId)}, sin reserva`],
        aviso: 'Sale en el Dashboard para revisarlo',
      })
      terminaBorrador(); setTexto(''); setFichero(null); setGuardando(false)
      return
    }
    // Si la reserva tiene un cobro pendiente, se aprovecha ese en vez de
    // añadir uno nuevo: si no, quedaría el pendiente por un lado y el cobrado
    // por otro, y la reserva parecería pagada de más.
    const pendiente = payments.find(p => p.reservationId === reservaDelCobro.id && !p.received)
    if (pendiente && Math.abs(pendiente.amount - cobro.amount) < 0.01) {
      updatePayment(pendiente.id, {
        received: true, paymentDate: cobro.paymentDate || undefined, paymentMethod: 'transferencia',
        ...conPapel, ...conAsiento,
      })
    } else {
      if (pendiente) updatePayment(pendiente.id, { amount: Math.max(0, pendiente.amount - cobro.amount) })
      addPayment({
        reservationId: reservaDelCobro.id, amount: cobro.amount, received: true,
        paymentDate: cobro.paymentDate || undefined, paymentMethod: 'transferencia',
        ...conPapel, ...conAsiento,
      })
    }
    anotaVolcado({
      origen: 'justificante',
      resumen: `${eur(cobro.amount)} en ${nombreApt(cobro.apartmentId)}, reserva del `
        + `${formatDate(reservaDelCobro.checkIn)} al ${formatDate(reservaDelCobro.checkOut)}`,
      year: Number((cobro.paymentDate ?? reservaDelCobro.checkIn).slice(0, 4)),
      cobros: 1,
      ...conPapel,
    })
    setHecho('1 cobro registrado')
    setCargado({
      tipo: 'cobro', pie: '1 cobro registrado',
      lineas: [`Reserva: ${cod(reservaDelCobro.apartmentId)} ${dm(reservaDelCobro.checkIn)}-${dm(reservaDelCobro.checkOut)}`],
    })
    terminaBorrador(); setTexto(''); setFichero(null); setGuardando(false)
  }

  /**
   * Anota el efectivo en la estancia elegida, igual que un justificante pero
   * con forma de pago «efectivo», la fecha escrita (o la de hoy) y el asiento
   * «11 dic 2026». La foto del recibo es opcional.
   */
  async function guardarEfectivo(destino: Destino | null = null) {
    if (!efectivo?.amount || !reservaEf || efectivoExistente) return
    setGuardando(true)
    const r = reservaEf, importe = efectivo.amount, fecha = efectivo.paymentDate
    let papel: { url: string; nombre: string } | null = null
    if (fotoEf) {
      try {
        const j = await subeJustificante(fotoEf, fecha)
        papel = { url: j.url, nombre: j.nombre }
      } catch (e) {
        setError(e instanceof ErrorJustificante ? e.message
          : 'No se ha podido guardar la foto del recibo; el cobro sí se anota.')
      }
    }
    const extra = {
      paymentDate: fecha, paymentMethod: 'efectivo' as const,
      ...(papel ? { justificanteUrl: papel.url, justificanteNombre: papel.nombre } : {}),
      ...(asientoEf ? { entryNumber: asientoEf } : {}),
    }
    const c = cuentaEf
    const cobro = addPayment({ reservationId: r.id, amount: importe, received: true, ...extra })
    // El 10 % por efectivo pasa a la reserva (la casilla «Pago en efectivo»), y
    // lo pendiente queda en lo que falte con el importe nuevo.
    const total = c?.aplica ? c.nuevoTotal : r.total
    const cambios: Partial<Reservation> = c?.aplica && c.rebaja > 0
      ? { total, descuentoEfectivo: Math.round(((Number(r.descuentoEfectivo) || 0) + c.rebaja) * 100) / 100 } : {}
    const dif = c && !c.cuadra ? c.diferencia : 0
    const motivo = `Efectivo del ${formatDate(fecha)}: ${eur(importe)}; `
      + `${dif < 0 ? `faltan ${eur(-dif)}` : `${eur(dif)} de más`}`
    if (destino === 'reclamar') {
      // Con nota en el cuadre, Reclamaciones la da ya por reclamable.
      cambios.notaCuadre = [r.notaCuadre?.trim(), `${motivo} (a reclamar)`].filter(Boolean).join(' · ')
    } else if (destino === 'fondo') {
      cambios.regularizada = { motivo: `${motivo} (al fondo)`, por: usuarioActual() ?? undefined, fecha: today() }
    }
    if (Object.keys(cambios).length) updateReservation(r.id, cambios)
    ajustaPendiente(r.id, total, [...payments, cobro], addPayment, updatePayment)
    anotaVolcado({
      origen: 'efectivo',
      resumen: `${eur(importe)} en efectivo en ${nombreApt(r.apartmentId)}, reserva del `
        + `${formatDate(r.checkIn)} al ${formatDate(r.checkOut)} (cobrado el ${formatDate(fecha)})`
        + (c?.aplica && c.rebaja > 0 ? `; −${DTO_EFECTIVO} % de lo pagado en efectivo (−${eur(c.rebaja)}): importe ${eur(r.total)} → ${eur(total)}` : '')
        + (destino === 'reclamar' ? `; ${motivo.split('; ')[1]}, a reclamar`
          : destino === 'fondo' ? `; ${motivo.split('; ')[1]}, al fondo de cuadre`
          : destino === 'cuenta' ? '; a cuenta' : ''),
      year: Number(fecha.slice(0, 4)),
      reservas: Object.keys(cambios).length ? 1 : undefined,
      cobros: 1,
      texto: efectivo.texto,
      ...(papel ? { justificanteUrl: papel.url, justificanteNombre: papel.nombre } : {}),
    })
    const pie = '1 cobro en efectivo registrado'
    setHecho(pie)
    setCargado({
      tipo: 'efectivo', pie,
      lineas: [`${cod(r.apartmentId)} ${dm(r.checkIn)}-${dm(r.checkOut)}: ${eur(importe)}`],
      aviso: destino === 'reclamar' ? `Faltan ${eur(-dif)}: sale en Reclamaciones`
        : destino === 'fondo' ? `${eur(Math.abs(dif))} al fondo de cuadre` : undefined,
    })
    terminaBorrador(); setTexto(''); setFotoEf(null); setGuardando(false)
  }

  // Lo pegado que ya estaba registrado no es un pendiente: se quita solo. Las
  // reservas, solo cuando el SERVIDOR confirma que están: sin conexión el
  // navegador las enseña como creadas aunque no hayan llegado a ningún sitio.
  const todasEstan = propuestas.length > 0 && yaCargadas.length === propuestas.length
  const idsPorConfirmar = !guardando && borrador && todasEstan ? yaCargadas.map(r => r.id).join(',') : ''
  const cobroYaEsta = !guardando && !!borrador && (!!cobroExistente || !!efectivoExistente)
  const alConfirmar = useRef(() => {})
  const guardado = useRef<SinGrabar | undefined>(undefined)
  useEffect(() => {
    guardado.current = sinGrabar.find(x => x.id === borrador)
    alConfirmar.current = () => {
      setError('')
      if (propuestas.some(p => p.linea.origen !== 'airbnb')) {
        setRespuesta({ texto: textoConforme(ordenadas(yaCargadas)), copiada: false })
      }
    }
  })
  useEffect(() => {
    if (!borrador || !cobroYaEsta) return
    quitaSinGrabar(borrador, guardado.current)
    ponBorrador(null)
  }, [cobroYaEsta, borrador, ponBorrador])
  useEffect(() => {
    if (!borrador || !idsPorConfirmar) return
    const ids = idsPorConfirmar.split(',')
    let vivo = true, mirando = false
    const mira = async () => {
      if (mirando) return
      mirando = true
      const dentro = await grabadasDeVerdad(ids)
      mirando = false
      if (!vivo || dentro.size < new Set(ids).size) return
      vivo = false
      quitaSinGrabar(borrador, guardado.current)
      ponBorrador(null)
      alConfirmar.current()
    }
    mira()
    const cada = setInterval(mira, 15000)
    window.addEventListener('online', mira)
    return () => { vivo = false; clearInterval(cada); window.removeEventListener('online', mira) }
  }, [idsPorConfirmar, borrador, ponBorrador])
  const enRojo = !!texto && !!borrador && !guardando
  const hayQueRevisar = hayAnulacion || !!prolonga || !!efectivo || !!cobro
  const grabaReservas = !hayQueRevisar && validas.length > 0
  const elBorrador = sinGrabar.find(x => x.id === borrador)
  const otros = sinGrabar.filter(x => x.id !== borrador)

  return (
    <div className="space-y-4">
        {/* Se puede escribir, pegar o soltar el PDF encima: las tres cosas
            acaban en el mismo sitio. Los manejadores van en el envoltorio para
            que valga soltar en cualquier punto, no solo sobre el recuadro. */}
        <div
          onDragOver={e => { e.preventDefault(); setArrastrando(true) }}
          onDragLeave={e => { e.preventDefault(); setArrastrando(false) }}
          onDrop={e => {
            e.preventDefault(); setArrastrando(false)
            const f = e.dataTransfer.files?.[0]
            if (f) leeFichero(f)
          }}
          className="relative"
        >
          <textarea
            ref={areaRef}
            value={texto}
            onChange={e => {
              const t = e.target.value
              setTexto(t); setHecho(''); setCargado(null); setError(''); setRespuesta(null)
              clearTimeout(espera.current)
              if (!t.trim()) { sueltaBorrador(); return }
              if (pegando.current) guardaBorrador(t, true)
              else espera.current = setTimeout(() => guardaBorrador(t, false), 800)
              pegando.current = false
            }}
            onPaste={e => {
              // Algunos gestores de correo y el propio móvil pegan el PDF como
              // fichero en vez de como texto.
              const f = [...e.clipboardData.files][0]
              if (f) { e.preventDefault(); leeFichero(f); return }
              pegando.current = true
              // Otro mensaje encima del que hay: el primero no se pisa, se queda
              // en rojo debajo. Un trozo corto es una corrección.
              const t = e.clipboardData.getData('text')
              if (texto.trim() && borradorRef.current && queHay(t)) {
                e.preventDefault(); pegando.current = false
                sueltaBorrador(); setTexto(t); setHecho(''); setCargado(null); setError(''); guardaBorrador(t, true)
              }
            }}
            // Con lo recién cargado dentro, la caja crece para que se vea entero.
            rows={Math.max(compacta ? 4 : 6, !texto && hecho && cargado
              ? Math.min(cargado.lineas.length, 6) + (cargado.lineas.length > 6 ? 1 : 0) + (cargado.aviso ? 1 : 0) + 3 : 0)}
            aria-label="Pega aquí el texto"
            // El ejemplo de lo que vale pegar, ahora al pasar el ratón: dentro de
            // la caja confundía, porque volvía a salir después de cargar algo.
            title={EJEMPLO}
            className={`w-full border rounded-lg px-3 py-2.5 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 ${
              arrastrando ? 'border-blue-500 bg-blue-50/60'
                : enRojo ? 'border-red-500 border-2 bg-red-50'
                : !texto && hecho ? COLOR_CARGADO[cargado?.tipo ?? 'reserva'].caja : 'border-slate-200'
            }`}
          />
          {/* Con la caja vacía, en el centro: qué hacer, o lo que se acaba de
              cargar. No deja pinchar: el clic llega a la caja de debajo. */}
          {!texto && !arrastrando && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3 pointer-events-none">
              {hecho ? (() => {
                const c = COLOR_CARGADO[cargado?.tipo ?? 'reserva']
                return (
                  <>
                    <p className={`flex items-center gap-1.5 text-lg font-bold ${c.titulo}`}>
                      <CheckCircle2 size={20} /> OK. {c.texto}
                    </p>
                    {/* Hasta seis líneas, que son las que crece la caja. */}
                    {cargado?.lineas.slice(0, 6).map((l, i) => (
                      <p key={i} className={`text-xs sm:text-sm font-semibold ${c.detalle}`}>{l}</p>
                    ))}
                    {cargado && cargado.lineas.length > 6 && (
                      <p className={`text-xs font-semibold ${c.detalle}`}>y {cargado.lineas.length - 6} más</p>
                    )}
                    <p className={`text-xs ${c.detalle}`}>{cargado?.pie ?? hecho}</p>
                    {cargado?.aviso && <p className="text-xs font-semibold text-red-700">{cargado.aviso}</p>}
                  </>
                )
              })() : (
                <>
                  <p className="text-xl sm:text-2xl font-semibold tracking-wide text-slate-400">PEGA AQUÍ EL TEXTO</p>
                  {/* Qué se puede pegar, con el color con que sale al cargarlo
                      (Luis, 10/11/2026). */}
                  <p className="mt-1 text-[15px] sm:text-xl font-bold sm:tracking-wide sm:whitespace-nowrap leading-snug">
                    <span className={COLOR_CARGADO.reserva.titulo}>RESERVAS</span>
                    <span className="text-slate-300"> · </span>
                    <span className={COLOR_CARGADO.cobro.titulo}>COBROS</span>
                    <span className="text-slate-300"> · </span>
                    <span className={COLOR_CARGADO.anulada.titulo}>ANULACIONES</span>
                    <span className="text-slate-300"> · </span>
                    <span className={COLOR_CARGADO.prolongacion.titulo}>PROLONGACIONES</span>
                  </p>
                  {/* En el móvil no hay «pasar el ratón»: el formato del efectivo, a la vista. */}
                  <p className="mt-1 text-xs sm:text-sm text-amber-700">💶 Efectivo: escribe «106 350 efectivo»</p>
                </>
              )}
            </div>
          )}
          {arrastrando && (
            <div className="absolute inset-0 rounded-lg bg-blue-50/90 border-2 border-dashed border-blue-400 flex items-center justify-center pointer-events-none">
              <p className="text-sm font-medium text-blue-700">Suelta aquí el PDF o la foto</p>
            </div>
          )}
        </div>

        {/* El botón de grabar, pegado al recuadro (Luis, 31/12/2026): debajo de
            la tabla, en el móvil había que bajar para verlo y se quedaban
            reservas sin grabar. */}
        {(enRojo || grabaReservas || hayQueRevisar) && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {enRojo && (
              <p className="flex items-center gap-2 text-sm font-bold text-red-700" role="status">
                <AlertTriangle size={16} className="shrink-0" />
                SIN GRABAR: {queHay(texto) || 'mensaje sin reconocer'}
              </p>
            )}
            {grabaReservas && (
              <button onClick={guardarReservas} disabled={guardando}
                className="w-full sm:w-auto sm:ml-auto shrink-0 flex items-center justify-center gap-2 px-4 py-3 sm:py-2 text-base sm:text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold disabled:opacity-60">
                <ClipboardPaste size={16} />
                {guardando ? 'Grabando…' : `Grabar ${validas.length} ${validas.length === 1 ? 'reserva' : 'reservas'}`}
              </button>
            )}
            {/* Aquí hay datos que mirar antes: el botón lleva a ellos. */}
            {hayQueRevisar && (
              <button type="button" onClick={() => accionesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                className="sm:hidden w-full flex items-center justify-center gap-2 px-4 py-3 text-base bg-blue-600 text-white rounded-lg font-semibold">
                Revisar y grabar <ArrowDown size={16} />
              </button>
            )}
          </div>
        )}

        {respuesta && <RespuestaReservas {...respuesta} />}

        <div className="flex items-center gap-3 flex-wrap">
          {/* Solo si el navegador sabe leer el portapapeles: si no, el botón
              prometería algo que no puede cumplir. */}
          {typeof navigator !== 'undefined' && !!navigator.clipboard?.readText && (
            <button type="button" onClick={pegaDelPortapapeles}
              className="flex items-center gap-2 px-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white hover:border-blue-400 hover:text-blue-700 whitespace-nowrap">
              <Clipboard size={15} className="text-slate-400" />
              Pegar lo copiado
            </button>
          )}
          <label className="flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded-lg text-xs text-slate-600 cursor-pointer hover:border-blue-400 hover:bg-blue-50/40">
            <FileUp size={15} className="text-slate-400" />
            {leyendo === 'pdf' ? 'Leyendo el PDF…'
              : leyendo === 'imagen' ? 'Leyendo la foto…'
              : 'Elegir un PDF o una foto'}
            {/* «capture» hace que en el móvil salga directamente la cámara
                además del carrete, que es de donde vendrá la captura. */}
            <input type="file" accept=".pdf,image/*" className="hidden" onChange={elegirFichero} />
          </label>
          <span className="text-xs text-slate-400">o arrástralo sobre el recuadro</span>
          {texto && (
            enRojo ? (
              <button type="button" onClick={() => descarta(elBorrador ?? { id: borrador!, texto, at: '', by: '' })}
                className="ml-auto px-3 py-2 border border-red-300 rounded-lg text-xs font-medium text-red-700 bg-white hover:bg-red-50">
                Descartar
              </button>
            ) : (
              <button onClick={() => { sueltaBorrador(); setTexto(''); setHecho(''); setCargado(null); areaRef.current?.focus() }}
                className="text-xs text-slate-400 hover:text-slate-600 ml-auto">Limpiar</button>
            )
          )}
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex gap-2">
            <AlertTriangle className="text-red-600 shrink-0 mt-0.5" size={16} />
            <p className="text-sm text-red-800">{error}</p>
          </div>
        )}

        {/* ── Prolongación: el cliente se queda más días ── */}
        {prolonga && (
          <div className="border-2 border-sky-300 rounded-lg overflow-hidden">
            <div className="bg-sky-50 px-4 py-2 border-b border-sky-200">
              <p className="text-xs font-semibold text-sky-900">📅 Aviso de prolongación</p>
            </div>
            <div className="p-3 space-y-2 text-sm">
              {prolonga.problema ? (
                <p className="text-red-700">{prolonga.problema}</p>
              ) : !aProlongar ? (
                <p className="text-red-700">No hay ninguna reserva en {nombreApt(prolonga.apartmentId)} antes del {formatDate(prolonga.hasta!)}.</p>
              ) : aProlongar.checkOut >= prolonga.hasta! ? (
                <p className="text-amber-800">
                  La reserva de {nombreApt(aProlongar.apartmentId)} del {formatDate(aProlongar.checkIn)} ya sale el{' '}
                  {formatDate(aProlongar.checkOut)}: no hay nada que alargar.
                </p>
              ) : calculoProlonga && (
                <>
                  <p className="text-slate-800">
                    <b>{nombreApt(aProlongar.apartmentId)}</b>, reserva del {formatDate(aProlongar.checkIn)} al{' '}
                    {formatDate(aProlongar.checkOut)} ({aProlongar.nights} noches, {eur(aProlongar.total)})
                    {aProlongar.guestName ? ` · ${aProlongar.guestName}` : ''}
                  </p>
                  <p className="text-slate-800">Nueva salida: <b>{formatDate(calculoProlonga.hasta)}</b></p>
                  <DesgloseProlongacion c={calculoProlonga} antes={aProlongar.total} />
                  {(() => {
                    const cobrado = payments.filter(p => p.reservationId === aProlongar.id && p.received)
                      .reduce((s, p) => s + p.amount, 0)
                    return calculoProlonga.total !== null && (
                      <p className="text-slate-700">
                        Cobrado hasta hoy: <b className="text-blue-700">{eur(cobrado)}</b> · queda por cobrar:{' '}
                        <b>{eur(Math.max(0, calculoProlonga.total - cobrado))}</b>
                      </p>
                    )
                  })()}
                  {pisaProlonga && (
                    <p className="text-red-700">
                      ⛔ Se pisa con la reserva del {formatDate(pisaProlonga.checkIn)} al {formatDate(pisaProlonga.checkOut)}.
                    </p>
                  )}
                  {calculoProlonga.total === null && (
                    <p className="text-amber-800">Para poner el importe a mano, hazlo desde la ficha del cuadre: «📅 Prolongar o acortar la estancia».</p>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Avisos de anulación: uno por reserva que se cae ── */}
        {hayAnulacion && (
          <div className="border-2 border-amber-300 rounded-lg overflow-hidden">
            <div className="bg-amber-50 px-4 py-2 border-b border-amber-200 flex items-center gap-2">
              <Ban size={15} className="text-amber-700 shrink-0" />
              <p className="text-xs font-semibold text-amber-900">
                {porAnular.length === 1 ? 'Aviso de anulación' : `${porAnular.length} anulaciones`}
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {porAnular.map(({ a, clave, candidatas, elegida }) => (
                <BloqueAnulacion
                  key={clave} a={a} candidatas={candidatas} elegida={elegida} nombreApt={nombreApt}
                  onElegir={id => setElegidas(e => ({ ...e, [clave]: id }))}
                />
              ))}
            </div>
          </div>
        )}

        {/* ── Lo pegado ya estaba cargado ── */}
        {!guardando && !(enRojo && error && todasEstan) && (yaCargadas.length > 0 || cobroExistente) && (
          <div className="border-2 border-red-400 bg-red-50 rounded-lg p-3 space-y-2" translate="no">
            <p className="text-center text-base font-bold text-red-700">¡¡¡YA EXISTE ESTE REGISTRO!!!</p>
            {cobroExistente && (() => {
              const r = reservations.find(x => x.id === cobroExistente.reservationId)
              return (
                <div className="bg-white border border-red-200 rounded-lg p-3 text-sm flex flex-wrap items-center justify-between gap-2">
                  <p className="text-slate-700">
                    <b>Cobro de {eur(cobroExistente.amount)}</b> del {formatDate(cobroExistente.paymentDate!)}
                    {' · '}{nombreApt(cobroExistente.apartmentId ?? r?.apartmentId ?? null)}
                    {r && <> · reserva del {formatDate(r.checkIn)} al {formatDate(r.checkOut)}</>}
                    {cobroExistente.entryNumber && <> · asiento {cobroExistente.entryNumber}</>}
                  </p>
                  {r && (
                    <button type="button" onClick={() => setFichaDe(r)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 text-red-800 hover:bg-red-100">
                      Ver su ficha
                    </button>
                  )}
                </div>
              )
            })()}
            {yaCargadas.map(r => (
              <div key={r.id} className="bg-white border border-red-200 rounded-lg p-3 text-sm flex flex-wrap items-center justify-between gap-2">
                <p className="text-slate-700">
                  <b>{nombreApt(r.apartmentId)}</b> · del {formatDate(r.checkIn)} al {formatDate(r.checkOut)} · {r.nights} noches
                  {' · '}importe {eur(r.total)} · cobrado {eur(cobradoDe(r.id))}
                </p>
                {(() => {
                  const imp = importeCaptura(r)
                  return imp != null && Math.abs(imp - r.total) >= 0.01 && (
                    <button type="button" onClick={() => ponerImporte(r, imp)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                      Poner el importe de Airbnb: {eur(imp)}
                    </button>
                  )
                })()}
                <button type="button" onClick={() => setFichaDe(r)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 text-red-800 hover:bg-red-100">
                  Ver su ficha
                </button>
              </div>
            ))}
          </div>
        )}
        {fichaDe && <FichaCuadre reserva={fichaDe} onClose={() => setFichaDe(null)} />}

        {/* ── Un cobro en efectivo escrito a mano ── */}
        {efectivo && (
          <div className="border-2 border-amber-300 rounded-lg overflow-hidden">
            <div className="bg-amber-50 px-4 py-2 border-b border-amber-200">
              <p className="text-xs font-semibold text-amber-800">💶 Cobro en efectivo</p>
            </div>
            <div className="p-4 space-y-1.5 text-sm" translate="no">
              {efectivo.problema ? (
                <p className="text-sm font-medium text-amber-800">{efectivo.problema}</p>
              ) : (
                <>
                  <p className="flex justify-between">
                    <span className="text-slate-500">Importe</span>
                    <span className="font-bold text-amber-700">{eur(efectivo.amount!)}</span>
                  </p>
                  <p className="flex justify-between">
                    <span className="text-slate-500">Apartamento</span>
                    <span className="text-slate-800">{nombreApt(efectivo.apartmentId)}</span>
                  </p>
                  <p className="flex justify-between gap-4">
                    <span className="text-slate-500 shrink-0">Fecha del cobro</span>
                    <span className="text-slate-800 text-right">
                      {formatDate(efectivo.paymentDate)}
                      {efectivo.fechaDeHoy && <span className="block text-xs text-slate-400">hoy · si no, escríbela detrás: «… efectivo 05/12»</span>}
                    </span>
                  </p>
                  <label className="flex justify-between items-center gap-2">
                    <span className="text-slate-500 shrink-0">Estancia</span>
                    <select
                      value={reservaEf?.id ?? ''}
                      onChange={e => setElegidaEf({ texto, id: e.target.value })}
                      className={`w-80 max-w-[78%] border rounded px-1 sm:px-2 py-1 text-sm ${
                        reservaEf ? 'border-slate-200 text-slate-800' : 'border-amber-400 bg-amber-50'}`}
                    >
                      <option value="">{candidatasEf.length ? '— elige la estancia —' : 'no hay estancias cerca de esa fecha'}</option>
                      {candidatasEf.map(r => (
                        <option key={r.id} value={r.id}>
                          {formatDate(r.checkIn)} – {formatDate(r.checkOut)}{r.guestName ? ` · ${r.guestName}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {reservaEf && cuentaEf && (() => {
                    const c = cuentaEf
                    return (
                      <div className="flex justify-between gap-4 text-xs">
                        <span className="text-slate-500 shrink-0">Esa estancia</span>
                        <span className="text-right text-slate-600">
                          {c.aplica ? (
                            <>importe {eur(reservaEf.total)} → <b>{eur(c.nuevoTotal)}</b> (−{eur(c.rebaja)}: −{DTO_EFECTIVO} % de lo pagado en efectivo)</>
                          ) : (
                            <>importe {eur(reservaEf.total)}{c.yaTiene ? ` (ya con el −${DTO_EFECTIVO} %)` : ''}</>
                          )}
                          <span className="block">cobrado {eur(c.cobrado)} · falta <b>{eur(Math.max(0, c.falta))}</b></span>
                          {c.pactado && <span className="block text-amber-700">precio pactado: no se le aplica el −{DTO_EFECTIVO} %</span>}
                          {c.sinPrecio && <span className="block text-amber-700">sin precio en la reserva: no se puede aplicar el −{DTO_EFECTIVO} %</span>}
                        </span>
                      </div>
                    )
                  })()}
                  <label className="flex justify-between items-center gap-4">
                    <span className="text-slate-500 shrink-0">Nº asiento</span>
                    <input
                      value={asientoEfMano?.texto === texto ? asientoEfMano.valor : asientoDeFecha(efectivo.paymentDate)}
                      onChange={e => setAsientoEfMano({ texto, valor: e.target.value })}
                      className={`w-48 max-w-[60%] border rounded px-2 py-1 text-sm text-right ${
                        asientoEf ? 'border-slate-200 text-slate-800' : 'border-amber-400 bg-amber-50'}`}
                    />
                  </label>
                  <div className="flex justify-between items-center gap-4">
                    <span className="text-slate-500 shrink-0">Recibo</span>
                    {fotoEf ? (
                      <span className="text-emerald-700 text-xs text-right">
                        se guardará <b>{fotoEf.name}</b> ({tamanoLegible(fotoEf.size)})
                        <button type="button" onClick={() => setFotoEf(null)} className="ml-2 text-slate-400 hover:text-slate-600">quitar</button>
                      </span>
                    ) : (
                      <label className="flex items-center gap-1.5 px-2.5 py-1 border border-dashed border-slate-300 rounded text-xs text-slate-600 cursor-pointer hover:border-amber-400">
                        📷 Foto del recibo (opcional)
                        <input type="file" accept="image/*,.pdf" className="hidden"
                          onChange={e => { const f = e.target.files?.[0]; if (f) setFotoEf(f); e.target.value = '' }} />
                      </label>
                    )}
                  </div>
                  <div className="pt-2 mt-1 border-t border-slate-100">
                    {efectivoExistente ? (
                      <p className="text-sm font-medium text-red-700">
                        No se anota: ya hay un cobro de {eur(efectivoExistente.amount)} ese día en esa estancia.
                      </p>
                    ) : reservaEf ? (
                      <>
                        <p className="text-sm text-slate-700">
                          Se anotará <b>en efectivo</b> en la reserva del <b>{formatDate(reservaEf.checkIn)}</b> al{' '}
                          <b>{formatDate(reservaEf.checkOut)}</b>.
                        </p>
                        {cuentaEf && (cuentaEf.cuadra ? (
                          <p className="mt-1 text-sm font-semibold text-emerald-700">✅ Cuadra: con esto la estancia queda pagada.</p>
                        ) : cuentaEf.diferencia < 0 ? (
                          <p className="mt-1 text-sm font-semibold text-red-700">
                            No cuadra: faltan {eur(-cuentaEf.diferencia)} para pagar la estancia.
                            {cuentaEf.enCurso && <span className="block font-normal text-slate-600">Si es un pago a cuenta, anótalo «a cuenta».</span>}
                          </p>
                        ) : (
                          <p className="mt-1 text-sm font-semibold text-red-700">
                            No cuadra: son {eur(cuentaEf.diferencia)} más de lo que falta.
                          </p>
                        ))}
                      </>
                    ) : (
                      <p className="text-sm text-amber-800">Elige a qué estancia va.</p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Un justificante de transferencia ── */}
        {cobro && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2 border-b border-slate-200">
              <p className="text-xs font-semibold text-slate-700">Cobro detectado</p>
            </div>
            <div className="p-4 space-y-1.5 text-sm" translate="no">
              <p className="flex justify-between">
                <span className="text-slate-500">Importe</span>
                <span className="font-bold text-blue-700">{eur(cobro.amount)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-slate-500">Apartamento</span>
                <span className="text-slate-800">{nombreApt(cobro.apartmentId)}</span>
              </p>
              <p className="flex justify-between">
                <span className="text-slate-500">Fecha del pago</span>
                {cobro.paymentDate
                  ? <span className="text-slate-800">{formatDate(cobro.paymentDate)}</span>
                  : <span className="font-semibold text-amber-700 text-right">No viene en el justificante: se guarda sin fecha</span>}
              </p>
              <p className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Concepto</span>
                <span className="text-slate-500 text-xs text-right">{cobro.concepto}</span>
              </p>
              {/* El asiento sale del concepto; si el recibo no lo trae, se
                  escribe aquí. Sin él se guarda igual, pero avisa el Dashboard. */}
              <label className="flex justify-between items-center gap-4">
                <span className="text-slate-500 shrink-0">Nº asiento</span>
                <input
                  value={asientoMano?.texto === texto ? asientoMano.valor : cobro.asiento ?? ''}
                  onChange={e => setAsientoMano({ texto, valor: e.target.value })}
                  placeholder="el concepto del recibo"
                  className={`w-48 max-w-[60%] border rounded px-2 py-1 text-sm text-right ${
                    asiento ? 'border-slate-200 text-slate-800' : 'border-amber-400 bg-amber-50'}`}
                />
              </label>
              {!asiento && (
                <p className="text-xs font-semibold text-amber-700 text-right">
                  Sin nº de asiento: saldrá en el Dashboard hasta que se ponga
                </p>
              )}
              {/* El papel que se va a archivar. Solo lo hay si el texto vino de
                  un fichero: lo pegado a mano no tiene documento detrás. */}
              <p className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Justificante</span>
                {fichero ? (
                  <span className="text-emerald-700 text-xs text-right">
                    se guardará <b>{fichero.name}</b> ({tamanoLegible(fichero.size)})
                  </span>
                ) : (
                  <span className="text-amber-700 text-xs text-right">
                    no hay documento: se anota solo la cifra
                  </span>
                )}
              </p>
              <div className="pt-2 mt-1 border-t border-slate-100">
                {cobroExistente ? (
                  <p className="text-sm font-medium text-red-700">No se anota: este cobro ya está cargado.</p>
                ) : cobro.deAirbnb ? (
                  <p className="text-sm text-slate-700">
                    Se anotará en el <b>Arenal 2B sin reserva</b>. Saldrá en el Dashboard hasta que lo revises.
                  </p>
                ) : reservaDelCobro ? (
                  <p className="text-sm text-slate-700">
                    Se anotará en la reserva del{' '}
                    <b>{formatDate(reservaDelCobro.checkIn)}</b> al{' '}
                    <b>{formatDate(reservaDelCobro.checkOut)}</b>.
                  </p>
                ) : (
                  <p className="text-sm text-amber-800">
                    {cobro.problema || 'No hay ninguna reserva de esas fechas: créala primero y vuelve a pegar el justificante.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── Un aviso de entradas ── */}
        {!cobro && propuestas.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            {/* En el móvil la tabla no cabe: que se pueda arrastrar, porque si
                solo se recorta el aviso de la fila se queda ilegible. */}
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[30rem]">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Apartamento</th>
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Entrada</th>
                  <th className="text-left py-2 px-3 font-medium text-slate-600">Salida</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Noches</th>
                  <th className="text-right py-2 px-3 font-medium text-slate-600">Precio</th>
                </tr>
              </thead>
              <tbody translate="no">
                {propuestas.map((p, i) => (
                  <Fila key={i} p={p} nombreApt={nombreApt} />
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        <div ref={accionesRef} className="flex flex-wrap justify-end gap-3 pt-1">
          {onClose && (
            <button onClick={onClose} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">
              Cerrar
            </button>
          )}
          {hayAnulacion ? (
            <button onClick={anularReservas} disabled={guardando || aAnular.length === 0}
              className="flex items-center gap-2 px-4 py-2 text-sm bg-amber-600 text-white rounded-lg hover:bg-amber-700 font-medium disabled:opacity-50">
              <Ban size={15} />
              {guardando ? 'Anulando…'
                : aAnular.length > 1 ? `Marcar ${aAnular.length} como anuladas`
                : 'Marcar como anulada'}
            </button>
          ) : prolonga ? (
            <button onClick={prolongarReserva}
              disabled={guardando || !calculoProlonga || calculoProlonga.total === null || !!pisaProlonga}
              className="px-4 py-2 text-sm bg-sky-600 text-white rounded-lg hover:bg-sky-700 font-medium disabled:opacity-50">
              {guardando ? 'Guardando…' : `Prolongar${calculoProlonga?.total != null ? ` · ${eur(calculoProlonga.total)}` : ''}`}
            </button>
          ) : efectivo ? (() => {
            const no = guardando || !!efectivo.problema || !reservaEf || !!efectivoExistente
            const btn = 'px-4 py-2 text-sm rounded-lg font-medium disabled:opacity-50'
            const c = cuentaEf
            // Cuadra (o aún no se puede saber): un solo botón.
            if (!c || c.cuadra || no) {
              return (
                <button onClick={() => guardarEfectivo()} disabled={no}
                  className={`${btn} bg-amber-600 text-white hover:bg-amber-700`}>
                  {guardando ? 'Guardando…' : efectivo.amount ? `Anotar ${eur(efectivo.amount)} en efectivo` : 'Anotar el efectivo'}
                </button>
              )
            }
            // No cuadra (Luis, 11/12/2026): reclamar lo que falta o pasarlo al fondo.
            const dif = eur(Math.abs(c.diferencia))
            return (
              <>
                {c.diferencia < 0 && c.enCurso && (
                  <button onClick={() => guardarEfectivo('cuenta')} disabled={guardando}
                    className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-100`}>
                    Anotar a cuenta
                  </button>
                )}
                {c.diferencia < 0 ? (
                  <button onClick={() => guardarEfectivo('reclamar')} disabled={guardando}
                    className={`${btn} bg-red-600 text-white hover:bg-red-700`}>
                    Anotar y reclamar {dif}
                  </button>
                ) : (
                  <button onClick={() => guardarEfectivo('de-mas')} disabled={guardando}
                    className={`${btn} border border-slate-300 text-slate-700 hover:bg-slate-100`}>
                    Anotar (cobrado de más)
                  </button>
                )}
                <button onClick={() => guardarEfectivo('fondo')} disabled={guardando}
                  className={`${btn} bg-stone-600 text-white hover:bg-stone-700`}>
                  Anotar y pasar {dif} al fondo
                </button>
              </>
            )
          })() : cobro ? (
            <button onClick={guardarCobro} disabled={guardando || (!reservaDelCobro && !cobro.deAirbnb) || !!cobroExistente}
              className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium disabled:opacity-50">
              Anotar el cobro
            </button>
          ) : null}
        </div>

        {/* Los demás mensajes sin grabar, uno debajo de otro. */}
        <MensajesSinGrabar mensajes={otros} onAbrir={abreSinGrabar} onDescartar={descarta} />
    </div>
  )
}

/** Por apartamento y, dentro, por fecha de entrada. */
function ordenadas(rs: ReservaConforme[]): ReservaConforme[] {
  return [...rs].sort((a, b) => a.apartmentId.localeCompare(b.apartmentId, 'es', { numeric: true })
    || a.checkIn.localeCompare(b.checkIn))
}

/**
 * Un aviso de anulación: qué dice y qué reserva se va a marcar.
 *
 * Con una sola candidata va decidido; con varias hay que elegir, y hasta que
 * se elija esa anulación no cuenta. Nunca se marca nada sin enseñarlo antes.
 */
function BloqueAnulacion({ a, candidatas, elegida, nombreApt, onElegir }: {
  a: AnulacionPegada
  candidatas: Reservation[]
  elegida: Reservation | null
  nombreApt: (id: string | null) => string
  onElegir: (id: string) => void
}) {
  return (
    <div className="p-4 space-y-1.5 text-sm" translate="no">
      <p className="flex justify-between">
        <span className="text-slate-500">Apartamento</span>
        <span className="text-slate-800">{nombreApt(a.apartmentId)}</span>
      </p>
      <p className="flex justify-between">
        <span className="text-slate-500">Fechas del aviso</span>
        <span className="text-slate-800">
          {a.checkIn ? formatDate(a.checkIn) : '—'} → {a.checkOut ? formatDate(a.checkOut) : '—'}
        </span>
      </p>
      {(a.guestName || a.codigo) && (
        <p className="flex justify-between">
          <span className="text-slate-500">Reserva</span>
          <span className="text-slate-800">{[a.guestName, a.codigo].filter(Boolean).join(' · ')}</span>
        </p>
      )}
      {a.nota && <p className="text-xs text-amber-800">{a.nota}</p>}

      <div className="pt-2 mt-1 border-t border-slate-100">
        {a.problema ? (
          <p className="text-sm text-red-800">{a.problema}</p>
        ) : candidatas.length === 0 ? (
          <p className="text-sm text-amber-800">
            No hay ninguna reserva de esas fechas sin anular en {nombreApt(a.apartmentId)}.
            Puede que ya estuviera anulada.
          </p>
        ) : candidatas.length === 1 ? (
          <p className="text-sm text-slate-700">
            Se marcará como anulada la reserva del{' '}
            <b>{formatDate(candidatas[0].checkIn)}</b> al{' '}
            <b>{formatDate(candidatas[0].checkOut)}</b>
            {candidatas[0].guestName ? <> de <b>{candidatas[0].guestName}</b></> : null}.
            No se borra: se queda con sus cobros y su historial.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-700 mb-2">
              Hay {candidatas.length} reservas que pueden ser. Elige cuál:
            </p>
            <div className="space-y-1.5">
              {candidatas.map(r => (
                <label key={r.id}
                  className={`flex items-center gap-2 text-sm border rounded-lg px-3 py-2 cursor-pointer ${
                    elegida?.id === r.id ? 'border-amber-400 bg-amber-50' : 'border-slate-200 hover:bg-slate-50'
                  }`}>
                  <input type="radio" name={`anular-${a.apartmentId}-${a.checkIn}`}
                    checked={elegida?.id === r.id} onChange={() => onElegir(r.id)} />
                  <span>
                    {formatDate(r.checkIn)} → {formatDate(r.checkOut)} · {r.nights}-N
                    {r.guestName ? ` · ${r.guestName}` : ''}
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

interface Propuesta {
  linea: LineaPegada
  total: number
  aviso: string
}

function Fila({ p, nombreApt }: { p: Propuesta; nombreApt: (id: string | null) => string }) {
  const { linea: l } = p
  const malo = !!l.problema
  return (
    <>
      <tr className={`border-b border-slate-100 ${malo ? 'bg-red-50/60' : ''}`}>
        <td className="py-2 px-3 font-medium text-slate-700">
          {nombreApt(l.apartmentId)}
          {(l.guestName || l.guests) && (
            <span className="block text-xs font-normal text-slate-500">
              {[l.guestName, l.guests ? `${l.guests} personas` : ''].filter(Boolean).join(' · ')}
            </span>
          )}
          {l.origen === 'airbnb' && (
            <span className="inline-block mt-0.5 text-[10px] font-medium text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded">Airbnb</span>
          )}
        </td>
        <td className="py-2 px-3 text-slate-600">{l.checkIn ? formatDate(l.checkIn) : '—'}</td>
        <td className="py-2 px-3 text-slate-600">{l.checkOut ? formatDate(l.checkOut) : '—'}</td>
        <td className="py-2 px-3 text-right text-slate-600">{l.nights || '—'}</td>
        <td className="py-2 px-3 text-right font-semibold text-slate-800">{p.total ? eur(p.total) : '—'}</td>
      </tr>
      {p.aviso && (
        <tr className={malo ? 'bg-red-50/60' : 'bg-amber-50/60'}>
          <td colSpan={5} className={`py-1.5 px-3 text-xs ${malo ? 'text-red-800' : 'text-amber-800'}`}>
            {/* En el móvil la tabla se desliza de lado: el aviso se queda a la
                vista y parte renglones en el ancho de la pantalla, para que se
                lea entero sin deslizar (30/11/2026, se cortaba el motivo). */}
            <div className="sticky left-3 max-w-[calc(100vw-6rem)] md:max-w-none">
              {malo ? `${p.aviso} — «${l.texto}»` : `Ojo: ${p.aviso}`}
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
