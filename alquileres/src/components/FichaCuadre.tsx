import { useEffect, useRef, useState } from 'react'
import { toBlob } from 'html-to-image'
import { Printer, Mail, Pencil, ListFilter, MessageCircle, Copy, Check } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../contexts/DataContext'
import { useCuadreEstancia, rutaDeTarifa } from '../lib/cuadreEstancia'
import { cuentaPorPartes } from '../lib/priceCalc'
import { usuarioActual } from '../lib/auth'
import { formatDate, formatDateMes, today } from '../lib/dateUtils'
import { num } from '../lib/formato'
import { useRecordado } from '../lib/recordado'
import { copiarConFormato, htmlConEstilos } from '../lib/copiarConFormato'
import { ajustaPendiente } from '../lib/pendiente'
import { cobradoDeReserva } from '../lib/anuladas'
import { reclamaciones } from '../lib/reclamaciones'
import Modal from './ui/Modal'
import CuadroEstancia from './CuadroEstancia'
import Operativa from './Operativa'
import CobroDeOtraReserva from './CobroDeOtraReserva'
import AjustesEstancia from './AjustesEstancia'
import TarifaParaEnviar from './TarifaParaEnviar'
import { APT_TYPE_LABELS } from '../lib/priceCalc'
import { OPERATIVA_FICHA } from '../lib/operativas'
import type { Reservation } from '../types'

/**
 * La ficha de cuadre de una estancia: de dónde sale su importe y cómo se ha
 * ido cobrando, mes a mes.
 *
 * Lo pidió el propietario el 02/11/2026 con una hoja de Excel hecha a mano y
 * una nota arriba: «todo el cuadro se rellena automático». Son tres cosas que
 * pedía juntas:
 *
 *  · Poder **llegar a la reserva** desde los avisos de arriba de Cobros («falta
 *    por cobrar de estancias ya terminadas», «cobrado de más»): pinchar y ver
 *    todo el proceso del cobro, no quedarse con la cifra suelta.
 *  · Ver la **operativa**: la tarifa dividida entre los días del tramo,
 *    multiplicada por las noches, más los cargos. Tal cual se escribe a mano.
 *  · Que el cuadro se pueda **imprimir o mandar a la agencia** como recibo de
 *    cuadre y conformidad.
 *
 * Una estancia sin cobros repartidos por meses enseña el mismo cuadro sin las
 * líneas vacías (lo pidió así: «no las líneas que no contengan importes»).
 *
 * Las cuentas viven en `lib/cuadreEstancia.ts` y el cuadro en `CuadroEstancia`,
 * que comparte con el recuadro que sale al pasar el ratón por la tabla de Cobros.
 */

const dec = (n: number) => num(n, 2)

/** El mensaje de la conformidad, mientras no se escriba otro (texto de Luis, 08/11/2026, pulido). */
const MENSAJE_CONFORMIDAD = 'Les rogamos que revisen la reserva adjunta y comprueben las noches asignadas a cada '
  + 'mes y el importe que corresponde a cada uno. Si todo es correcto, les agradeceremos que nos envíen su '
  + 'conformidad; en caso contrario, indíquennos las diferencias.\n\nGracias. Un saludo.'

export type ModeloFicha = 'cuadre' | 'conformidad'

export default function FichaCuadre({ reserva, onClose, onVerCobros, modeloInicial = 'cuadre', preguntarTexto = false }: {
  reserva: Reservation
  /**
   * Viniendo de un aviso de «conformidad pendiente» (Luis, 13/11/2026): antes
   * de enviarla, pregunta si se quiere añadir texto. «Sí» lleva a NOTAS; «No»,
   * a los botones de enviar.
   */
  preguntarTexto?: boolean
  onClose: () => void
  /**
   * «Cuadre de cobros» (lo cobrado mes a mes) o «Conformidad de la reserva»
   * (Luis, 07/11/2026): la que se manda a la agencia cuando envía una reserva,
   * para corroborar precio y noches, sin nada de cobros.
   */
  modeloInicial?: ModeloFicha
  /**
   * Enseñar todos los cobros de ese apartamento en ese año. Lo pidió el
   * propietario con el descuadre delante: «que me muestre la relación de
   * cobros de este apartamento del año en que se produce el descuadre»,
   * porque un cobro de otra estancia del mismo piso puede explicar la
   * diferencia.
   */
  onVerCobros?: (apartmentId: string, year: number) => void
}) {
  const navigate = useNavigate()
  const { reservations, payments, prices, offerPrices, updateReservation, addPayment, updatePayment, anotaVolcado } = useData()
  // La reserva tal como está ahora en la base: si se marca como pactada desde
  // aquí, la ficha lo enseña al momento.
  const r = reservations.find(x => x.id === reserva.id) ?? reserva
  const cuadre = useCuadreEstancia(r)
  /** La del cuadre: con el importe de la tarifa si el guardado no cuadra. */
  const rc = cuadre.reserva
  const [modelo, setModelo] = useState<ModeloFicha>(modeloInicial)
  const conformidad = modelo === 'conformidad'
  /**
   * El cuadro de diálogo de la conformidad (Luis, 08/11/2026): un mensaje para
   * la agencia que **se queda puesto** hasta que se cambie («queda fijo
   * mientras no lo cambie», guardado en este ordenador), dos líneas en blanco y
   * en la tercera «NOTAS:», con lo propio de esta reserva, que **no se guarda**.
   * Va igual al papel, al correo y al WhatsApp.
   */
  const [mensaje, setMensaje] = useRecordado('conformidad.mensaje', MENSAJE_CONFORMIDAD)
  const [notas, setNotas] = useState('')
  const [pregunta, setPregunta] = useState(preguntarTexto)
  /** La columna «Web (publicar)»: se pone o se quita aquí y se recuerda en este ordenador. */
  const [conWeb, setConWeb] = useRecordado('ficha.conWeb', true)
  /** La tabla de la tarifa, para mandarla con la ficha: solo si se marca, cada vez. */
  const [conTarifa, setConTarifa] = useState(false)
  const notasRef = useRef<HTMLTextAreaElement>(null)
  const enviarRef = useRef<HTMLDivElement>(null)
  const [resaltaEnviar, setResaltaEnviar] = useState(false)
  /** El cuadro tal como se manda: el mensaje, dos líneas en blanco y «NOTAS:». */
  const dialogo = `${mensaje.trim()}\n\n\nNOTAS: ${notas.trim()}`.trimEnd()
  const [anotando, setAnotando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [conQuien, setConQuien] = useState('')
  const [fechaPacto, setFechaPacto] = useState(today())

  function anotarPactado() {
    if (!motivo.trim()) return
    updateReservation(r.id, {
      precioPactado: {
        motivo: motivo.trim(), ...(conQuien.trim() ? { con: conQuien.trim() } : {}),
        por: usuarioActual() ?? undefined, fecha: fechaPacto || today(),
      },
    })
    anotaVolcado({
      origen: 'precio-pactado', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}: precio pactado ${dec(r.total)} €`
        + (conQuien.trim() ? ` con ${conQuien.trim()}` : '') + `, el ${formatDate(fechaPacto || today())} — ${motivo.trim()}`,
    })
    setAnotando(false)
    setMotivo('')
    setConQuien('')
  }
  /** Deja en la reserva el importe de la tarifa: si se cobró menos, pasa sola a Reclamaciones. */
  function ponerTarifa() {
    updateReservation(r.id, { basePrice: rc.basePrice, cleaningFee: rc.cleaningFee, total: rc.total })
    ajustaPendiente(r.id, rc.total, payments, addPayment, updatePayment)
    anotaVolcado({
      origen: 'edicion', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}: importe ${dec(r.total)} € → ${dec(rc.total)} €, el de la tarifa`,
    })
  }
  /**
   * Regularizar (Luis, 03/12/2026): la diferencia no se reclama —un error, una
   * estancia fuera de fecha, una tarifa mal calculada, un descuento puntual…—.
   * No cambia ningún importe ni cobro: la reserva sale de los avisos y la
   * diferencia suma en el fondo de cuadre. Se puede deshacer.
   */
  const [regularizando, setRegularizando] = useState(false)
  const [motivoReg, setMotivoReg] = useState('')
  /**
   * Estancia prolongada: lo que falta de una parte se cobró en efectivo (Luis,
   * 03/12/2026). Se apunta como cobro de esa parte; el importe se puede cambiar.
   */
  function cobroEfectivo(parte: number, falta: number) {
    const dicho = prompt(`Cobrado en efectivo (€) de la ${parte === 0 ? 'estancia inicial' : 'prolongación'}:`,
      num(falta, 2))
    if (dicho === null) return
    const importe = Number(dicho.replace(/\./g, '').replace(',', '.'))
    if (!(importe > 0)) return
    const cobro = addPayment({
      reservationId: r.id, apartmentId: r.apartmentId, amount: importe, received: true,
      paymentDate: today(), paymentMethod: 'efectivo', parte,
    })
    ajustaPendiente(r.id, r.total, [...payments, cobro], addPayment, updatePayment)
    anotaVolcado({
      origen: 'correcciones', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombre} del ${formatDate(r.checkIn)}: ${num(importe, 2)} € en efectivo de la `
        + `${parte === 0 ? 'estancia inicial' : 'prolongación'}`,
    })
  }

  function regularizar() {
    if (!motivoReg.trim()) return
    updateReservation(r.id, { regularizada: { motivo: motivoReg.trim(), por: usuarioActual() ?? undefined, fecha: today() } })
    anotaVolcado({
      origen: 'regularizacion', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}: ${dec(faltaEnDinero)} € regularizados, no se reclaman — ${motivoReg.trim()}`,
    })
    setRegularizando(false)
    setMotivoReg('')
  }
  function deshacerRegularizar() {
    updateReservation(r.id, { regularizada: null })
    anotaVolcado({
      origen: 'regularizacion', reservas: 1, year: Number(r.checkIn.slice(0, 4)),
      resumen: `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}: se deshace la regularización`,
    })
  }
  /**
   * Las NOTAS del cuadre (Luis, 02/12/2026): el motivo de lo que se reclama.
   * Estas sí se guardan, en la reserva, al salir de la casilla.
   */
  const [notaCuadre, setNotaCuadre] = useState(r.notaCuadre ?? '')
  function guardaNota() {
    if (notaCuadre.trim() !== (r.notaCuadre ?? '')) updateReservation(r.id, { notaCuadre: notaCuadre.trim() })
  }
  // También sin salir de la casilla: cerrando con Esc no hay «blur».
  useEffect(() => {
    const t = setTimeout(guardaNota, 600)
    return () => clearTimeout(t)
    // Solo cuando cambia lo escrito: lo que llegue de la nube no se pisa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notaCuadre])
  const { nombre, tarifa, visibles, suma, cobrado, diferencia, mesCorto } = cuadre
  /** Lo que falta después de lo que la agencia descontó para gastos. */
  const faltaEnDinero = diferencia

  /** «Precio pactado: 2.400,00 €, acordado el 08/01/2026 con Real Estate. Estancia larga.» */
  const lineaPactado = (() => {
    const p = cuadre.precio
    if (p.tipo !== 'pactado') return ''
    return `Precio pactado: ${dec(r.total)} €`
      + (p.pactado.fecha ? `, acordado el ${formatDate(p.pactado.fecha)}` : '')
      + (p.pactado.con ? ` con ${p.pactado.con}` : '')
      + (p.pactado.motivo ? `. ${p.pactado.motivo}` : '') + '.'
  })()

  /** «*Total: 89 noches, 2.400,00 €*», debajo de los meses. */
  const lineaTotales = `*Total: ${suma.noches} noches, ${dec(suma.alojamiento + suma.limpieza)} €*`

  /** La conformidad para WhatsApp, por líneas. */
  function conformidadComoWhatsApp() {
    return [
      `*Conformidad de la reserva — ${nombre}*`,
      `${formatDate(r.checkIn)} al ${formatDate(r.checkOut)} · ${r.nights} noches` + (r.guestName ? ` · ${r.guestName}` : ''),
      '',
      ...(tarifa
        ? cuentaPorPartes(tarifa).map(l => `Tarifa: ${l}`)
        : [`Precio base: ${dec(rc.basePrice)} €`]),
      `Limpieza: ${dec(rc.cleaningFee || 0)} €`,
      `*Importe de la reserva: ${dec(rc.total)} €*`,
      ...(lineaPactado ? [lineaPactado] : []),
      '',
      '*Por meses*',
      ...visibles.map(l => `• ${mesCorto(l.mes)}: ${l.noches} noches, ${dec(l.alojamiento + (l.limpieza || 0))} €`),
      lineaTotales,
      '',
      dialogo,
    ].join('\n')
  }

  /**
   * Lleva a Precios con la tarifa que se ha aplicado ya a la vista: el año de esa
   * tarifa y su fila marcada, o la oferta si fue una oferta.
   */
  function irATarifa() {
    if (!tarifa) return
    salirA(rutaDeTarifa(tarifa))
  }

  /**
   * Ir a otra pantalla desde la ficha (la reserva, la tarifa) dejándola
   * apuntada como abierta: así «← Volver» vuelve a la ficha y no a la pantalla
   * de debajo (Luis, 13/11/2026). Se cierra después de navegar; si la pantalla
   * ya no está, no hace nada, y si es la misma (Reservas), la cierra.
   */
  function salirA(ruta: string) {
    navigate(ruta)
    setTimeout(onClose, 0)
  }

  /**
   * La ficha para WhatsApp (Luis, 06/11/2026). Va por líneas y no en columnas
   * como el correo: en el móvil las columnas no caben y se descolocan.
   */
  function comoWhatsApp() {
    const lineas = visibles.map(l => {
      const partes = [`• ${mesCorto(l.mes)}: ${l.noches} noches, ${dec(l.alojamiento + (l.limpieza || 0))} €`]
      for (const i of l.ingresos) {
        partes.push(`${i.efectivo ? 'efectivo' : 'transferencia'} ${dec(i.importe)} €${i.fecha ? ` (${formatDateMes(i.fecha)})` : ''}`)
      }
      if (l.ingresos.length) partes.push(`queda ${dec(l.resto)} €`)
      return partes.join(' · ')
    })
    return [
      `*Cuadre de la estancia — ${nombre}*`,
      `${formatDate(r.checkIn)} al ${formatDate(r.checkOut)} · ${r.nights} noches` + (r.guestName ? ` · ${r.guestName}` : ''),
      '',
      ...(tarifa
        ? cuentaPorPartes(tarifa).map(l => `Tarifa: ${l}`)
        : [`Precio base: ${dec(rc.basePrice)} €`]),
      `Limpieza: ${dec(rc.cleaningFee || 0)} €`,
      `*Importe de la reserva: ${dec(rc.total)} €*`,
      '',
      '*Por meses*',
      ...lineas,
      lineaTotales,
      '',
      `Cobrado: ${dec(cobrado)} €`,
      `*Diferencia: ${dec(diferencia)} €*`,
      '',
      diferencia === 0
        ? 'La estancia queda cuadrada. Rogamos confirmen su conformidad.'
        : diferencia < 0
          ? `Queda pendiente de cobro ${dec(-diferencia)} €. Rogamos confirmen su conformidad y la fecha de pago.`
          : `Se ha cobrado ${dec(diferencia)} € por encima del importe. Rogamos confirmen su conformidad.`,
      ...(notaCuadre.trim() ? ['', `NOTAS: ${notaCuadre.trim()}`] : []),
    ].join('\n')
  }

  /** Abre WhatsApp con la ficha escrita en texto: lo de antes, si no hay imagen. */
  function porWhatsAppTexto() {
    const a = document.createElement('a')
    a.href = `https://wa.me/?text=${encodeURIComponent(conformidad ? conformidadComoWhatsApp() : comoWhatsApp())}`
    a.target = '_blank'
    a.rel = 'noopener'
    a.click()
  }

  /**
   * Manda el cuadro **como imagen**, tal como se ve en pantalla (Luis,
   * 11/11/2026: por WhatsApp llegaba como texto, «no me sale el formulario
   * original»). Un enlace de WhatsApp solo puede llevar texto, así que la
   * imagen va por el «Compartir» del sistema (Windows o el móvil): se elige
   * WhatsApp y el contacto. Donde no hay «Compartir», la imagen se descarga y
   * se adjunta con el clip; si ni la imagen sale, va el texto de siempre.
   */
  const [haciendoImagen, setHaciendoImagen] = useState(false)
  async function porWhatsApp() {
    const el = fichaRef.current
    if (!el) { porWhatsAppTexto(); apuntaEnvio('WhatsApp'); return }
    setHaciendoImagen(true)
    let png: Blob | null
    // `como-imagen` saca lo que sale al imprimir (el título, el mensaje) y
    // el filtro quita lo que solo es de pantalla (pestañas, botones, casillas).
    el.classList.add('como-imagen')
    // La tabla de los cobros no cabe en el ancho normal y salía cortada por la
    // derecha (29/12/2026): la imagen se ensancha lo justo. 26 = relleno y marco.
    if (el.scrollWidth > el.clientWidth) el.style.width = `${el.scrollWidth + 26}px`
    // Y si queda alta, más ancha: el chat recorta lo que pasa de 1,4 veces el
    // ancho y se comía la cabecera (Luis, 29/12/2026: «lo importante es que
    // salga la cabecera»). Hasta 900 px, para que la letra no quede pequeña.
    while (el.offsetHeight > el.offsetWidth * 1.3 && el.offsetWidth < 900) el.style.width = `${el.offsetWidth + 20}px`
    try {
      png = await toBlob(el, {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        filter: n => !(n instanceof HTMLElement && n.classList.contains('print:hidden')),
      })
    } catch { png = null } finally {
      el.classList.remove('como-imagen')
      el.style.width = ''
      setHaciendoImagen(false)
    }
    if (!png) { porWhatsAppTexto(); apuntaEnvio('WhatsApp'); return }
    const fichero = new File([png],
      `${conformidad ? 'Conformidad' : 'Cuadre'} ${nombre} ${formatDate(r.checkIn).replace(/\//g, '-')}.png`,
      { type: 'image/png' })
    if (navigator.canShare?.({ files: [fichero] })) {
      try {
        await navigator.share({ files: [fichero], title: asunto })
        apuntaEnvio('WhatsApp')
        return
      } catch (e) {
        // Cerró «Compartir» sin elegir a nadie: no se ha enviado.
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    const url = URL.createObjectURL(fichero)
    const a = document.createElement('a')
    a.href = url
    a.download = fichero.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    // Guardarla no es enviarla: no se apunta (Luis, 29/12/2026: el 402 pasó a
    // azul tres veces sin haber salido, desde un navegador sin «Compartir»).
    window.alert('NO se ha enviado: este navegador no puede abrir WhatsApp.\n\n'
      + 'Hazlo desde la ventana de Ofipapel 360° o desde el móvil, y se apuntará sola.\n\n'
      + `La imagen se ha guardado en Descargas («${fichero.name}»), por si prefieres adjuntarla a mano; así sigue como pendiente.`)
  }

  const que = reclamaciones([{ ...r, notaCuadre: notaCuadre.trim() }], payments, prices, offerPrices, today())[0]?.que
  /**
   * El color de lo que se manda (Luis, 29/12/2026: la conformidad y la
   * reclamación llegaban iguales y no se distinguían): azul la conformidad,
   * naranja lo que se reclama, y sin color un cuadre sin nada que reclamar.
   * Va en la pantalla, la imagen de WhatsApp, el correo y el papel (index.css).
   */
  const tono = conformidad ? 'tono-conformidad' : que === 'reclamar' ? 'tono-reclamacion' : ''

  /**
   * Al mandarla se da por enviada, sin preguntar (Luis, 29/12/2026: la pregunta
   * «¿Has enviado…?» era «burocracia», y como salía debajo de los botones no se
   * veía). WhatsApp: al elegirlo en «Compartir»; si se cancela, no se apunta
   * nada. Correo: al abrirlo. La app no ve si dentro se le dio a Enviar: para
   * eso está «No se llegó a enviar», que lo deshace.
   *
   * El cuadre solo cuenta como reclamación si hay algo que reclamar o cobrado
   * de más: mandar el de una estancia larga a medio pagar no es reclamarla, y
   * apuntarlo callaría el aviso cuando de verdad toque.
   */
  function apuntaEnvio(por: 'Correo' | 'WhatsApp') {
    const cuenta = conformidad || que === 'reclamar' || que === 'de-mas'
    if (cuenta) {
      const envio = {
        fecha: new Date().toISOString(), por: usuarioActual() ?? undefined,
        via: por === 'Correo' ? 'correo' as const : 'whatsapp' as const,
      }
      updateReservation(r.id, conformidad ? { conformidadPreparada: envio } : {
        reclamada: { ...envio, ...(diferencia < 0 ? { importe: Math.round(-diferencia * 100) / 100 } : {}) },
      })
    }
    anotaVolcado({
      origen: 'envio', year: Number(r.checkIn.slice(0, 4)),
      resumen: `${por} enviado: ${conformidad ? 'conformidad' : cuenta ? 'reclamación' : 'cuadre'} de ${nombre}, `
        + `del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`,
    })
  }
  const enviada = conformidad ? r.conformidadPreparada : Math.abs(diferencia) >= 0.005 ? r.reclamada : null

  const asunto = `${conformidad ? 'Conformidad de reserva' : 'Cuadre de estancia'} — ${nombre}, `
    + `${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`
  /**
   * El texto para el correo y para copiar: el mismo que va por WhatsApp, por
   * líneas y sin los asteriscos de la negrita de WhatsApp. En columnas no
   * sirve: en Outlook la letra no es de máquina y las columnas se descolocan.
   */
  const textoLlano = () => (conformidad ? conformidadComoWhatsApp() : comoWhatsApp()).replace(/\*/g, '')

  /**
   * Copia el cuadro **tal como se ve** —tablas incluidas— para pegarlo con
   * Ctrl+V en el correo (Luis, 08/11/2026: «yo quería que se copiara el cuadro
   * tal cual»). Lo mismo que sale al imprimir. Ver lib/copiarConFormato.ts.
   */
  const fichaRef = useRef<HTMLDivElement>(null)
  /** Ya está copiado: se dice en la ficha cómo pegarlo, hasta cerrarla. */
  const [copiado, setCopiado] = useState(false)
  async function copiarCuadro(paraCorreo = false): Promise<boolean> {
    if (!fichaRef.current) return false
    try {
      // Para el correo, solo con formato: ver copiarConFormato().
      await copiarConFormato(htmlConEstilos(fichaRef.current, 0.75), paraCorreo ? null : `${asunto}\n\n${textoLlano()}`)
      setCopiado(true)
      return true
    } catch {
      window.alert('El navegador no ha dejado copiar el cuadro. Prueba otra vez.')
      return false
    }
  }

  /**
   * Copia el cuadro y abre Outlook en la web, en una pestaña nueva, con el
   * asunto puesto: falta el destinatario y pegar el cuadro con Ctrl+V. El enlace
   * solo puede llevar texto llano, por eso el cuadro va por el portapapeles; si
   * no se pudo copiar, el correo lleva el texto llano. Antes era un «mailto:»,
   * que abría el Outlook de escritorio sin cuenta configurada (08/11/2026).
   */
  /**
   * Antes de abrir Outlook se avisa de que el cuadro va copiado y hay que
   * pegarlo (Luis, 17/12/2026: el correo se abría vacío y no se sabía que
   * faltaba Ctrl+V). El aviso es un recuadro con su botón, no un alert: si se
   * tarda en contestar un alert, el navegador bloquea la pestaña nueva.
   */
  const [avisoPegar, setAvisoPegar] = useState(false)
  async function porCorreo() {
    // Primero copiar: con el correo ya abierto, la pestaña de la app pierde el
    // foco y el navegador no deja escribir en el portapapeles.
    const conCuadro = await copiarCuadro(true)
    if (conCuadro) { setAvisoPegar(true); return }
    abreCorreo(false)
  }
  function abreCorreo(conCuadro: boolean) {
    setAvisoPegar(false)
    const a = document.createElement('a')
    // La dirección de su Outlook, no la general (outlook.office.com): con la
    // general pasaba por el inicio de sesión y se perdía el correo nuevo por el
    // camino. Comprobado con Luis el 08/11/2026.
    a.href = 'https://outlook.cloud.microsoft/mail/deeplink/compose'
      + `?subject=${encodeURIComponent(asunto)}`
      + (conCuadro ? '' : `&body=${encodeURIComponent(textoLlano())}`)
    a.target = '_blank'
    a.rel = 'noopener'
    a.click()
    apuntaEnvio('Correo')
  }

  return (
    <Modal title={`${conformidad ? 'Conformidad' : 'Cuadre'} · ${nombre}`} onClose={onClose} size="lg">
      {/* `solo-esto-al-imprimir`: al imprimir sale esta ficha sola, sin la
          pantalla de Cobros que tiene detrás (ver index.css). */}
      <div ref={fichaRef} className={`space-y-4 solo-esto-al-imprimir ${tono}`} translate="no">
        {/* En pantalla el título va en la barra de la ventana; en papel, aquí. */}
        {/* Los dos modelos de la ficha: el cuadre de lo cobrado y la conformidad
            de la reserva para la agencia (Luis, 07/11/2026). */}
        <div className="flex gap-1 border-b border-slate-200 print:hidden" role="tablist">
          {([['cuadre', '🧾 Cuadre de cobros'], ['conformidad', '✅ Conformidad de la reserva']] as const).map(([m, texto]) => (
            <button key={m} type="button" role="tab" aria-selected={modelo === m} onClick={() => setModelo(m)}
              className={`px-3 py-2 text-sm font-medium rounded-t-lg border border-b-0 -mb-px ${modelo === m
                ? 'bg-white border-slate-200 text-blue-700'
                : 'bg-slate-50 border-transparent text-slate-500 hover:text-slate-700'}`}>
              {texto}
            </button>
          ))}
        </div>
        <h2 className="titulo-envio hidden print:!block text-lg font-bold text-slate-900">
          {conformidad ? 'Conformidad de la reserva' : 'Cuadre de la estancia'} — {nombre}{r.guestName ? ` · ${r.guestName}` : ''}
        </h2>
        {cuadre.tarifa && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 print:hidden">
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer w-fit">
              <input type="checkbox" checked={conWeb} onChange={e => setConWeb(e.target.checked)} />
              Incluir el precio <b className="text-green-700">Web (publicar)</b>
            </label>
            {/* Solo cuando haga falta: por defecto no va (Luis, 13/11/2026). */}
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer w-fit">
              <input type="checkbox" checked={conTarifa} onChange={e => setConTarifa(e.target.checked)} />
              Incluir la <b>tarifa</b> de la que sale el importe
            </label>
          </div>
        )}
        <CuadroEstancia cuadre={cuadre} onTarifa={irATarifa} conformidad={conformidad} conWeb={conWeb} onCobroEfectivo={cobroEfectivo} />
        {conTarifa && cuadre.tarifa?.partes.map(x => (
          <TarifaParaEnviar key={x.entry.id} entry={x.entry} tramo={cuadre.tarifa!.tramo}
            titulo={cuadre.tarifa!.oferta ? `oferta «${cuadre.tarifa!.oferta.label}»` : APT_TYPE_LABELS[x.entry.apartmentType]} />
        ))}

        {!conformidad && (
          <div className="space-y-2">
            <div className="print:hidden">
              <label htmlFor="notas-cuadre" className="block text-xs font-semibold text-slate-600 mb-1">
                NOTAS para la agencia <span className="font-normal text-slate-400">· se guardan en la reserva</span>
              </label>
              <textarea id="notas-cuadre" value={notaCuadre} onChange={e => setNotaCuadre(e.target.value)}
                onBlur={guardaNota}
                rows={4} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
            </div>
            {notaCuadre.trim() && (
              <div className="hidden print:!block border border-slate-300 rounded p-3 text-sm whitespace-pre-wrap">
                <b>NOTAS:</b> {notaCuadre.trim()}
              </div>
            )}
            {cuadre.cobros.length > 0 && <CobroDeOtraReserva reserva={r} cobros={cuadre.cobros} />}
            <AjustesEstancia r={r} nombre={nombre} />
          </div>
        )}

        {conformidad && pregunta && (
          <div className="rounded-lg border-2 border-blue-400 bg-blue-50 p-3 space-y-2 print:hidden">
            <p className="text-sm font-semibold text-blue-900">¿Quieres añadir algún texto a esta conformidad?</p>
            <div className="flex flex-wrap gap-2">
              <button type="button"
                onClick={() => { setPregunta(false); setTimeout(() => { notasRef.current?.focus(); notasRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }, 0) }}
                className="px-3 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                ✍️ Sí, escribir una nota
              </button>
              <button type="button"
                onClick={() => { setPregunta(false); setResaltaEnviar(true); setTimeout(() => enviarRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0) }}
                className="px-3 py-2 text-sm font-medium rounded-lg bg-white border border-blue-300 text-blue-900 hover:bg-blue-100">
                No, enviarla así
              </button>
            </div>
          </div>
        )}

        {conformidad && (
          <div className="space-y-2">
            <div className="print:hidden">
              <label htmlFor="mensaje-conformidad" className="flex justify-between text-xs font-semibold text-slate-600 mb-1">
                <span>Mensaje para la agencia <span className="font-normal text-slate-400">· se queda guardado</span></span>
                {mensaje !== MENSAJE_CONFORMIDAD && (
                  <button type="button" onClick={() => setMensaje(MENSAJE_CONFORMIDAD)}
                    className="font-normal text-blue-700 hover:underline">Volver al texto de siempre</button>
                )}
              </label>
              <textarea id="mensaje-conformidad" value={mensaje} onChange={e => setMensaje(e.target.value)}
                rows={6} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
              <label htmlFor="notas-conformidad" className="block text-xs font-semibold text-slate-600 mt-2 mb-1">
                NOTAS <span className="font-normal text-slate-400">· solo para esta reserva, no se guarda</span>
              </label>
              <textarea id="notas-conformidad" ref={notasRef} value={notas} onChange={e => { setNotas(e.target.value); setResaltaEnviar(true) }}
                rows={2} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
            </div>
            {/* En papel: el mensaje, dos líneas en blanco y «NOTAS:». */}
            <div className="hidden print:!block border border-slate-300 rounded p-3 text-sm whitespace-pre-wrap">
              {dialogo}
            </div>
          </div>
        )}

        {/* Si el importe no sale de la tarifa y nadie dijo que fuera pactado, se
            decide aquí mismo: corregir la reserva o anotar por qué es así. */}
        {cuadre.precio.tipo === 'descuadre' && !r.regularizada && (
          <div className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3 space-y-2 print:hidden">
            <p className="text-sm font-semibold text-amber-900">¿Qué pasa con este importe?</p>
            {!anotando ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={ponerTarifa}
                  className="px-3 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700">
                  {diferencia < -0.005
                    ? `Reclamar ${dec(-diferencia)} €: la reserva pasa a ${dec(rc.total)} €`
                    : `Poner el importe de la tarifa: ${dec(rc.total)} €`}
                </button>
                <button type="button" onClick={() => salirA(`/reservas?edit=${r.id}`)}
                  className="flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg bg-white border border-amber-400 text-amber-900 hover:bg-amber-100">
                  <Pencil size={15} /> Abrir la reserva para corregirla
                </button>
                <button type="button" onClick={() => setAnotando(true)}
                  className="px-3 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                  🔵 Es un precio pactado: anotar el motivo
                </button>
              </div>
            ) : (
              <form className="flex flex-wrap items-center gap-2"
                onSubmit={e => { e.preventDefault(); anotarPactado() }}>
                <label htmlFor="motivo-pactado" className="text-sm text-amber-900">Motivo:</label>
                <input id="motivo-pactado" autoFocus value={motivo} onChange={e => setMotivo(e.target.value)}
                  placeholder="Estancia larga, acordado con el cliente"
                  className="flex-1 min-w-[16rem] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" />
                <label htmlFor="con-pactado" className="text-sm text-amber-900">Con quién:</label>
                <input id="con-pactado" value={conQuien} onChange={e => setConQuien(e.target.value)}
                  placeholder="Real Estate, el cliente…"
                  className="w-48 border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" />
                <label htmlFor="fecha-pactado" className="text-sm text-amber-900">Fecha:</label>
                <input id="fecha-pactado" type="date" value={fechaPacto} onChange={e => setFechaPacto(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" />
                <button type="submit" disabled={!motivo.trim()}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
                  Guardar
                </button>
                <button type="button" onClick={() => { setAnotando(false); setMotivo('') }}
                  className="px-3 py-2 text-sm text-slate-600 hover:bg-white rounded-lg">
                  Cancelar
                </button>
              </form>
            )}
          </div>
        )}

        {/* Regularizar: la diferencia no se reclama y va al fondo de cuadre (Luis, 03/12/2026). */}
        {!conformidad && r.status !== 'cancelada' && (r.regularizada ? (
          <div className="rounded-lg border-2 border-green-300 bg-green-50 p-3 space-y-1 print:hidden">
            <p className="text-sm text-green-900">
              <b>Regularizada</b>: «{r.regularizada.motivo}»
              {r.regularizada.por ? ` (${r.regularizada.por}, ${formatDate(r.regularizada.fecha)})` : ` (${formatDate(r.regularizada.fecha)})`}.
              {' '}Los {dec(Math.abs(faltaEnDinero))} € no se reclaman: van al <b>fondo de cuadre</b>.
            </p>
            <button type="button" onClick={deshacerRegularizar} className="text-sm text-blue-700 hover:underline">
              Deshacer la regularización
            </button>
          </div>
        ) : Math.abs(faltaEnDinero) >= 1 && (
          <div className="rounded-lg border-2 border-green-300 bg-green-50 p-3 space-y-2 print:hidden">
            {!regularizando ? (
              <button type="button" onClick={() => setRegularizando(true)}
                title="Para errores, estancias fuera de fecha, tarifa mal calculada, un descuento puntual…: no se reclama y la diferencia va al fondo de cuadre"
                className="px-3 py-2 text-sm font-medium rounded-lg bg-green-700 text-white hover:bg-green-800">
                ⚖️ Regularizar {dec(Math.abs(faltaEnDinero))} €: no reclamar
              </button>
            ) : (
              <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); regularizar() }}>
                <label htmlFor="motivo-regularizar" className="text-sm text-green-900">Motivo (solo para nosotros):</label>
                <input id="motivo-regularizar" autoFocus value={motivoReg} onChange={e => setMotivoReg(e.target.value)}
                  placeholder="Estancia antigua, fuera de fecha; no se reclama"
                  className="flex-1 min-w-[16rem] border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" />
                <button type="submit" disabled={!motivoReg.trim()}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-green-700 text-white hover:bg-green-800 disabled:opacity-40">
                  Regularizar
                </button>
                <button type="button" onClick={() => { setRegularizando(false); setMotivoReg('') }}
                  className="px-3 py-2 text-sm text-slate-600 hover:bg-white rounded-lg">
                  Cancelar
                </button>
              </form>
            )}
          </div>
        ))}

        {/* Anulada con dinero cobrado: avisa en el Dashboard hasta que se dice
            aquí que está resuelto (Luis, 08/11/2026). Ver lib/anuladas.ts. */}
        {r.status === 'cancelada' && (() => {
          const cobradoAqui = cobradoDeReserva(r.id, payments)
          if (r.anulacionResuelta) {
            return (
              <p className="text-xs text-slate-500 print:hidden">
                Reserva anulada. El dinero cobrado se dio por resuelto
                {r.anulacionResuelta.por ? ` por ${r.anulacionResuelta.por}` : ''} el {formatDate(r.anulacionResuelta.fecha)}.
              </p>
            )
          }
          if (cobradoAqui <= 0.005) return null
          return (
            <div className="rounded-lg border-2 border-red-300 bg-red-50 p-3 space-y-2 print:hidden">
              <p className="text-sm font-semibold text-red-900">
                Reserva anulada con {dec(cobradoAqui)} € cobrados
              </p>
              <p className="text-sm text-red-800">
                Hay que devolverlos o pasarlos a otra reserva. Cuando esté hecho, márcalo y el aviso del Dashboard se quita.
              </p>
              <button type="button"
                onClick={() => {
                  updateReservation(r.id, { anulacionResuelta: { por: usuarioActual() ?? undefined, fecha: today() } })
                  anotaVolcado({
                    origen: 'anulacion-resuelta', year: Number(r.checkIn.slice(0, 4)),
                    resumen: `${nombre} del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)} (anulada): `
                      + `${dec(cobradoAqui)} € cobrados dados por resueltos`,
                  })
                }}
                className="flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg bg-red-600 text-white hover:bg-red-700">
                <Check size={15} /> Ya está resuelto
              </button>
            </div>
          )
        })()}

        {/* Solo en el papel: el pie del recibo que se manda a la agencia. */}
        <p className="hidden print:!block text-xs text-slate-500 border-t border-slate-200 pt-2">
          {conformidad
            ? <>Conformidad de reserva emitida el {formatDate(today())}.</>
            : <>Documento de cuadre emitido el {formatDate(today())} por la aplicación de gestión. Rogamos confirmen su conformidad.</>}
        </p>

        {resaltaEnviar && conformidad && (
          <p className="text-sm font-semibold text-blue-900 text-right print:hidden">
            Ahora, «Enviar por correo» o «WhatsApp» 👇
          </p>
        )}
        <div ref={enviarRef} className="flex flex-wrap justify-end gap-2 pt-1 print:hidden">
          <button onClick={() => salirA(`/reservas?edit=${r.id}`)}
            className="flex items-center gap-2 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">
            <Pencil size={15} /> Abrir la reserva
          </button>
          {onVerCobros && (
            <button onClick={() => { onClose(); onVerCobros(r.apartmentId, Number(r.checkIn.slice(0, 4))) }}
              title="Ver en la tabla todos los cobros de este apartamento en ese año"
              className="flex items-center gap-2 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">
              <ListFilter size={15} /> Todos los cobros del {r.apartmentId} en {r.checkIn.slice(0, 4)}
            </button>
          )}
          <button onClick={porCorreo}
            title="Copia el cuadro y abre Outlook con el asunto puesto: pega el cuadro con Ctrl+V y pon a quién"
            className="flex items-center gap-2 px-3 py-2 text-sm border border-slate-200 rounded-lg hover:border-blue-300">
            <Mail size={15} /> Enviar por correo
          </button>
          <button onClick={() => { void copiarCuadro() }}
            title="Copia el cuadro tal como se ve, para pegarlo con Ctrl+V en cualquier correo o documento"
            className="flex items-center gap-2 px-3 py-2 text-sm border border-slate-200 rounded-lg hover:border-blue-300">
            <Copy size={15} /> Copiar el cuadro
          </button>
          <button onClick={porWhatsApp} disabled={haciendoImagen}
            title="Hace una imagen del cuadro y abre «Compartir»: eliges WhatsApp y a quién mandarla"
            className="flex items-center gap-2 px-3 py-2 text-sm border border-green-300 text-green-800 rounded-lg hover:bg-green-50 disabled:opacity-60">
            <MessageCircle size={15} /> {haciendoImagen ? 'Preparando la imagen…' : 'WhatsApp'}
          </button>
          <button onClick={() => window.print()}
            className="flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">
            <Printer size={15} /> Imprimir / PDF
          </button>
        </div>
        {copiado && (
          <p className="flex items-center gap-2 rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900 print:hidden">
            <Check size={16} className="text-green-600 shrink-0" />
            <span><b>Cuadro copiado.</b> En el correo, haz clic <b>en el cuerpo, debajo del asunto</b> (no en «Para») y pulsa <b>Ctrl+V</b>.</span>
          </p>
        )}

        {avisoPegar && (
          <div className="rounded-lg border-2 border-blue-300 bg-blue-50 px-4 py-3 print:hidden">
            <p className="text-sm font-semibold text-blue-900">El cuadro ya está copiado.</p>
            <p className="mt-1 text-sm text-blue-900">
              En el correo que se abre, pincha <b>encima de «Saludos»</b> y pulsa <b>Ctrl + V</b>.
            </p>
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <button onClick={() => setAvisoPegar(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 bg-white rounded-lg hover:bg-slate-50">
                Cancelar
              </button>
              <button onClick={() => abreCorreo(true)}
                className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                <Mail size={15} /> Abrir el correo
              </button>
            </div>
          </div>
        )}

        {enviada && (
          <p className="flex items-center gap-2 text-sm text-green-800 print:hidden">
            <Check size={16} className="text-green-600 shrink-0" />
            {conformidad ? 'Conformidad enviada' : 'Reclamación enviada'} {enviada.via === 'correo' ? 'por correo' : 'por WhatsApp'} el{' '}
            {new Date(enviada.fecha).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
            {enviada.por ? ` por ${enviada.por}` : ''}.
            {/* Se abrió el correo o WhatsApp y al final no se mandó (Luis, 16/12/2026: el 204 se dejó a medias).
                Vuelve a pendiente: otra vez en la ventana roja o en el aviso de conformidades. */}
            <button type="button"
              onClick={() => {
                if (!confirm(`¿Seguro que no se llegó a enviar? Volverá a salir como pendiente de ${conformidad ? 'enviar' : 'reclamar'}.`)) return
                updateReservation(r.id, conformidad ? { conformidadPreparada: null } : { reclamada: null })
                anotaVolcado({
                  origen: 'envio', year: Number(r.checkIn.slice(0, 4)),
                  resumen: `Deshecho: ${conformidad ? 'conformidad' : 'reclamación'} de ${nombre} no se llegó a enviar, `
                    + `del ${formatDate(r.checkIn)} al ${formatDate(r.checkOut)}`,
                })
              }}
              className="ml-auto shrink-0 px-2 py-1 text-xs rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50">
              No se llegó a enviar
            </button>
          </p>
        )}

        <Operativa titulo="Ficha" reglas={OPERATIVA_FICHA} />
      </div>
    </Modal>
  )
}
