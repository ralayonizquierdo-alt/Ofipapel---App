export type Season = 'VERANO' | 'INVIERNO'
export type ApartmentType = '1BR' | '2BR' | '2BR_ATICO' | '3BR'
export type StayType = '1semana' | '2semanas' | '3semanas' | '1mes' | 'directo' | 'otro'
export type Channel = 'directo' | 'inmobiliaria' | 'booking' | 'airbnb' | 'web'
export type ReservationStatus = 'confirmada' | 'cancelada' | 'completada'

export interface Apartment {
  id: string
  name: string
  bedrooms: number
  type: ApartmentType
  active: boolean
  notes?: string
}

export interface PriceEntry {
  id: string
  year: number
  season: Season
  apartmentType: ApartmentType
  price1week: number
  price2weeks: number
  price3weeks: number
  price1month: number
  cleaningFee: number
}

export interface Reservation {
  id: string
  apartmentId: string
  guestName?: string
  /**
   * Cuántas personas se alojan.
   *
   * Hasta el 26/10/2026 esto no existía como campo: lo que se pegaba de la
   * inmobiliaria metía «(4 personas)» dentro del nombre del huésped, y de ahí
   * no se podía sacar para nada. Ahora va aparte, y `personasDe()` sigue
   * leyendo las de los avisos viejos para que el planning las enseñe igual.
   */
  guests?: number
  checkIn: string  // ISO date YYYY-MM-DD
  checkOut: string // ISO date YYYY-MM-DD
  nights: number
  stayType: StayType
  channel: Channel
  basePrice: number
  cleaningFee: number
  discountPct: number
  total: number
  status: ReservationStatus
  notes?: string
  createdAt: string
  /**
   * Que el importe es un precio pactado, y por qué (Luis, 06/11/2026: «si es un
   * precio pactado debe decirlo en algún lado»). Sin esto, un importe que no sale
   * de la tarifa no se distingue de uno mal metido. `null` = se quitó la marca.
   */
  precioPactado?: PrecioPactado | null
  /** Las NOTAS del cuadre para la agencia: el motivo de lo que se reclama (Luis, 02/12/2026). */
  notaCuadre?: string
  /** Cuándo se envió el cuadre para reclamar lo que no cuadra. Ver lib/reclamaciones.ts. */
  reclamada?: { fecha: string; por?: string; via: 'correo' | 'whatsapp'; importe?: number } | null
  /**
   * La reserva entró por la Entrada rápida del Dashboard y hay que mandar a la
   * asesoría su conformidad (Luis, 09/11/2026). Ver lib/conformidades.ts.
   */
  pideConformidad?: boolean
  /** Cuándo y quién preparó el correo o el WhatsApp de la conformidad. */
  conformidadPreparada?: { fecha: string; por?: string; via: 'correo' | 'whatsapp' } | null
  /**
   * Una reserva anulada que tenía cobros avisa en el Dashboard hasta que alguien
   * dice que ese dinero ya está resuelto: devuelto o pasado a otra reserva
   * (Luis, 08/11/2026). Quién lo dijo y cuándo.
   */
  anulacionResuelta?: { por?: string; fecha: string } | null
  /** Lo que la Revisión automática avisó y se dio por bueno. Ver lib/revision.ts. */
  revisado?: string[]
  /**
   * Una diferencia que no se reclama (Luis, 03/12/2026: «es muy antigua y
   * reclamar esto ahora está fuera de lugar, pásalo a regularización»): errores,
   * fuera de fecha, tarifa mal calculada, un descuento puntual… Sale de los
   * avisos y suma en el fondo de cuadre. `null` = se deshizo.
   */
  regularizada?: { motivo: string; por?: string; fecha: string } | null
  /**
   * Lo descontado por pagos en efectivo, en euros (Luis, 11/12/2026: «el efectivo
   * solo se aplica a lo que se paga en efectivo, sea toda la estancia o parte»;
   * 1.000 € pendientes se pagan con 900 €). Va restado en `total`.
   */
  descuentoEfectivo?: number
  /**
   * Las prolongaciones de la estancia, en orden (Luis, 03/12/2026): la reserva es
   * la misma y `checkOut`, `nights` y `total` ya las incluyen; esto guarda qué
   * parte es prolongación para enseñarla aparte en el cuadre. Ver lib/prolongacion.ts.
   */
  prolongaciones?: Prolongacion[] | null
}

export interface Prolongacion {
  /** La salida que tenía antes: la primera noche de la prolongación. */
  desde: string
  /** La nueva salida. */
  hasta: string
  importe: number
  fecha: string
  por?: string
}

export interface PrecioPactado {
  motivo: string
  /** Quién lo anotó. */
  por?: string
  /** Con quién se pactó: la agencia, el cliente… (Luis, 07/11/2026). */
  con?: string
  /** Cuándo se pactó, AAAA-MM-DD; si no se dice, el día en que se anotó. */
  fecha: string
}

export type PaymentMethod = 'efectivo' | 'transferencia' | 'otro'

/**
 * Conceptos de gasto del modelo fiscal de vivienda vacacional. Los cuatro
 * primeros van ligados directamente al alquiler; el resto son gastos de la
 * vivienda que solo se deducen en proporción a los días alquilados
 * (ver EXPENSE_DEDUCIBILIDAD en lib/deducible.ts).
 */
export type ExpenseType =
  | 'comisiones'      // Airbnb, Booking…
  | 'comisionAgencia' // agencia intermediaria
  | 'limpieza'
  | 'lavanderia'
  | 'electricidad'
  | 'agua'
  | 'internet'        // internet y telefonía fija
  | 'comunidad'
  | 'ibi'
  | 'basura'
  | 'profesionales'   // abogados, asesorías…
  | 'otro'            // otros servicios y gastos

export interface Payment {
  id: string
  reservationId: string
  amount: number
  paymentDate?: string
  entryNumber?: string
  received: boolean
  paymentMethod?: PaymentMethod
  /**
   * De qué parte de una estancia prolongada es el cobro: 0 la estancia inicial,
   * 1 la primera prolongación… (Luis, 03/12/2026: la estancia ya está pagada por
   * transferencia y la prolongación se paga aparte, a menudo en efectivo). Sin
   * esto, lo cobrado llena las partes por orden de fecha.
   */
  parte?: number
  createdAt: string
  /**
   * Apartamento al que pertenece el cobro.
   *
   * Los cobros que entran por la app cuelgan de una reserva y el apartamento
   * sale de ella. Los que vienen del Excel van por apartamento y mes —así los
   * lleva Luis— y pueden no tener una estancia identificable detrás: sin este
   * campo, ese dinero no aparecería en ninguna parte.
   */
  apartmentId?: string
  /**
   * Mes contable, «AAAA-MM»: la hoja del Excel en la que figura el cobro.
   *
   * No siempre coincide con `paymentDate`. El alquiler de enero del 106 se
   * pagó el 31 de diciembre y en el Excel cuenta en enero; agrupar por la
   * fecha del movimiento lo mandaría a diciembre y descuadraría los dos meses.
   * Cuando falta, manda `paymentDate`.
   */
  mes?: string
  /**
   * El justificante del que salió este cobro, guardado tal cual se subió.
   * Opcional porque los cobros anotados a mano no tienen papel detrás, y los
   * de antes de que esto existiera tampoco.
   */
  justificanteUrl?: string
  justificanteNombre?: string
  /**
   * Entró sin reserva y hay que revisarlo: avisa en el Dashboard hasta que se
   * une a una estancia o se dice revisado (los de Airbnb, Luis, 11/11/2026).
   * Ver lib/cobrosSinReserva.ts.
   */
  sinRevisar?: boolean
  /** Se dijo que no es un cobro repetido: deja de avisar (lib/cobrosRepetidos.ts). */
  noRepetido?: boolean
  /**
   * No es dinero que entró: la agencia lo descontó del pago para pagar un gasto
   * nuestro, como una reparación urgente (Luis, 03/12/2026). Cuenta como cobrado
   * de la reserva y tiene su gasto en Gastos (`gastoId`). Ver FichaCuadre.
   */
  descuento?: { gastoId: string; motivo: string }
  /** Lo que la Revisión automática avisó y se dio por bueno. Ver lib/revision.ts. */
  revisado?: string[]
}

export interface Expense {
  id: string
  apartmentId: string
  expenseDate?: string
  expenseType: ExpenseType
  description: string
  supplier?: string
  /** Base imponible, sin IGIC. Es la que se prorratea para el deducible. */
  amount: number
  /** IGIC soportado, si consta en la factura. */
  igic?: number
  entryNumber?: string
  createdAt: string
}

/** Los cuatro precios y la limpieza de un tipo de apartamento. */
export interface OfferTarifa {
  price1week: number
  price2weeks: number
  price3weeks: number
  price1month: number
  cleaningFee: number
}

/**
 * Tarifa de oferta: la que se aplica en un mes concreto en lugar de la general.
 *
 * Nace de algo muy real: en octubre de 2026 el propietario ofreció por Airbnb
 * el precio del año anterior. Eso no es la tarifa general del año —no se puede
 * tocar, rige para todo lo demás— pero tampoco es un precio pactado a mano con
 * un inquilino: es una oferta para un mes entero y unos apartamentos.
 *
 * `year` y `month` son **cuándo se aplica**, no de dónde salieron los precios.
 * De dónde salieron se guarda aparte, en `sourceYear`, y es solo memoria: sirve
 * para saber, dentro de dos años, que aquella oferta de octubre era «el precio
 * de 2025». Antes los dos sentidos compartían el mismo campo y las primeras
 * tarifas se guardaron con el año de origen, no con el de aplicación.
 *
 * Una oferta cubre **los apartamentos que se marquen** (`apartments`) y guarda
 * un juego de precios por cada tipo que haya entre ellos (`byType`), porque un
 * ático no vale lo mismo que un estudio. Antes era una oferta por tipo: la
 * misma oferta de octubre eran cuatro fichas idénticas salvo el precio, y había
 * que crearlas y mantenerlas una por una. Las de entonces siguen leyéndose
 * (`apartmentType` y los precios sueltos, ver `tarifaDeOferta`).
 */
export interface OfferPrice {
  id: string
  /** Año en el que se aplica. */
  year: number
  /** Mes en el que se aplica, 1-12. */
  month: number
  label: string
  /** Apartamentos a los que se aplica, por id. */
  apartments?: string[]
  /** Los precios de cada tipo de apartamento de los marcados. */
  byType?: Partial<Record<ApartmentType, OfferTarifa>>
  /** Año de la tarifa general de la que se copiaron los precios. Informativo. */
  sourceYear?: number
  /** Temporada de esa tarifa: puede no ser la del mes en que se aplica. */
  sourceSeason?: Season

  // ── Ofertas de antes de octubre de 2026: una por tipo ──────────────────────
  /** @deprecated Usar `apartments` + `byType`. */
  apartmentType?: ApartmentType
  /** @deprecated */ price1week?: number
  /** @deprecated */ price2weeks?: number
  /** @deprecated */ price3weeks?: number
  /** @deprecated */ price1month?: number
  /** @deprecated */ cleaningFee?: number
}


export interface Repair {
  id: string
  apartmentId: string
  repairDate?: string
  item: string
  supplier?: string
  document?: string
  amount?: number
  entryNumber?: string
  createdAt: string
}

export interface DeletedRepair {
  id: string
  originalId: string
  reason: string
  deletedAt: string
  deletedBy: string
  apartmentId: string
  repairDate?: string
  item: string
  supplier?: string
  document?: string
  amount?: number
  entryNumber?: string
}

/**
 * Ingreso bruto mensual declarado por inmueble, tal y como viene del Excel.
 * Convive con `payments` sin sustituirlos: los cobros llevan fecha y reserva
 * detrás y siguen siendo la referencia de tesorería, mientras que esto es la
 * cifra que se declara. Cuando ambos existen, la app enseña la diferencia.
 */
export interface IngresoMensual {
  id: string
  apartmentId: string
  year: number
  month: number
  amount: number
  origen: 'excel'
}

/**
 * Días alquilados y totales de un mes, declarados en el Excel. Cuando existen,
 * mandan sobre lo que se pueda deducir de las reservas: el Excel es la fuente
 * oficial del ejercicio y las reservas de la app pueden estar incompletas.
 */
export interface OcupacionMensual {
  id: string
  apartmentId: string
  year: number
  month: number
  diasAlquilados: number
  diasTotales: number
  origen: 'excel'
}

/**
 * Reparaciones que el Excel da por mes e inmueble. No son gastos de la app: las
 * reparaciones de verdad viven en `repairs`, con proveedor y factura. Esto se
 * guarda solo para poder comparar una cifra con la otra y avisar si no cuadran.
 */
export interface ReparacionMensual {
  id: string
  apartmentId: string
  year: number
  month: number
  amount: number
  origen: 'excel'
}

/** Por dónde entró un dato en la aplicación: el «cómo» del registro. */
export type OrigenSubida =
  | 'excel-gastos'      // Excel «Resumen anual de ingresos y gastos», uno por ejercicio
  | 'excel-limpieza'    // parte semanal de limpieza y reparaciones
  | 'excel-calendario'  // calendario anual de reservas en colores
  | 'pegado-whatsapp'   // aviso de la inmobiliaria, pegado como texto
  | 'pegado-airbnb'     // aviso de reserva de la aplicación de Airbnb
  | 'informe-airbnb'    // informe anual de la gestora del Arenal (Airbnb)
  | 'justificante'      // transferencia, pegada o leída de su PDF
  | 'efectivo'          // cobro en efectivo escrito a mano («106 350 efectivo»)
  | 'anulacion'         // aviso de reserva cancelada, pegado como texto
  | 'correcciones'      // arreglo puntual de datos ya cargados
  // Lo que no es una subida pero conviene que quede (Luis, 08/11/2026: «creo que
  // hay un registro de todo esto?»):
  | 'envio'             // correo o WhatsApp preparado desde la ficha de una estancia
  | 'respuesta-agencia' // correo o WhatsApp que contesta la agencia, guardado tal cual
  | 'precio-pactado'    // se anota que un importe es un precio pactado
  | 'anulacion-resuelta' // el dinero de una reserva anulada se da por resuelto
  | 'regularizacion'    // una diferencia que no se reclama: va al fondo de cuadre
  | 'prolongacion'      // el cliente alarga la estancia (WhatsApp de la agencia o la ficha)
  | 'edicion'           // reserva dada de alta, cambiada o borrada a mano
  | 'locales'           // ficha, contrato, cobro o gasto de un local comercial

export const ORIGEN_LABEL: Record<OrigenSubida, string> = {
  'excel-gastos': 'Resumen anual de ingresos y gastos',
  'excel-limpieza': 'Parte de limpieza',
  'excel-calendario': 'Calendario de reservas',
  'pegado-whatsapp': 'Pegado de WhatsApp',
  'pegado-airbnb': 'Aviso de Airbnb',
  'informe-airbnb': 'Informe anual de Airbnb',
  'justificante': 'Justificante de transferencia',
  'efectivo': 'Cobro en efectivo',
  'anulacion': 'Aviso de anulación',
  'correcciones': 'Corrección de datos',
  'envio': 'Correo o WhatsApp a la agencia',
  'respuesta-agencia': 'Respuesta de la agencia',
  'precio-pactado': 'Precio pactado',
  'anulacion-resuelta': 'Anulación resuelta',
  'regularizacion': 'Regularización',
  'prolongacion': 'Prolongación',
  'edicion': 'Reserva a mano',
  'locales': 'Locales comerciales',
}

/**
 * Una subida de datos: qué entró, cuándo, por dónde y quién la hizo.
 *
 * Se anota siempre **después** de guardar, para que en el registro solo figure
 * lo que de verdad entró y nunca un intento que se quedó a medias. Sirve para
 * poder mirar atrás y saber de dónde salió cada cifra de un ejercicio.
 *
 * Casi todo es opcional a propósito: cada vía trae unas cosas y no otras (un
 * pegado no tiene fichero, un justificante no tiene año de ejercicio), y los
 * registros guardados antes de que esto existiera solo llevan lo de gastos.
 */
export interface ImportLog {
  id: string
  /** Cuándo, en ISO. */
  at: string
  /** Quién tenía la sesión abierta. */
  by: string
  /** Por dónde entró. Los registros antiguos no lo traen: eran de gastos. */
  origen?: OrigenSubida
  /** Nombre del fichero, cuando vino de uno. */
  fileName?: string
  /** Ejercicio al que afecta, si es uno solo. */
  year?: number
  /** Qué pasó, en una línea y en cristiano. */
  resumen?: string
  /**
   * Lo pegado, tal cual llegó (el mensaje de WhatsApp, el aviso de Airbnb o
   * de la anulación, el justificante). Luis, 08/11/2026: en el registro tiene
   * que salir todo tal cual se pegó, no solo el resumen. Los apuntes de antes
   * de esa fecha no lo traen.
   */
  texto?: string

  // Cuántos apuntes entraron de cada cosa.
  reservas?: number
  cobros?: number
  gastos?: number
  ingresos?: number
  ocupaciones?: number
  reparaciones?: number
  /** Apuntes que esta subida se llevó por delante. */
  borrados?: number

  /** El documento que se subió, guardado. Solo lo tienen los justificantes. */
  justificanteUrl?: string
  justificanteNombre?: string
}

export interface QuarterSummary {
  quarter: 1 | 2 | 3 | 4
  year: number
  apartmentId: string
  total: number
  igic: number
  months: { month: number; amount: number }[]
}

export interface PriceCalculation {
  basePrice: number
  cleaningFee: number
  totalOwner: number
  realEstate: number
  booking: number
  webPrice: number
  /** La web ya lleva la limpieza dentro (pacto con Real Estate). */
  webConLimpieza: boolean
  discount10: number
}
