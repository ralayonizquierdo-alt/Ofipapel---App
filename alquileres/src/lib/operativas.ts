import type { ReglaOperativa } from '../components/Operativa'

/**
 * Lo que aplica cada pantalla, escrito en cristiano.
 *
 * Vive junto, y no repartido por las pantallas, para que se lea de corrido el
 * día que haya que repasarlo o explicárselo a alguien — y para que se note
 * enseguida si dos pantallas dicen cosas distintas de lo mismo.
 *
 * **Esto tiene que decir lo que hace el código.** Cada regla lleva al lado, en
 * un comentario, de dónde sale; si se cambia la regla, se cambia aquí.
 *
 * Norma del propietario (05/11/2026): cada pantalla lleva su Operativa, escueta,
 * con lo importante resaltado (`**así**`), para que cualquier operario sepa qué
 * reglas sigue sin preguntar. Solo las reglas que tocan a esa pantalla.
 */

// ─── Las que comparten varias pantallas ───────────────────────────────────────

/**
 * Va al final de la Operativa de todas las pantallas: el botón está en todas.
 * components/BotonVolver.tsx, lib/volver.ts
 */
export const VOLVER: ReglaOperativa = {
  que: '← Volver',
  nota: 'Abajo en el centro, en cuanto se ha pasado de una pantalla a otra. **Deshace el camino paso a paso** y '
    + 'cada pantalla vuelve **como se dejó**: los mismos filtros y, si había una ficha abierta, abierta otra vez.',
}

/** También en todas: las ventanas (fichas, formularios) se amplían. components/ui/Modal.tsx */
export const VENTANAS: ReglaOperativa = {
  que: 'Ventanas',
  nota: 'Se mueven **arrastrando el título**. Se **redimensionan tirando de la esquina** de abajo a la derecha '
    + '(las rayitas). El botón **⤢** de arriba la **amplía** a casi toda la pantalla; otra vez, y vuelve a su tamaño.',
}

// components/PegarWhatsApp.tsx — cargado, yaCargadas, cobroExistente
const ENTRADA_RAPIDA: ReglaOperativa = {
  que: 'Entrada rápida',
  formula: 'OK. RESERVA (verde) · OK. COBRO (azul) · OK. COBRO EN EFECTIVO (ámbar) · OK. ANULACIÓN (rojo)',
  nota: 'Al cargar algo bien, lo dice **dentro de la caja** hasta lo siguiente: **«Apto. AL203, del 13/11 al '
    + '20/11 (7 noches).»** o **«Reserva: AL106 05/11-21/11»** y debajo **«1 reserva registrada»**. Si lo pegado **ya estaba cargado** '
    + '(misma reserva: piso, entrada y salida; mismo cobro: importe y fecha), sale **«¡¡¡YA EXISTE ESTE '
    + 'REGISTRO!!!»** con el que ya hay, y **no se carga dos veces**.',
}

// lib/registroReclamaciones.ts, pages/RegistroReclamaciones.tsx; AvisoReclamaciones.tsx — botón de imprimir
const LISTADO_RECLAMACIONES: ReglaOperativa = {
  que: 'Listado de reclamaciones pendientes de cobro',
  formula: 'ya enviadas a la agencia y sin pagar',
  nota: 'En la ventana roja, **«Imprimir pendientes de cobro»**: apartamento, fechas de la reserva, **día en que se '
    + 'reclamó**, lo que falta y el total. Las que **aún no se han enviado no salen**. **«Ver registro»** (o el botón '
    + '**Reclamaciones** de la pantalla Registro) enseña todas, también las cobradas, y las copia para **WhatsApp**.',
}

// lib/sinGrabar.ts, components/SinGrabar.tsx; PegarWhatsApp.tsx — guardaBorrador, terminaBorrador
const SIN_GRABAR: ReglaOperativa = {
  que: 'Mensaje SIN GRABAR (rojo)',
  formula: 'pegado y sin grabar = se queda en rojo · a las 2 horas, un correo',
  nota: 'Lo que se pega o se suelta **se guarda solo** y **no se pierde** aunque se cierre la app. Se quita de dos '
    + 'formas: **grabándolo** o con **«Descartar»**, que pregunta antes y queda en el Registro. El botón de **grabar** está **pegado al recuadro**; en el móvil, si hay algo que mirar antes (cobro, efectivo, anulación, prolongación), **«Revisar y grabar»** lleva a él. Si se pega otro encima, '
    + 'quedan **los dos**, uno debajo de otro. A las **2 horas** sin grabar llega un **correo**.',
}
// PegarWhatsApp.tsx — guardarReservas, preparaRespuesta; lib/sinGrabar.ts — grabadasDeVerdad, textoConforme
const RESPUESTA_RESERVAS: ReglaOperativa = {
  que: 'Respuesta a Reservas',
  formula: '«RECIBIDAS LAS RESERVAS … CONFORME. REGISTRADAS»',
  nota: 'Al grabar las reservas de un mensaje, la app **comprueba que han quedado grabadas** («4 en el mensaje · 4 '
    + 'grabadas») y deja la respuesta **copiada**: en el **grupo de WhatsApp de Reservas**, **Ctrl + V y Enter**. Solo '
    + 'lleva lo registrado; lo que no se haya podido leer **sigue en rojo**. No se envía sola. Si el navegador no deja copiar, **lo avisa** y deja el texto seleccionado: **Ctrl + C**.',
}

// lib/pegarReservas.ts — juntaRenglones(), analizaPegado(); PegarWhatsApp.tsx — validas
const MENSAJE_RESERVA: ReglaOperativa = {
  que: 'Mensaje de reserva',
  formula: '«ALAYON 104: entra 03/11 y sale 17/11/26» · o el apartamento arriba y «Entrada: …» / «Salida: …» debajo',
  nota: 'Se entienden los dos, y **varios apartamentos en el mismo mensaje**. El botón azul **«Grabar N reservas»** '
    + 'solo sale cuando la app ha leído **apartamento, entrada y salida**: si falta algo, la línea sale **en rojo '
    + 'con el motivo** y no se crea nada. Si la **salida cae antes que la entrada** (año mal escrito en el '
    + 'mensaje), lo dice y propone el año bueno: **corrígelo en lo pegado**.',
}

// lib/pegarReservas.ts — analizaEfectivo(), asientoDeFecha(); components/PegarWhatsApp.tsx — guardarEfectivo
const COBRO_EFECTIVO: ReglaOperativa = {
  que: 'Cobro en efectivo',
  formula: '«106 350 efectivo» · con fecha: «106 350 efectivo 05/12» · también «en mano»',
  nota: 'Se **escribe** en la Entrada rápida, también desde el móvil. Lee **apartamento, importe y fecha**; '
    + 'sin fecha escrita, **la de hoy** (es la excepción: se apunta al cobrarlo). Si lo pagado **salda justo** lo que debe '
    + 'una sola estancia, **elige esa**; si no, la **estancia en curso** ese día; si no hay una sola, **se elige** en la lista. **Lo que se paga en efectivo lleva un 10 % de descuento**, '
    + 'sea toda la estancia o una parte: **1.000 € pendientes se pagan con 900 €** (la limpieza no se descuenta). El importe de '
    + 'la reserva baja solo eso. Si lo cobrado **no cuadra** con '
    + 'lo que falta, se elige: **reclamar** la diferencia (sale en Reclamaciones), **pasarla al fondo** de cuadre o, si la '
    + 'estancia sigue en curso, **a cuenta**. Con **precio pactado** no se aplica el 10 %. El asiento es **la fecha** '
    + '(«11 dic 2026»). La **foto del recibo** es opcional. Mismo cobro, mismo día y misma estancia: **no se anota dos veces**.',
}
// lib/pegarReservas.ts (fechas del texto, nota «no trae el año»), lib/dateUtils.ts — diaLocal()
const FECHAS_DEL_COMPROBANTE: ReglaOperativa = {
  que: 'Fechas',
  formula: 'entrada, salida y pago: las que dice el mensaje o el justificante',
  nota: '**Nunca el día en que se pega** ni la hora del móvil: se puede pegar días después (vacaciones, sin '
    + 'cobertura) y se guarda igual. Si el mensaje **no trae el año**, se pone el que toca y **se avisa en '
    + 'ámbar** para comprobarlo; si el justificante **no trae fecha de pago**, también se avisa y el cobro se '
    + 'guarda sin fecha. Las fechas se ven **igual en cualquier país**.',
}

// lib/priceCalc.ts — precioPorNoches()
const PRECIO: ReglaOperativa = {
  que: 'Precio de una estancia',
  formula: 'tarifa del tramo ÷ días del tramo × noches',
  nota: 'La tarifa **nunca se cobra tal cual**. 10 noches con tarifa de 1 semana de 495 € = 495 / 7 × 10 = 707,14 €. '
    + '**Con un mes o más, por meses completos**: cada mes, desde el día de entrada (o de fin de mes a fin de mes), '
    + 'vale **su precio entero, tenga 30 o 31 días**; un mes entre dos temporadas, noche a noche, y los días que '
    + 'sobran al final, precio ÷ 30 × noches (Nazaret, 24/12/2026). Del 17/08 al 21/12: cuatro meses y 4 noches.',
}

// lib/priceCalc.ts — tramoPorNoches()
const TRAMO: ReglaOperativa = {
  que: 'Qué tramo se aplica',
  formula: '7–13 noches → 1 semana · 14–20 → 2 semanas · 21–29 → 3 semanas · 30 o más → 1 mes',
  nota: 'Siempre se **baja al tramo más cercano**. Por debajo de 7 noches, el de 1 semana.',
}

// lib/priceCalc.ts — buscaTarifa(), decisión del propietario del 14/10/2026
const OFERTA: ReglaOperativa = {
  que: 'Tarifas de oferta',
  formula: 'si hay oferta para el mes de ENTRADA y ese apartamento, manda la oferta',
  nota: 'Una reserva ya guardada **no cambia sola**: se lleva con «Aplicar a las reservas», en Precios.',
}

// lib/limpieza.ts
const LIMPIEZA: ReglaOperativa = {
  que: 'Limpieza',
  formula: 'reserva metida desde el 18/11/2026: **50 €** · antes: la de la tarifa (40 €) · el Arenal 2B y el Piso 3 van SIN limpieza',
  nota: 'Va **incluida en el importe** de la reserva. **Una sola por estancia, al entrar**, dure lo que dure: '
    + '**ningún apartamento la paga dos veces**. Cuenta en el mes de entrada. La del '
    + 'Arenal la cobra Airbnb y se la queda la gestora. Los **50 €** son el acuerdo con **Nazaret** (WhatsApp del 11/12/2026) '
    + 'y cuentan por el **día en que se metió la reserva**, no por el de entrada.',
}

// lib/dateUtils.ts — getSeason(); lib/priceCalc.ts — buscaTarifa()
const TEMPORADA: ReglaOperativa = {
  que: 'Temporada y año de la tarifa',
  formula: 'cada NOCHE con la tarifa de su temporada: verano, de mayo a septiembre; invierno, de octubre a abril',
  nota: 'Si la estancia pisa las dos, se parte y se suma: 12 noches de verano a 970 ÷ 30 y 58 de invierno a 1.485 ÷ 30 '
    + '= 388 + 2.871. El **tramo** sale de las noches de **toda** la estancia. Con **oferta** en el mes de entrada, '
    + 'la oferta vale para toda la estancia. El **Invierno 2027** de Precios es el **2026/27** (de octubre de 2026 a '
    + 'abril de 2027). Si esa tabla aún no existe, la del año después; y si tampoco, sigue la de la temporada anterior. '
    + 'Las reservas **ya guardadas no cambian solas**: salen con ⚠️ para corregirlas.',
}

// lib/cuentas.ts — comisionDe()
const COMISIONES: ReglaOperativa = {
  que: 'Comisiones',
  formula: 'Reale State 15 % + Booking 15 % · desde 2026 · las mismas que en Control de gestoras',
  nota: 'Salen solas del canal de la reserva y **no se teclean**. Son **solo orientativas**: sirven para saber cuánto nos ha '
    + 'cobrado la agencia. **No son deducibles ante Hacienda**, porque se declara el **neto** (lo cobrado), no el bruto. '
    + 'En Asesoría van en **dos líneas**, **«Comisión Reale State (15 %)»** y **«Comisión Booking (15 %)»**, mes a mes, más **«Comisión SOC»** en el Arenal, **en blanco** hasta que se hagan operativos los gastos de SOC (en el mes de entrada de cada estancia), y su total '
    + 'en **rojo** en la columna **NO DEDUCIBLES**: suman en TOTAL GASTOS, pero **no en el TOTAL DEDUCIBLE ni en el '
    + 'rendimiento neto**. Airbnb no lleva: su ingreso ya llega neto.',
}

// lib/deducible.ts — ocupacionMes()
const OCUPACION_MES: ReglaOperativa = {
  que: 'Ocupación del mes',
  formula: 'noches alquiladas de ese inmueble ÷ días del mes',
  nota: 'Si el Excel declara la ocupación de ese mes, **manda el Excel**; si da más del 100 %, se calcula aquí.',
}

// lib/precioReserva.ts — estadoPrecio()
const PRECIO_DE_LA_RESERVA: ReglaOperativa = {
  que: '¿De dónde sale el importe?',
  formula: '✅ de la tarifa · 🔵 precio pactado (con su motivo) · ⚠️ no cuadra con la tarifa',
  nota: 'Se rehace la cuenta con la tarifa y se compara con el importe guardado. **⚠️ quiere decir que no '
    + 'consta como pactado**: o se corrige la reserva o se anota el motivo. **Menos de 1 € de diferencia es '
    + 'redondeo** y no avisa. El ⚠️ **se pincha** y abre la ficha con la tarifa. En la **ventana de Pagos** de cada '
    + 'reserva están las dos cuentas y los botones para **ver la tarifa, anotar el pactado o corregir**. No se compara el Arenal (lo pone '
    + 'SOC) ni las estancias que **acabaron antes de 2026**; las que entran en 2025 y siguen en 2026, sí.',
}

// lib/pegarReservas.ts — analizaCobro (asiento); lib/cobrosSinAsiento.ts
const NUM_ASIENTO: ReglaOperativa = {
  que: 'Nº de asiento',
  formula: 'el concepto del recibo del banco («AL106 30/11-31/12») · los de Airbnb: el huésped y su estancia («Diana+2 05/11-14/11»)',
  nota: '**Ningún cobro sin asiento.** Al soltar el recibo en la Entrada rápida se toma **solo del concepto** y se '
    + 'puede corregir antes de guardar. Si no lo trae, el cobro **sale en rojo en el Dashboard** hasta que se '
    + 'escribe. **Airbnb**: entra como «AIRBNB» y, al **unirlo a su estancia**, pasa a ser el **nombre del huésped, +acompañantes '
    + 'y las fechas**. Los antiguos llevan la **fecha del ingreso + el apartamento** («011226106»).',
}

// ─── Una por pantalla ─────────────────────────────────────────────────────────

export const OPERATIVA_DASHBOARD: ReglaOperativa[] = [
  {
    // components/Pendientes.tsx, lib/pendientes.ts
    que: 'Pendientes',
    formula: 'lo que queda por hacer, en el orden en que se apuntó',
    nota: 'La lista es **de Luis**: solo entra lo que él diga. **«Hecho»** lo pasa abajo, a «Hechos», con la fecha y quién; **«Deshacer»** lo devuelve. Nada se borra.',
  },
  {
    // pages/Dashboard.tsx — monthIncome
    que: 'Cobrado este mes',
    formula: 'cobros recibidos con FECHA de pago en este mes',
    nota: 'Aquí cuenta la fecha del pago, **no el mes contable** que usa Cobros, así que pueden no coincidir.',
  },
  {
    // pages/Dashboard.tsx — netYear
    que: 'Neto del año',
    formula: 'cobrado del año − reparaciones del año',
    nota: '**Solo resta reparaciones**. El resultado con todos los gastos está en Analítica.',
  },
  {
    // pages/Dashboard.tsx — vencidas
    que: 'Cobros vencidos',
    formula: 'estancia TERMINADA, sin cobrar del todo, desde 2026',
    nota: 'Las de la agencia salen en **Reclamaciones**, no aquí. Menos de **1 €** es redondeo y no avisa. '
      + 'Lo que aún no ha terminado no es un aviso: es lo normal.',
  },
  ENTRADA_RAPIDA,
  SIN_GRABAR,
  RESPUESTA_RESERVAS,
  MENSAJE_RESERVA,
  COBRO_EFECTIVO,
  FECHAS_DEL_COMPROBANTE,
  {
    // lib/conformidades.ts
    que: 'Conformidades por enviar',
    formula: 'reserva pegada en la Entrada rápida + 2 horas',
    nota: 'A las **2 horas** de entrar una reserva (salvo las de Airbnb) sale aquí y como **globo rojo en el icono '
      + 'de Alquileres del hub**. «Ir a enviar» abre su ficha; se quita **sola al mandarla** '
      + 'por correo o WhatsApp, y también **si la agencia ya la ha pagado**: si cuadra, no hay más que hacer; si pagó de menos, '
      + 'pasa a **Reclamaciones**; si pagó de más, a **«cobrado de más»**. Las de más de **31 noches** se pagan por meses y '
      + 'siguen pidiendo conformidad hasta estar cobradas enteras. '
      + 'El globo del hub se pone al día al abrir Alquileres en ese ordenador. Al **entrar en la app** salta además '
      + 'la ventana «Conformidad pendiente de enviar»: **«Ir a enviar»** abre la ficha con sus dos pestañas (cuadre y conformidad) para revisarla y pregunta si quieres '
      + 'añadir una nota; **«Ahora no»** la calla hasta la próxima vez que entres.',
  },
  LISTADO_RECLAMACIONES,
  {
    // components/AvisoReclamaciones.tsx, lib/reclamaciones.ts
    que: 'Reclamaciones',
    formula: 'cobrado − lo que toca (tarifa u oferta; si es pactado, el importe de la reserva)',
    nota: 'Ventana **roja** al entrar, y barra roja en esta pantalla para volver a abrirla. Lleva **solo lo que hay que '
      + 'reclamar**: cuando se ha cobrado menos de lo que toca. Los **errores** (importe por corregir, pagado de más, ¿precio pactado?) '
      + 'van abajo, en los **avisos en rojo**: cada reserva sale en un solo sitio. '
      + 'Al pinchar una se abre su cuadre y, **al cerrarlo, vuelve la ventana** donde la dejaste, hasta que pulses **«Ahora no»**. '
      + 'Salen las que **entraron desde 2026**, sin el Arenal; menos de 1 € no cuenta. Lo que falta solo sale cuando ya tocaba: la estancia '
      + 'terminó, **ya está en su último mes**, es de 31 noches o menos y pasaron **5 días** de la entrada, lo cobrado no llega a las noches ya '
      + 'dormidas, o hay **NOTAS en el cuadre**. Las de la Entrada rápida de hasta 31 noches que la agencia **ya pagó de menos** salen '
      + '**enseguida**, aunque falten pocos euros. Al enviar el cuadre por correo o WhatsApp queda **sola** «esperando el '
      + 'pago» y pasa **a azul**: solo su línea en la ventana. **Arriba** salen las que faltan por enviar y **debajo** las que esperan el pago. La **cabecera** de la ventana y la **franja del Dashboard** son **siempre rojas** mientras quede algo sin cobrar, '
      + 'y no salta en **35 días**; si al final no lo mandaste, en su cuadre **«No se llegó a enviar»** '
      + 'la vuelve a poner en rojo. Cada una **se quita sola** cuando cuadra, o si se anota como **precio pactado** '
      + 'y lo cobrado es ese importe.',
  },
  {
    // components/RevisionAutomatica.tsx, lib/revision.ts
    que: 'Revisión automática',
    formula: 'todas las reservas y cobros, cada vez que se entra; avisa de lo que toca 2026 en adelante',
    nota: 'En **verde**, no hay errores de apunte; en **rojo**, cuántos hay, y al pincharla sale la lista. Mira: **noches** que no son las '
      + 'de las fechas; **precio base − descuento + limpieza** que no da el importe (el **−10 % por efectivo** ya se cuenta); cobro de **otro apartamento** o de una reserva '
      + 'que no existe; cobro **sin fecha** o con fecha **futura**; **asiento** cuya fecha va a más de 20 días de la del cobro; el **mismo '
      + 'asiento e importe** en dos cobros; y la **misma estancia dos veces** o dos que se pisan. **«Ver»** abre la reserva o Cobros. '
      + '**«Está bien»** lo quita para siempre y queda en el Registro; **no cambia ningún importe ni fecha**. No repite lo que ya sale en '
      + '**Reclamaciones** ni en los **avisos en rojo**, y no sabe si un precio se pactó.',
  },
  {
    // components/FondoCuadre.tsx, lib/reclamaciones.ts — LIMITE_FONDO
    que: 'Fondo de cuadre',
    formula: 'suma de (cobrado − lo que toca) de las estancias terminadas con 15 € o menos de diferencia, más las regularizadas',
    nota: 'Las diferencias **pequeñas, de más o de menos**, no se persiguen: **no dan aviso** y se suman aquí, en un solo '
      + 'saldo. Se pincha para ver cada una. **No cambia ningún importe** ni cobro. No entran el Arenal, las que llevan **NOTAS en el '
      + 'cuadre** ni las de la Entrada rápida **pagadas de menos** (esas se reclaman) ni las que tienen mal el importe de la reserva (esas se corrigen). Una limpieza de **40 €** queda fuera. '
      + 'Entran también, **de cualquier importe**, las que se **regularizan** desde su ficha (errores, fuera de fecha, tarifa mal '
      + 'calculada, descuento puntual…), marcadas «Regularizada» con su motivo.',
  },
  {
    // components/CorregirTarifaAno.tsx, lib/tarifaAnoSiguiente.ts
    que: 'Tarifa de otro año',
    nota: 'Hasta el 06/11/2026 algunas reservas se calcularon con la tabla de Precios del **año siguiente**, y del 06/11 '
      + 'al 17/11/2026 las de noviembre y diciembre con la del **invierno pasado**. El aviso '
      + 'ámbar las enseña con su **importe correcto** y lo ya cobrado; se corrigen **solo las que dejes marcadas** '
      + '(el pendiente se ajusta y queda en el Registro). Las de precio pactado no salen.',
  },
  PRECIO_DE_LA_RESERVA,
  {
    // pages/Dashboard.tsx — AvisoRojo
    que: 'Avisos en rojo',
    formula: 'cobros repetidos · cobros sin asiento · cobros sin reserva · reservas anuladas con cobros · cobros vencidos · cobrado de más · importes que no cuadran con la tarifa',
    nota: 'Son los **errores por corregir**; lo que hay que cobrar está en **Reclamaciones**. En los importes que no salen '
      + 'de la tarifa dice también **lo cobrado** y qué hacer: corregir el importe o anotarlo como precio pactado. '
      + 'Van **por apartamento**, en el orden de la casa. **Se pinchan** y abren el cuadre de la estancia para '
      + 'corregirlo. **Se van solos** en cuanto queda corregido.',
  },
  {
    // components/AvisoCobrosSinReserva.tsx, lib/cobrosSinReserva.ts
    que: 'Cobro sin reserva',
    nota: 'Los de **Airbnb (Arenal 2B)** entran así, y también lo apartado en un cuadre («Un cobro, o una parte, no '
      + 'es de esta reserva»): en ese caso salen las estancias de **todos los apartamentos**. Se elige la estancia y **«Unir a esa estancia»**, o '
      + '**«Dejarlo sin reserva»**. **Nunca se une solo.**',
  },
  NUM_ASIENTO,
  {
    // components/AvisoCobroRepetido.tsx, lib/cobrosRepetidos.ts
    que: 'Cobro repetido',
    formula: 'misma reserva · mismo importe · misma fecha (o alguno sin fecha)',
    nota: '**«Quitar este»** borra el que sobra; **«No están repetidos»** deja los dos. Con **fechas, asientos o meses distintos no avisa** '
      + '(una mensualidad igual cada mes no es un repetido).',
  },
  {
    // components/AvisoLimpieza50.tsx, lib/limpieza50.ts
    que: 'Limpieza a 50 € (agencia)',
    formula: 'reservas de la agencia metidas en la app desde el 18/11/2026 → limpieza 50 €',
    nota: 'Acuerdo con **Nazaret** (WhatsApp del 11/12/2026). Cuenta el **día en que se metió la reserva**. Las que '
      + 'llevan **40 €** salen en **ámbar**; **«Corregir las marcadas»** sube la limpieza a 50 € y los **10 €** quedan '
      + '**pendientes de cobro** para reclamarlos, con el **texto del acuerdo en las NOTAS** del cuadre. **Nunca se corrige solo.** No cuenta el **Arenal**, el **Piso 3** '
      + '(sin limpieza) ni las **prolongaciones**.',
  },
  {
    // components/AvisoSolapes.tsx
    que: 'Reservas que se pisan',
    nota: 'El aviso **vuelve a salir cada vez** hasta que no quede ninguna. Se arregla anulando la que sobra.',
  },
  {
    // components/AlertasDescuadre.tsx
    que: 'Descuadres con el Excel',
    nota: 'Solo avisan: **no cambian ninguna cifra** de la aplicación.',
  },
  {
    // components/CopiaAutomatica.tsx, lib/copiaAutomatica.ts
    que: 'Copia de seguridad',
    formula: 'se hace sola al abrir la app, a los 15 días de la última',
    nota: 'Se guarda en **Descargas** y se manda **por correo a ofipapelsl@ y compras@ofipapelsl.com**; sale un aviso abajo. '
      + 'Lo que se borra por error **no se puede recuperar** sin ella.',
  },
  {
    // pages/Dashboard.tsx — isPriceRenewalMonth
    que: 'Renovación de precios',
    nota: 'Cada **enero** se avisa de que toca revisar la lista de Precios.',
  },
]

export const OPERATIVA_PLANNING: ReglaOperativa[] = [
  {
    que: 'Qué día ocupa una estancia',
    formula: 'desde la entrada hasta la noche anterior a la salida',
    nota: 'El **día de salida queda libre**: puede entrar otro ese mismo día.',
  },
  {
    que: 'La marca 🏷️',
    nota: 'La estancia va a precio de una tarifa de oferta. En **ámbar**, hay oferta para ese mes pero el '
      + 'importe no sale de ella (se pactó a mano o la reserva es anterior).',
  },
]

export const OPERATIVA_EDIFICIOS: ReglaOperativa[] = [
  {
    // pages/Edificios.tsx — estadoDe()
    que: 'Las ventanas',
    formula: 'encendida: ocupado · ▲ entra ese día · ▼ sale ese día',
    nota: 'El día de salida el piso ya no cuenta como ocupado.',
  },
  {
    // pages/Edificios.tsx — estadoDe(), debe
    que: 'Sin cobrar',
    formula: 'estancias TERMINADAS desde 2026 y sin cobrar del todo',
    nota: 'Sale arriba, junto al título, y en la ficha de cada ventana. En el dibujo ya no lleva marca.',
  },
  {
    que: 'La furgoneta de limpieza',
    nota: 'Sale los días con salidas. Al pincharla se ven las de ese día y las de los 7 siguientes.',
  },
  {
    que: 'De dónde sale',
    nota: '**No calcula ni guarda nada**: lo dibuja de Reservas y Cobros. Si algo no cuadra aquí, no cuadra allí.',
  },
]

export const OPERATIVA_RESERVAS: ReglaOperativa[] = [
  PRECIO,
  TRAMO,
  OFERTA,
  LIMPIEZA,
  TEMPORADA,
  {
    // lib/priceCalc.ts — calcTotal()
    que: 'Total de la reserva',
    formula: 'base × (1 − descuento %) + limpieza',
  },
  {
    // pages/Reservations.tsx — pactado; components/AplicarOferta.tsx
    que: 'Precio pactado',
    nota: 'El importe lo pone la persona y **no se recalcula solo**. Al editar una reserva guardada se '
      + 'entra siempre así. Solo lo cambia una oferta si se marca en «Aplicar a las reservas».',
  },
  {
    // pages/Reservations.tsx — verTarifa()
    que: 'La ficha de la reserva',
    nota: 'Entrada, salida y **noches** van en la misma línea. **Pincha «Precio base»**, o la línea de cada temporada, '
      + 'para ir a **su tarifa en Precios**; «← Volver» vuelve a la ficha. Si hay cambios sin guardar, pregunta antes.',
  },
  PRECIO_DE_LA_RESERVA,
  {
    // lib/solapes.ts
    que: 'Reservas que se pisan',
    formula: 'mismo apartamento y al menos una noche en común, de hoy en adelante',
    nota: 'Una salida y una entrada **el mismo día NO se pisan**. Lo de años pasados no se avisa.',
  },
  {
    // components/PegarWhatsApp.tsx — anular
    que: 'Anulaciones',
    nota: 'Anular **no borra nada**: la reserva se queda con sus cobros y su historial, y sale del planning. '
      + 'Si tenía dinero cobrado, **avisa en rojo en el Dashboard** hasta que se devuelve o se pasa a otra reserva '
      + 'y se pulsa **«Ya está resuelto»** en su ficha (desde 2026).',
  },
  {
    // components/PegarWhatsApp.tsx
    que: 'Pegar desde WhatsApp',
    nota: '**Nada se guarda sin enseñarlo antes.** Entiende avisos de reserva, anulaciones, prolongaciones y justificantes de cobro.',
  },
  {
    // lib/pegarReservas.ts — analizaProlongacion; lib/prolongacion.ts; components/PegarWhatsApp.tsx — prolongarReserva
    que: 'Prolongaciones (PEGA AQUÍ)',
    formula: 'misma temporada: noches nuevas × precio por noche de la estancia; otra temporada: su tarifa, con el tramo de la estancia entera',
    nota: 'Se pega el WhatsApp de la agencia tal cual: «El cliente del 105 **prolonga** estancia hasta el 15/12/26» '
      + '(también «amplía», «alarga», «extiende», «se queda hasta»). Busca la reserva de ese apartamento que está dentro, '
      + 'enseña la cuenta de las noches nuevas y el importe nuevo, lo cobrado y lo que queda, y **no guarda hasta pulsar '
      + '«Prolongar»**. Es **la misma reserva**: el planning sigue seguido y la **limpieza no se cobra otra vez**. En el '
      + 'cuadre sale el cuadro «Parte de la estancia»: la **estancia inicial** y cada **prolongación** con su importe, lo cobrado '
      + '(transferencia en azul, efectivo en rojo) y su **saldo**. Lo ya cobrado va primero a la estancia inicial; lo que se '
      + 'cobra en efectivo con «💶 Cobrado en efectivo» va a su parte. Si se pisa con otra reserva, no deja.',
  },
  {
    // lib/pegarReservas.ts — analizaCobro (deAirbnb); components/PegarWhatsApp.tsx — reservaDelCobro
    que: 'Cobro de Airbnb (Arenal 2B)',
    formula: 'AIRBNB PAYMENTS LUXEMBOURG S.A. → transferencia del Arenal 2B',
    nota: 'Se pega o se suelta el **detalle del movimiento del BBVA**. Se anota **sin reserva** y sale en rojo en el '
      + '**Dashboard** hasta que se **une a su estancia** (se propone la más probable, nunca se une sola) o se deja '
      + 'sin reserva. **El Arenal no tiene tarifa** (115 €/noche con los descuentos de Airbnb, lo lleva SOC): '
      + 'su reserva lleva **el importe de la captura de Airbnb** («304,64 € Total por 5 noches»). Si se suelta la captura '
      + 'de una reserva que ya está, sale **«Poner el importe de Airbnb»**. Sin captura entra **sin importe** y, al '
      + 'unirle el cobro, toma **el neto que ha llegado**.',
  },
  ENTRADA_RAPIDA,
  SIN_GRABAR,
  RESPUESTA_RESERVAS,
  MENSAJE_RESERVA,
  COBRO_EFECTIVO,
  FECHAS_DEL_COMPROBANTE,
  NUM_ASIENTO,
  {
    // components/ImportarReservas.tsx
    que: 'Cargar calendario',
    nota: '**Sustituye** las reservas de los años que trae el fichero, y las pone a precio de tarifa.',
  },
  {
    // lib/importarAirbnb.ts — ver CLAUDE.md
    que: 'Informe de Airbnb (Arenal)',
    nota: 'Se guarda **el neto**, que es lo que llega al banco. No inventa cobros: una estancia terminada '
      + 'sin transferencia queda pendiente, para reclamarla a la gestora.',
  },
]

export const OPERATIVA_PRECIOS: ReglaOperativa[] = [
  {
    // index.css (hoja-nueva), pages/Prices.tsx
    que: 'Imprimir / PDF',
    nota: '**Cada temporada en su hoja** (verano e invierno) y **cada oferta en otra**. Nunca se parte una tabla entre dos hojas.',
  },
  {
    // pages/TarifaRealEstate.tsx
    que: 'Lista para Real Estate',
    nota: 'El botón de arriba abre **la lista como el Excel de la agencia**: dos listas por cara de A4 apaisado. '
      + 'Cada tabla de esta pantalla lleva **su temporada** (o su oferta) en la cabecera.',
  },
  PRECIO,
  TRAMO,
  OFERTA,
  LIMPIEZA,
  TEMPORADA,
  {
    // lib/priceCalc.ts — calcPrices()
    que: 'Precios de los canales',
    formula: 'web (publicar) = (base + limpieza) × 1,30 · cada comisión = (base + limpieza) × 15 %',
    nota: '**Pacto con Real Estate desde el 18/11/2026** (Invierno 2026/27 en adelante): las dos comisiones van **sobre base + limpieza**, '
      + 'la limpieza (**50 €**) va **dentro de la web** y **sin IGIC**. Ejemplo: (595 + 50) × 1,30 = **838,50 €**. El **Piso 3** no lleva '
      + 'limpieza: base × 1,30. Las tablas anteriores (Verano 2026, Invierno 2025/26) siguen con la cuenta de antes: '
      + 'comisiones solo sobre la base y la limpieza (40 €) aparte.',
  },
  {
    // lib/booking.ts — precioNuestro(), components/CompararBooking.tsx, components/AvisoBooking.tsx
    que: 'Comparar con Booking',
    formula: 'diferencia = precio de Booking − web de 1 semana, y web = (base + limpieza 50 €) × 1,30',
    nota: '**Siempre 7 noches**, con la tarifa de esas fechas (**la oferta, si ese mes la tiene**; si el año aún no tiene tarifa, '
      + 'la última de esa temporada). Lo nuestro va **con la limpieza dentro y sin IGIC** (pacto con Real Estate). El precio de Booking **lo mira y apunta Claude**: '
      + '«Comprobar con Claude» lo abre con el encargo escrito y **solo hay que pulsar Enter** (también se puede apuntar a mano). '
      + '«Imprimir / PDF para la agencia»: **una temporada por hoja**, con el desglose desde el neto y **sin fechas de consulta**. '
      + '**Una vez al mes**: si en el mes no hay ninguno apuntado, sale el aviso al entrar. El Piso 3 y el Arenal no están en Booking.',
  },
  {
    que: 'Directo / VIP-B',
    formula: 'precio de 1 mes − 10 %',
    nota: 'El descuento es **con pago al contado** (desde el 14/04/26). **No se publican en la web.**',
  },
  {
    // lib/priceCalc.ts — calcExtension()
    que: 'Prolongaciones',
    formula: 'precio contratado ÷ días × días extra',
  },
  {
    // lib/priceCalc.ts — getApartmentType()
    que: 'Tipo de cada apartamento',
    formula: '402: ático · P3: 3 dormitorios · 106, 203, 204: 2 dormitorios · el resto: 1 dormitorio',
  },
  {
    // pages/Prices.tsx — creaTarifa()
    que: 'Un año nuevo',
    nota: '**Nunca arranca en blanco**: se copia la tarifa del año anterior.',
  },
]

/** pages/TarifaRealEstate.tsx, lib/tarifaRealEstate.ts */
export const OPERATIVA_TARIFA_RE: ReglaOperativa[] = [
  {
    que: 'Qué es',
    nota: 'La lista de precios **para Real Estate (Nazaret)**, como el Excel «TARIFA ALQUILERES (Reale State)». '
      + '**Sale sola de la tabla de Precios**: lo que se cambie allí, sale aquí. Aquí no se toca nada.',
  },
  {
    que: 'Hojas',
    nota: '**Dos listas por cara** de A4 apaisado: la primera, **verano e invierno**; después **las ofertas, de dos en dos**, '
      + 'por orden de fecha. Entran las ofertas de mayo a diciembre del año elegido y de enero a abril del siguiente.',
  },
  {
    que: 'Columnas',
    formula: 'Total propiedad = precio + limpieza · Real Estate = Booking = (precio + limpieza) × 15 % · '
      + 'Web publicar = (precio + limpieza) × 1,30 · Total € día = (precio + Real Estate + limpieza) ÷ días',
    nota: '**Pacto desde el 18/11/2026**: comisiones sobre **precio + limpieza (50 €)** y la limpieza **dentro de la web** («incl.»). '
      + 'Las listas anteriores (Verano 2026, Invierno 2025/26) siguen con las comisiones solo sobre el precio y la limpieza aparte. Al lado del precio va **el del año anterior**; '
      + 'en una oferta, **la tarifa general** de ese mes. Arriba de cada tipo, la **subida media**.',
  },
  {
    que: 'Directo +1 mes',
    formula: 'precio de 1 mes − 10 %',
    nota: '**Pago en efectivo**; no lleva comisiones ni se publica.',
  },
  {
    que: 'Revisado',
    nota: 'Lleva **la fecha del día en que se imprime**: la app no guarda cuándo se revisó la tarifa.',
  },
  {
    que: 'Temporadas',
    nota: '**Verano: de mayo a septiembre. Invierno: de octubre a abril** (las de la app, no las del Excel antiguo). '
      + 'El **Invierno 2026/27** es la tabla «Invierno 2027» de Precios.',
  },
]

export const OPERATIVA_COBROS: ReglaOperativa[] = [
  FECHAS_DEL_COMPROBANTE,
  NUM_ASIENTO,
  {
    // index.css (hoja-nueva), pages/Collections.tsx
    que: 'Imprimir / PDF',
    nota: 'En «Trimestres» sale **cada trimestre en su hoja**. Nunca se parte una fila entre dos hojas.',
  },
  {
    // lib/recordado.ts — useVuelveALaAltura
    que: 'Al entrar y al volver',
    nota: 'Al entrar por el menú, Cobros se abre con la última vista elegida y **en el mes en curso** (en «Trimestres», en su '
      + 'trimestre). Con **«← Volver»**, a la misma altura en que se dejó. Por apartamento, empieza arriba.',
  },
  {
    // lib/mesContable.ts
    que: 'Mes del cobro',
    formula: 'cada pago cuenta en el mes de la reserva que paga, no en el de la fecha del pago',
    nota: 'La reserva de diciembre pagada el 5 de enero **cuenta en diciembre**, como lo declara la asesoría. '
      + 'Los cobros del Excel, en su mes contable.',
  },
  {
    // pages/Collections.tsx — CobrosPorReserva
    que: 'Resto pendiente',
    formula: 'importe de la reserva − lo cobrado hasta el final de ese mes',
    nota: 'Es lo que **quedaba a final de cada mes**, así que baja según se cobra. Cuenta también lo cobrado en años anteriores.',
  },
  LIMPIEZA,
  {
    // lib/devengo.ts — partesDeAlojamiento(), devengoDelMes()
    que: 'La cifra «mes»',
    formula: 'alojamiento ÷ noches totales × noches del mes (+ limpieza si es el mes de entrada)',
    nota: 'Lo que le toca a cada mes por sus noches. Si la estancia **pisa dos temporadas**, cada noche va al precio '
      + 'de la suya. Las de todos los meses **suman el importe** de la reserva.',
  },
  {
    // pages/Collections.tsx — Estado
    que: 'Las señales del estado',
    formula: '✓ cubierto · ◆ prepago · — en curso o sin entrar · −cifra: lo que falta · +cifra: cobrado de más',
    nota: 'Se compara lo cobrado con lo que toca **acumulado hasta ese mes**, no mes contra mes. Pagada justa es ✓. '
      + '**◆ no es una diferencia**: es que van pagando por delante de las noches pasadas. '
      + 'El **último mes de la estancia** dice siempre el **saldo final**, aunque el inquilino no haya salido: '
      + '✓ si cuadra, **−cifra** si falta (se **reclama a la agencia** y sale en «Reclamaciones» desde ese mes) '
      + 'y **+cifra** si se cobró de más. Debajo de la cifra, **«F. cuadre»** si la diferencia fue al **fondo de cuadre** '
      + '(pequeña o regularizada: **no se reclama**) y **«Regularizada»** si se regularizó pero el fondo no la suma '
      + '(estancias que entraron antes de 2026).',
  },
  {
    // pages/Collections.tsx — vencidas / porVenir
    que: 'Qué es un descubierto',
    formula: 'estancia TERMINADA y sin cobrar del todo',
    nota: 'Lo que está en marcha o por venir no lo es: va aparte y plegado.',
  },
  {
    // pages/Collections.tsx — esEfectivo()
    que: 'Transferencia o efectivo',
    formula: 'lo que diga la forma de pago del cobro; si no la trae, efectivo cuando la reserva es directa',
  },
  {
    // lib/priceCalc.ts — calcIGIC(); pages/Collections.tsx
    que: 'IGIC',
    formula: 'IGIC = importe × 7 % · Total con IGIC = importe + IGIC',
  },
  {
    // components/CeldaDesglose.tsx, components/FichaCuadre.tsx
    que: 'Ver el cuadre de una estancia',
    nota: 'Pincha el **cuadradito «+»** delante del importe (todos en la misma línea) para verlo (se cierra con otro clic, fuera o con Esc; '
      + '**pasar el ratón no abre nada**); **pincha** en la cifra o en el recuadro para '
      + 'abrir la ficha, imprimirla o enviarla a la agencia **por correo o por WhatsApp**. Por correo, **el cuadro va '
      + 'copiado**: sale un **aviso azul** que lo recuerda y, con «Abrir el correo», se abre Outlook; ahí, clic **encima de «Saludos»** y **Ctrl + V**. Por WhatsApp va **como imagen**: '
      + 'sale «Compartir», se elige **WhatsApp** y el contacto (si no sale, la imagen queda en **Descargas** y se '
      + 'adjunta con el clip). **La tarifa en azul '
      + 'lleva a Precios**. Al imprimir sale **solo la ficha**, en una hoja. Si se abre la reserva desde la ficha, '
      + '**al cerrarla se vuelve a la ficha**.',
  },
  {
    // components/FichaCuadre.tsx — modelo 'conformidad'
    que: 'Conformidad de la reserva',
    nota: 'Segunda pestaña de la ficha, para mandar a la agencia **cuando envía una reserva**: precio, noches y '
      + 'desglose por mes, **sin cobros, resto ni diferencia** y sin la comparación con la tarifa. Si el precio es '
      + 'pactado, dice **el importe, la fecha y con quién** se pactó. Lleva un **mensaje para la agencia que se '
      + 'queda guardado** hasta que se cambie (en este ordenador) y, dos líneas más abajo, **NOTAS** de esa reserva, '
      + 'que **no se guardan**.',
  },
  {
    // components/CuadroEstancia.tsx — conWeb
    que: 'Web (publicar)',
    formula: 'tarifa del tramo + 15 % inmobiliaria + 15 % reserva (la misma columna verde de Precios)',
    nota: 'Columna verde de la ficha, **de orientación** para ti y para la agencia. La casilla «Incluir el precio '
      + 'Web (publicar)» la pone o la quita, también en lo que se imprime o se manda; se recuerda en este ordenador. '
      + 'Al pinchar la tarifa, Precios marca la fila y dice **INVIERNO o VERANO** y el año.',
  },
  PRECIO_DE_LA_RESERVA,
]

/**
 * La Operativa que va **dentro** de la ficha (Luis, 13/11/2026: «no hay
 * operativa que te explique que si te sitúas en el precio vas a la tarifa»).
 * Es lo mismo que en Cobros, pero a mano donde se usa.
 */
export const OPERATIVA_FICHA: ReglaOperativa[] = [
  {
    // components/CuadroEstancia.tsx — onTarifa
    que: 'El precio de la tarifa',
    nota: '**Pincha el precio de «Tarifa»** (en azul) y vas a **Precios** con esa fila marcada y la temporada '
      + '(**INVIERNO o VERANO**) y el año. Allí está también el precio **Web (publicar)**. Con **«← Volver»** '
      + 'regresas a esta ficha. La casilla **«Temporada»** va en color: **invierno en azul** y **verano en naranja** '
      + '(si la estancia pisa las dos, salen las dos).',
  },
  {
    // lib/priceCalc.ts — PRECIO_DE_FUERA; components/CuadroEstancia.tsx — precioNoche
    que: 'El Arenal 2B: sin tarifa',
    formula: 'precio por noche = neto que paga SOC ÷ noches',
    nota: '**El Arenal no se rige por las tarifas** de la casa **ni por las de oferta**, y no está en Precios: el precio lo pone '
      + 'SOC por Airbnb. En su ficha, la casilla «Precio» y la operativa dan **el neto ÷ las noches**, y no sale «Web (publicar)».',
  },
  {
    // lib/cuadreEstancia.ts, components/FichaCuadre.tsx — ponerTarifa()
    que: 'Con qué importe se cuadra',
    formula: 'diferencia = cobrado − (alojamiento por tarifa + limpieza)',
    nota: 'Si el importe guardado **no sale de la tarifa** ni consta como **precio pactado**, el cuadre, la conformidad y lo '
      + 'que se envía van **con la tarifa**, y en amarillo se dice lo que hay guardado. En **«¿Qué pasa con este importe?»** se '
      + 'decide: **«Reclamar…»** deja en la reserva el importe de la tarifa y, si la estancia ya tenía que estar pagada, pasa a '
      + '**Reclamaciones**; o **«Es un precio pactado»**, con su motivo, y se cuadra con lo pactado. Hasta que se decide, '
      + '**la reserva no cambia**: Reservas y Cobros siguen con el importe guardado.',
  },
  {
    // components/CuadroEstancia.tsx — conWeb
    que: 'Web (publicar)',
    formula: 'tarifa del tramo + 15 % inmobiliaria + 15 % reserva',
    nota: 'Columna verde, **de orientación** para ti y para la agencia. La casilla «Incluir el precio Web '
      + '(publicar)» la pone o la quita, también en lo que se imprime o se manda.',
  },
  {
    // components/TarifaParaEnviar.tsx — conTarifa
    que: 'Incluir la tarifa',
    nota: 'Con la casilla **«Incluir la tarifa de la que sale el importe»** va debajo del cuadro **la tabla de la '
      + 'tarifa sola** (sin la pantalla de Precios), con el **tramo aplicado marcado**, la temporada y el año. Entra '
      + 'en la imagen de WhatsApp, el correo y el papel. **Por defecto no va**: se marca cada vez que haga falta.',
  },
  {
    // components/FichaCuadre.tsx — apuntaEnvio
    que: 'Enviar la conformidad o la reclamación',
    nota: 'Se da por **enviada sola**, sin preguntar: con **WhatsApp**, al elegirlo en «Compartir» (si cancelas, o si el navegador solo guarda la imagen en Descargas, **sigue '
      + 'pendiente**); con el **correo**, al pulsar «Abrir el correo». La conformidad deja de avisar y la reclamación pasa a '
      + '**azul**; queda en el Registro quién y cuándo. La app **no ve si al final le diste a Enviar**: si no lo mandaste, '
      + '**«No se llegó a enviar»** lo deshace. El cuadre de una reserva sin nada que reclamar se manda igual, pero no cuenta como reclamación.',
  },
  {
    // components/FichaCuadre.tsx — tono; index.css
    que: 'El color de lo que se manda',
    formula: 'azul = conformidad · naranja = reclamación',
    nota: 'La **conformidad** va en **azul** y la **reclamación** en **naranja**, para distinguirlas de un vistazo: en la ficha, en la '
      + 'imagen de WhatsApp (con marco), en el correo y en el papel. La imagen se ensancha sola para que **la cabecera se vea en el chat** sin abrirla y la tabla salga entera. Un cuadre **sin nada que reclamar** va sin color. No tiene que ver '
      + 'con el **azul** de las reclamaciones ya enviadas en su ventana, ni con el naranja de la casilla **Verano**.',
  },
  {
    // components/CuadroEstancia.tsx — aunEnPlazo
    que: 'Pendiente o falta por cobrar',
    formula: 'plazo de cobro = entrada + 5 días',
    nota: 'La agencia suele pagar **a los 5 días de la entrada**. Hasta ese día, lo que falta sale en **ámbar** como '
      + '**«pendiente de cobro»**; pasado sin cobrar, en **rojo** como **«falta por cobrar»**. (El Dashboard y Cobros '
      + 'avisan aparte, cuando la estancia ha terminado.)',
  },
  {
    // components/CuadroEstancia.tsx — resto
    que: 'Resto pendiente',
    formula: 'importe de la reserva − lo cobrado hasta ese pago',
    nota: 'Sale **solo en la línea del mes en que hay un pago** y en **Totales**, que es lo que falta de toda la estancia. Un mes '
      + 'sin pagos va **en blanco**, para que no parezca que falta dos veces. En negativo, cobrado de más.',
  },
  {
    // components/CuadroEstancia.tsx — FechasDeIngreso
    que: 'Fecha de los ingresos',
    nota: 'Debajo de cada importe de **Transferencia** o **Efectivo** va la **fecha del ingreso** («16 oct 2026»), para que '
      + 'la agencia lo encuentre en su banco. Si en el mes hubo varios, cada uno con su fecha y su importe. Sale '
      + 'también en el correo, WhatsApp y el papel.',
  },
  {
    // components/FichaCuadre.tsx — notaCuadre
    que: 'NOTAS del cuadre',
    nota: 'El **motivo de lo que se reclama**. Van en el correo, la imagen de WhatsApp y el papel, y **se guardan** en '
      + 'la reserva. **Escribir aquí cuenta como «se reclama»**: para no reclamar, usa **Regularizar**.',
  },
  {
    // components/AjustesEstancia.tsx — descontar()
    que: 'La agencia descuenta un gasto del pago',
    formula: 'transferencia recibida = saldo cobrado − recibo; el recibo va también a Gastos',
    nota: 'Es **otra cosa que Regularizar**: para cuando la agencia paga algo **nuestro** (una **reparación urgente**…) y nos '
      + 'lo **resta del pago** de una reserva. Se pone el **importe**, la **fecha** y el **motivo** (qué se reparó, el recibo). '
      + 'El recibo **cuenta como cobrado** de la reserva. En el cuadro, debajo de la Diferencia: **«Saldo cobrado»**, '
      + '**«🔧 Descuento recibo»** en negativo y **«Transferencia recibida»** (lo que llegó al banco). Ejemplo: 805 de '
      + 'reserva, 735 cobrado, −70 de diferencia a regularización; saldo cobrado 735 − 25 de recibo = **710 recibidos**. '
      + 'Sí sale al enviar a la agencia. A la vez se apunta en **Gastos** '
      + 'del apartamento como «otro», con el motivo (allí se le puede poner el IGIC si el recibo lo trae). **«Quitar»** borra '
      + 'los dos. Queda en el **Registro**.',
  },
  {
    // components/AjustesEstancia.tsx — prolongar()
    que: 'Prolongar o acortar la estancia',
    formula: 'prolongar: misma temporada al precio por noche de la estancia, otra temporada a su tarifa; acortar: por tarifa (se puede cambiar)',
    nota: 'Para avisos como «el cliente del 105 **prolonga** estancia hasta el 15/12» (lo normal es pegarlo en **PEGA AQUÍ**). '
      + 'Se elige la **nueva salida** y sale la **cuenta de las noches nuevas**: las de la **misma temporada** al **mismo precio '
      + 'por noche** que la estancia, las de **otra temporada** a la tarifa de esa temporada. La **limpieza no se cobra otra vez**. '
      + 'Si se acordó otro precio, se escribe en «Importe». En el cuadre sale «Estancia inicial» + «➕ Prolongación». **No deja '
      + 'guardar** si se pisa con otra reserva del mismo apartamento. El pendiente de cobro se ajusta solo y queda en el **Registro**.',
  },
  {
    // components/FichaCuadre.tsx — regularizar(), lib/reclamaciones.ts
    que: 'Regularizar (no reclamar)',
    formula: 'la diferencia (cobrado − lo que toca) pasa al fondo de cuadre',
    nota: 'Para las diferencias que **no se van a reclamar**: **errores** de apunte, estancias **fuera de fecha** o muy '
      + 'antiguas, **tarifa mal calculada**, un **descuento puntual**… Se escribe el **motivo**, que es **solo para nosotros** '
      + '(no va a la agencia), y queda quién y cuándo. En el cuadro, la **Diferencia** sigue a la vista con **«a regularización»** y el '
      + 'motivo, y debajo el **«Saldo cobrado»** (lo de regularización no sale al imprimir ni al enviar a la agencia). La reserva **sale de los avisos** del Dashboard y de Reclamaciones '
      + 'y su diferencia **suma en el Fondo de cuadre**, marcada «Regularizada». **No cambia ningún importe ni cobro**. '
      + 'Queda en el **Registro** y se puede **deshacer** desde la misma ficha.',
  },
  {
    // components/CobroDeOtraReserva.tsx
    que: 'Un cobro que no es de esta reserva',
    formula: 'lo que entró en el banco no cambia: solo se reparte',
    nota: 'En **«Un cobro, o una parte, no es de esta reserva»** se pasa el cobro entero o una parte (una limpieza '
      + 'atrasada, por ejemplo) a otra reserva de **cualquier apartamento**, con la misma fecha y asiento. Si aún no se '
      + 'sabe de cuál es, se deja **sin reserva**: avisa en rojo en el Dashboard y **no suma en Control de gestoras** '
      + 'hasta que se une a una.',
  },
  {
    // lib/devengo.ts — partesDeAlojamiento()
    que: 'El desglose por meses',
    formula: 'noches del mes × el precio por noche de su temporada',
    nota: 'La limpieza, **una sola vez**, en el mes de entrada.',
  },
  {
    // components/FichaCuadre.tsx — salirA
    que: 'Abrir la reserva',
    nota: 'Abre la reserva para cambiarla; con **«← Volver»** regresas a esta ficha.',
  },
]

export const OPERATIVA_GASTOS: ReglaOperativa[] = [
  {
    // lib/deducible.ts — EXPENSE_DEDUCIBILIDAD
    que: 'Se deducen enteros',
    formula: 'limpieza · lavandería',
    nota: 'Son gastos ligados al propio alquiler.',
  },
  {
    // lib/deducible.ts — EXPENSE_DEDUCIBILIDAD
    que: 'No se deducen',
    formula: 'comisiones · comisión de agencia',
    nota: 'Las comisiones de las agencias son **solo orientativas**: se declara el **neto**, no el bruto.',
  },
  {
    // lib/deducible.ts — EXPENSE_DEDUCIBILIDAD
    que: 'Se deducen por ocupación',
    formula: 'importe × ocupación del mes',
    nota: 'Luz, agua, internet, comunidad, IBI, basura, profesionales y otros: **solo la parte de los días alquilados**.',
  },
  OCUPACION_MES,
  COMISIONES,
  {
    que: 'Comisiones de Airbnb del Arenal',
    nota: '**No se dan de alta como gasto**: el ingreso ya es el neto, y apuntarlas las descontaría dos veces.',
  },
  {
    // components/ImportarExcel.tsx
    que: 'Importar Excel',
    nota: 'Siempre enseña antes **lo que va a entrar y lo que se va a retirar**.',
  },
]

export const OPERATIVA_REPARACIONES: ReglaOperativa[] = [
  {
    // lib/deducible.ts — deducibleReparacion()
    que: 'Lo que se deduce',
    formula: 'importe × ocupación del mes de la reparación',
    nota: 'Es gasto de conservación de la vivienda: **solo la parte de los días alquilados**.',
  },
  OCUPACION_MES,
  {
    // pages/Repairs.tsx — borrado con auditoría
    que: 'Eliminar una reparación',
    nota: 'Pide **motivo y contraseña**, y queda apuntado quién la eliminó y por qué.',
  },
]

export const OPERATIVA_ANALITICA: ReglaOperativa[] = [
  {
    // lib/cuentas.ts — cuentasDe()
    que: 'Ingresos',
    formula: 'si el año tiene Excel de ingresos, el Excel · si no, lo cobrado en la aplicación',
    nota: 'Lo cobrado se cuenta aquí por **fecha de pago**, no por mes contable.',
  },
  {
    // lib/cuentas.ts — EJERCICIO_APP
    que: 'Años anteriores a 2026',
    nota: 'Sin su Excel **no tienen cuentas**: de esos años solo se cargó el histórico de estancias.',
  },
  {
    // lib/cuentas.ts — resultado
    que: 'Resultado',
    formula: 'ingresos − gasto deducible',
    nota: 'Se resta **lo deducible**, no todo el gasto.',
  },
  {
    que: 'Ocupación',
    formula: 'noches ocupadas ÷ días del periodo',
  },
  COMISIONES,
  {
    que: 'Lo que se compara',
    nota: 'Es **el mismo cálculo** que la hoja de Asesoría: las dos tienen que decir lo mismo.',
  },
  {
    // components/LocalesAnalitica.tsx
    que: 'Locales',
    formula: 'beneficio del local = renta facturada − gastos del local · total = resultado viviendas + beneficio locales',
    nota: 'Sale con **todos los apartamentos**; al filtrar uno, no.',
  },
]

export const OPERATIVA_ASESORIA: ReglaOperativa[] = [
  {
    // lib/cuentas.ts — igic
    que: 'IGIC',
    formula: 'ingresos × 7 %',
  },
  {
    // lib/cuentas.ts — cuentasDe()
    que: 'De dónde salen las cifras',
    nota: 'Del **mismo cálculo** que Analítica. Con Excel de ingresos del año, manda el Excel.',
  },
  {
    // lib/mesContable.ts
    que: 'Mes de cada ingreso',
    formula: 'el mes de la reserva que paga, no el de la fecha del pago',
    nota: 'Así **el total del año cuadra con la asesoría**: la reserva de diciembre pagada en enero es de ese año.',
  },
  {
    // lib/compararGestor.ts
    que: 'Comparar con el gestor',
    formula: 'trimestre × inmueble: lo que dice su hoja contra lo cobrado aquí por mes contable',
    nota: '**Solo enseña las diferencias: las cifras de la app no se tocan.** El fichero soltado **queda guardado** en '
      + '«Ficheros guardados» (uno por clase y año: el nuevo sustituye al anterior), con **Comparar**, **Abrir** y '
      + '**Quitar**. Se marcan las que pasan de un céntimo. '
      + '**El Arenal 2B no entra**: lo lleva SOC y va con su informe. **«JUAN XXIII» es el Piso 3.** Un trimestre '
      + 'que el gestor **aún no ha hecho** no se compara, y se avisa si **su TOTAL no suma** sus casillas. Al final, '
      + '**«Notas de la comparación»** por año: cada diferencia con su **porqué**, muy corta; **«Resuelta»** la quita.',
  },
  {
    que: 'El Arenal',
    nota: 'Lo gestiona SOC Properties por Airbnb: sus importes entran por el informe anual y se guarda '
      + '**el neto**, que es lo que llega al banco.',
  },
  {
    // lib/hojaAsesoria.ts — LINEAS_FIJAS
    que: 'Líneas de gasto',
    formula: 'Electricidad · Comunidad · IBI · Basura · Otros servicios y gastos · Reparaciones y conservación',
    nota: 'Salen **siempre**, en cada apartamento y en el total, **aunque estén a cero**: son el **recordatorio** de lo que hay '
      + 'que meter cada año. Las demás (agua, internet, profesionales…) salen solo si tienen algo.',
  },
  {
    // components/LocalesAsesoria.tsx
    que: 'Locales comerciales',
    nota: 'Al final, **un recuadro por local**: renta facturada (base), retención, cobrado, gastos y beneficio, mes a mes. **Sin IGIC.** '
      + 'Salen de la pantalla Locales. **Todavía no van en el Excel** que se descarga: solo en pantalla y en papel.',
  },
  COMISIONES,
]

// pages/Acuerdos.tsx, lib/acuerdos.ts
export const OPERATIVA_ACUERDOS: ReglaOperativa[] = [
  {
    que: 'Para qué sirve',
    nota: 'Guarda **qué se pactó, con quién, desde cuándo y el papel que lo respalda**. '
      + '**Ningún cálculo lee de aquí**: lo que un acuerdo cambia en las cuentas se programa aparte.',
  },
  {
    // lib/acuerdos.ts — ordenaAcuerdos
    que: 'Orden',
    nota: 'Primero los **vigentes**, luego los **pendientes de confirmar** y, plegados abajo, los que **ya no valen**. '
      + 'Dentro de cada grupo, **el último apuntado arriba**. Arriba a la derecha se filtra por con quién.',
  },
  {
    que: 'Cuando un acuerdo deja de valer',
    nota: '**No se borra: se cambia el estado a «Ya no vale»** y se pone la fecha «Hasta». Así queda la historia. '
      + '«Borrar» es solo para lo apuntado por error, y se lleva sus documentos.',
  },
  {
    // lib/justificantes.ts — subeJustificante
    que: 'Documentos',
    nota: 'Foto del WhatsApp, PDF del contrato o captura. Se guardan **como los justificantes de los cobros**; '
      + 'las fotos se encogen. Se abren pulsando su nombre.',
  },
]

export const OPERATIVA_RECLAMACIONES: ReglaOperativa[] = [
  LISTADO_RECLAMACIONES,
  {
    // lib/registroReclamaciones.ts — estado
    que: 'Cómo está cada una',
    formula: 'pendiente de cobro · cobrada · al fondo de cuadre · reserva anulada',
    nota: 'Cambia **sola** con los cobros que se apuntan: no hay que marcar nada. Al pinchar una se abre **su cuadre**. '
      + 'El **importe de las ya cobradas** se guarda desde el **30/12/2026**; en las anteriores sale «—».',
  },
  VENTANAS,
  VOLVER,
]

export const OPERATIVA_REGISTRO: ReglaOperativa[] = [
  LISTADO_RECLAMACIONES,
  {
    // pages/Registro.tsx
    que: 'Qué se apunta',
    nota: 'Todo lo que entra en la aplicación: **quién, cuándo, por dónde y qué**. Se lleva desde el **27/08/2026**: no es '
      + 'la lista de todos los cobros, que está en **Cobros**.',
  },
  {
    // pages/Registro.tsx — GRUPOS, cobrosDe()
    que: 'Los botones de arriba',
    formula: 'Todo · Reservas · Cobros · Correos y WhatsApp · Gastos y limpieza',
    nota: 'Cada uno enseña **solo lo suyo**; el número es de apuntes. En **Cobros** solo va **dinero que entró**: el cobro '
      + 'pendiente que se crea con cada reserva pegada no cuenta. Un apunte que cambió las dos cosas (la reserva y su cobro) '
      + 'sale en los dos. «Descargar» baja siempre **todo**.',
  },
  {
    // components/FichaCuadre.tsx, pages/Reservations.tsx — anotaVolcado
    que: 'También',
    formula: 'correo o WhatsApp a la agencia · precio pactado · anulación resuelta · reserva a mano',
    nota: 'Las reservas dadas de alta, cambiadas (**qué cambió y de qué a qué**) o borradas a mano. El correo y el '
      + 'WhatsApp se apuntan como **enviados** al abrir el correo o al elegir WhatsApp en «Compartir»; si no se llegó a '
      + 'enviar, se deshace en la ficha y queda apuntado.',
  },
  {
    // components/GuardarRespuestaAgencia.tsx
    que: 'Respuesta de la agencia',
    nota: 'Con «Guardar respuesta de la agencia» se pega el correo o WhatsApp que **contesta la agencia**, con su '
      + 'apartamento y la fecha del correo. Se guarda **tal cual** y sale en **Correos y WhatsApp**. **No cambia reservas '
      + 'ni cobros**: lo que diga se corrige aparte.',
  },
  {
    // components/PegarWhatsApp.tsx — texto
    que: 'Lo pegado',
    nota: 'De lo pegado en la Entrada rápida se guarda **la línea de cada reserva o anulación**, tal cual '
      + '(«ALAYON 104: entra… y sale…»), **sin saludos**, debajo del resumen. Lo pegado antes del 08/11/2026 no la tiene.',
  },
  {
    que: 'No se toca',
    nota: 'Es un histórico: **no se edita ni se borra** desde la aplicación.',
  },
  {
    // pages/Registro.tsx — resumenDe()
    que: 'Quien solo sube documentos',
    nota: 'Ve el registro entero, salvo el resumen de las subidas de otros, que puede llevar importes.',
  },
]

export const OPERATIVA_APARTAMENTOS: ReglaOperativa[] = [
  {
    // lib/priceCalc.ts — getApartmentType()
    que: 'Tipo y tarifa',
    formula: '402: ático · P3: 3 dormitorios · 106, 203, 204: 2 dormitorios · el resto: 1 dormitorio',
    nota: 'La tarifa se elige **por el ID del apartamento**, no por el tipo que ponga en su ficha.',
  },
  {
    // pages/Collections.tsx — apartments
    que: 'Desactivar',
    nota: 'Deja de salir en las listas, pero **su dinero sigue viéndose** en Cobros si tiene movimientos ese año.',
  },
  {
    // lib/copia.ts, lib/copiaAutomatica.ts, components/CopiaAutomatica.tsx
    que: 'Copia de seguridad',
    nota: '**Cada 15 días se hace sola** al abrir la app: se guarda en **Descargas** y se manda **por correo** a la oficina. '
      + '«Hacer copia ahora» hace lo mismo cuando quieras. Lo que se borra por error desaparece y no hay papelera.',
  },
]

export const OPERATIVA_SUBIR: ReglaOperativa[] = [
  {
    // components/PegarWhatsApp.tsx, components/SoltarGastos.tsx
    que: 'Qué se puede subir',
    formula: 'aviso de reserva o de anulación · PDF de un cobro · cobro en efectivo escrito a mano · Excel de gastos',
  },
  {
    que: 'Antes de guardar',
    nota: '**Nada se guarda hasta que lo confirmas**: primero se enseña lo que ha entendido.',
  },
  ENTRADA_RAPIDA,
  RESPUESTA_RESERVAS,
  MENSAJE_RESERVA,
  COBRO_EFECTIVO,
  FECHAS_DEL_COMPROBANTE,
  NUM_ASIENTO,
  {
    que: 'Queda apuntado',
    nota: 'Todo lo que subas queda en el Registro **con tu nombre y la fecha**.',
  },
]

export const OPERATIVA_SUBIR_LIMPIEZA: ReglaOperativa[] = [
  {
    // pages/SubirLimpieza.tsx
    que: 'Añade, no reemplaza',
    nota: 'Subir el mismo fichero dos veces **no duplica nada**: lo que ya está se reconoce y se queda igual.',
  },
  {
    que: 'Antes de guardar',
    nota: '**Nada se guarda hasta que pulsas el botón**: primero se enseña lo que va a entrar.',
  },
  {
    // pages/SubirLimpieza.tsx — DESDE
    que: 'Qué años entran',
    formula: 'de 2026 en adelante, salvo que se pidan todos',
    nota: 'Los años anteriores ya están cerrados.',
  },
  {
    // pages/SubirLimpieza.tsx — sinAsignar
    que: 'Líneas sin apartamento',
    nota: 'Las que no dicen a qué piso van **no entran**: se enseñan aparte para revisarlas.',
  },
]

export const OPERATIVA_ARENAL: ReglaOperativa[] = [
  {
    // pages/ControlArenal.tsx — GESTORAS
    que: 'Dos pestañas',
    nota: '**SOC** lleva el Arenal 2B. **Real Estate**, los demás. Cada una tiene su cuadro de impuestos y su IRPF.',
  },
  {
    // lib/controlArenal.ts — filasArenal()
    que: 'SOC: de dónde salen las cifras',
    nota: 'Del **informe anual de SOC** guardado en Asesoría, estancia por estancia. Lo que el informe no trae '
      + '(estancias que entraron después) sale de la reserva de la app con **solo su neto**, marcado «fuera del informe». '
      + 'Lo que el informe trae pero está **anulado** o **no está en la app** sale tachado y **no suma**.',
  },
  {
    que: 'SOC: lo que se queda por el camino',
    formula: 'ingreso bruto − ajuste de la noche − comisión de Airbnb − comisión de SOC (con la limpieza) = neto',
    nota: 'El **neto** es lo que llega al banco. Los porcentajes se calculan sobre el bruto de las estancias con desglose.',
  },
  {
    // lib/controlRealEstate.ts — filasRealEstate()
    que: 'Real Estate: de dónde salen las cifras',
    formula: 'precio web = neto + 15 % inmobiliaria + 15 % reserva',
    nota: 'Reservas metidas **desde el 18/11/2026**: las comisiones van **sobre base + limpieza** (pacto con Real Estate). '
      + 'Las anteriores: **solo sobre la base**, sin la limpieza. El **neto** es lo cobrado en la app más lo que falta por cobrar. El precio web y las comisiones son '
      + '**orientativos**: salen de la tabla de Precios, porque la agencia no manda informe. El **Piso 3** lleva las dos comisiones y **no lleva limpieza**. Las anuladas no salen.',
  },
  {
    // lib/controlRealEstate.ts — cruza, pendienteOtroAnio, deMas
    que: 'Real Estate: estancias que cruzan de año',
    nota: 'Cada cobro cuenta en **su mes contable**, como en Cobros; lo que falta, en el **año de la salida**. '
      + 'Las **noches** son las que caen en el año. «Cobrado de más: revisar» es que se ha cobrado **más que el importe de la reserva**.',
  },
  {
    // lib/controlArenal.ts — enEfectivo · components/ImpuestosGestora.tsx
    que: 'Transferencia y efectivo',
    formula: 'transferencia + efectivo (+ pendiente de cobro) = neto que te llega',
    nota: '**Transferencia en azul, efectivo en rojo.** Manda **cómo está apuntado el cobro** en la app. En SOC, si aún no hay cobro, lo que dice su informe.',
  },
  {
    // lib/controlArenal.ts — impuestosGestora()
    que: 'Ganancia real',
    formula: 'neto − IGIC 7 % − gastos deducibles − IRPF = ganancia real',
    nota: 'El **IRPF lo pones tú**: si escribes el **%**, sale el importe; si escribes el **importe**, sale el %. '
      + 'Queda fijo lo **último que escribiste** (casilla con borde azul) y se recuerda en este ordenador. '
      + 'El IGIC va al 7 % sobre el neto y los gastos son los deducibles de la pantalla Gastos. '
      + 'En Real Estate **no se restan las comisiones**: lo que llega ya viene sin ellas.',
  },
]

// pages/Locales.tsx, lib/locales.ts
export const OPERATIVA_LOCALES: ReglaOperativa[] = [
  {
    que: 'Qué son',
    nota: 'El **Local Plaza** (bajo del Piso 3) y el **Local Arenal** (bajo del Edf. Arenal). **No se mezclan con las viviendas**: '
      + 'van aparte en Asesoría y en Analítica. **Facturan Luis y Carmen**; la factura se hace en la oficina.',
  },
  {
    // lib/locales.ts — previstoDelMes()
    que: 'Lo que toca cada mes',
    formula: 'base = renta (+ IBI el mes que se repercute) · a cobrar = base − retención 19 %',
    nota: 'El inquilino es una **empresa**: **retiene el 19 %** y lo ingresa en Hacienda por nosotros. **Sin IGIC.** '
      + 'La retención va **también sobre el IBI** repercutido.',
  },
  {
    // lib/locales.ts — rentaDelMes()
    que: 'La renta y su subida',
    nota: 'Cada renta lleva **desde qué mes vale**; las anteriores se quedan para los meses pasados. **La app no se inventa el IPC**: '
      + 'el mes de la subida avisa en el Dashboard y la renta nueva **se pone a mano** en la ficha (la que diga el contrato o el gestor).',
  },
  {
    // lib/locales.ts — avisosLocales()
    que: 'Avisos en el Dashboard',
    formula: 'pasado el día de pago sin cobrar el mes · mes de la subida sin renta nueva · contrato que acaba en 90 días',
    nota: 'Se cuenta **desde enero de 2027**. Un local marcado como «no alquilado» no avisa.',
  },
  {
    // pages/Locales.tsx — Contratos
    que: 'Contratos',
    nota: 'Se sube el **PDF firmado** y queda guardado en la ficha. Si el PDF tiene texto, la app **propone** inquilino, CIF, renta, '
      + 'fianza, fechas, IPC e IBI con la frase de donde lo saca: **solo pasa a la ficha lo que dejes marcado**. Un escaneo no tiene texto: '
      + 'los datos se ponen a mano.',
  },
  {
    que: 'Registro',
    nota: 'Un cobro **en efectivo** se marca al apuntarlo («Pagado en efectivo»). Cada alta, cambio de ficha, contrato, cobro y gasto **queda en el Registro de siempre** («Locales comerciales»), con quién y cuándo.',
  },
  {
    que: 'Permisos',
    nota: 'Lo ven y lo tocan **Luis y Rober**, como el resto de la gestión.',
  },
]

// pages/LuCar.tsx, lib/lucar.ts
export const OPERATIVA_LUCAR: ReglaOperativa[] = [
  {
    que: 'Quién lo ve',
    nota: '**Solo Luis.** Ni sale en el menú de nadie más ni sus datos se pueden leer desde otra cuenta (reglas de Firestore). '
      + 'Lleva **su propio registro**: el Registro general lo ve también Rober.',
  },
  {
    // lib/lucar.ts — filaLucar()
    que: 'Las cuentas de cada mes',
    formula: 'beneficio = viviendas (banco + efectivo) + locales (banco + efectivo) − gastos − entregas a cuenta − compensación de nóminas − pagos de caja · resultado = beneficio − impuestos',
  },
  {
    // pages/LuCar.tsx — cuentasDe(), baseLocalesDelMes()
    que: 'Ingresos y gastos de los alquileres',
    nota: '**Salen solos**, en **cuatro columnas**: viviendas y locales, cada uno **por banco** y **en efectivo** (el cobro marcado como efectivo). De dónde sale: las viviendas, del **mismo cálculo** que Analítica y Asesoría; los locales, la **base** de lo cobrado '
      + '(sin restar la retención). Pinchando un mes se ve el desglose de los gastos.',
  },
  {
    que: 'Entregas, nóminas y caja',
    nota: 'Lo que **Ofipapel os adelanta** a Luis y Carmen a cuenta de vuestras nóminas. Se apunta **a mano** o se **sube en Excel**.',
  },
  {
    que: 'Impuestos',
    nota: '**Lo que diga el gestor**, a mano o en el Excel.',
  },
  {
    // lib/lucar.ts — leeExcelLucar()
    que: 'Subir Excel',
    formula: 'títulos: Fecha · Concepto · Importe · (Tipo)',
    nota: 'El tipo se lee de la columna «Tipo» o, si no la hay, del concepto (entrega, nómina, caja, impuesto, gasto); lo que no se adivine '
      + 'se elige para todo el fichero. **Antes de guardar se enseña lo leído** y lo que no entra. Lo que **ya estaba** (misma fecha, tipo, concepto e importe) **no se vuelve a meter**.',
  },
]
