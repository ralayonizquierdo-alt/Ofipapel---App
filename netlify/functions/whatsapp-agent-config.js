// Datos del negocio y reglas de respuesta rápida para el agente de WhatsApp de Ofipapel.
// Edita este archivo (sin tocar whatsapp-webhook.js) para actualizar horarios,
// direcciones, teléfonos o añadir nuevas preguntas frecuentes.
//
// Lo que NO hace falta editar aquí son los hechos sueltos del día a día ("tal
// producto ya no se vende", "cuando pidan X, ofrece Y"): eso son NOTAS, se
// escriben desde el panel sin desplegar nada, y se cuelan en el prompt por
// buildAiSystemPrompt. Ver whatsapp-notas.js.

const { bloqueDeNotas } = require('./whatsapp-notas');
// La marca con la que llega la lectura de una foto. Se importa en vez de
// escribirla a mano: el prompt tiene que decir exactamente la misma que pone
// quien lee la foto, y con dos copias eso dura hasta que alguien toque una.
const { MARCA_FOTO } = require('./whatsapp-vision');

const BUSINESS_NAME = 'Ofipapel';

const STORES = [
  {
    name: 'Los Cristianos (sede principal)',
    address: 'C/ Bulevar Chajofe, n.º 4, 38650 Los Cristianos, Santa Cruz de Tenerife, España',
    hours: 'Lunes a viernes 9:00 a 14:00 y 16:00 a 19:00, sábados 9:00 a 13:00',
    hoursEn: 'Monday to Friday 9:00-14:00 and 16:00-19:00, Saturdays 9:00-13:00',
    phone: '922 753 520',
    mapsUrl: 'https://maps.app.goo.gl/Sx5yVAos3Ltjyuiv8',
    keywords: ['sede principal', 'tienda principal', 'central', 'bulevar chajofe'],
  },
  {
    name: 'Aliz 1 (Los Cristianos)',
    address: 'Av. de Suecia, n.º 7, 38650 Los Cristianos, Santa Cruz de Tenerife, España',
    hours: 'Lunes a viernes 9:00 a 14:00 y 16:30 a 19:30, sábados 9:00 a 13:00',
    hoursEn: 'Monday to Friday 9:00-14:00 and 16:30-19:30, Saturdays 9:00-13:00',
    phone: '922 792 001',
    mapsUrl: 'https://maps.google.com/?q=Av+de+Suecia+7+Los+Cristianos+Tenerife',
    keywords: ['aliz 1', 'aliz1', 'av. de suecia', 'avenida de suecia'],
  },
  {
    name: 'Aliz 2 (Playa de las Américas)',
    address: 'Res. Las Viñas, C/ Noelia Afonso Cabrera, 38660 Playa de las Américas, Santa Cruz de Tenerife, España',
    hours: 'Lunes a viernes 9:00 a 14:00 y 16:30 a 19:30, sábados 9:00 a 13:00',
    hoursEn: 'Monday to Friday 9:00-14:00 and 16:30-19:30, Saturdays 9:00-13:00',
    phone: '922 791 029',
    mapsUrl: 'https://maps.google.com/?q=Calle+Noelia+Afonso+Cabrera+Playa+de+las+Americas+Tenerife',
    keywords: ['aliz 2', 'aliz2', 'playa de las americas', 'noelia afonso'],
  },
];

function storesSummary() {
  return STORES.map(
    (s) => `• ${s.name}: ${s.address} · Horario: ${s.hours} · Tel: ${s.phone}`
  ).join('\n');
}

// Si el cliente menciona una tienda concreta (Aliz 1, Aliz 2, o la sede principal
// explícitamente), se le contesta solo sobre esa. Si no menciona ninguna, por
// defecto se da la sede principal (STORES[0]) — las llamadas y visitas van casi
// siempre ahí, así que no hace falta soltar la lista completa de las 3 tiendas
// cada vez que preguntan por horario, dirección o teléfono.
function findStoreInText(normalizedText) {
  return STORES.find((s) => s.keywords.some((k) => normalizedText.includes(k)));
}

const GREETING = `¡Hola! 👋 Soy el asistente virtual de ${BUSINESS_NAME}. ¿En qué puedo ayudarte? Puedes preguntarme por horarios, ubicación, teléfono o lo que necesites.\n\nWe also speak English 🇬🇧`;

// Presentación que se manda UNA SOLA VEZ a cada cliente, en su primer mensaje
// (ver ficha del cliente en conversation-store.js). Avisar de que el bot es
// nuevo hace que un fallo se perdone mejor, pero decirlo y quedarse ahí resta
// confianza: por eso va acompañado del compromiso de pasar con una persona.
// El bot se presenta una sola vez a cada cliente, y hay DOS versiones porque no
// es lo mismo abrir con un "hola" a secas que abrir preguntando.
//
// La larga invita a preguntar, que es lo que hace falta cuando el cliente aún no
// ha dicho qué quiere. La corta se usa cuando el primer mensaje YA trae una
// pregunta: ahí la presentación va pegada delante de la respuesta, y soltarle
// "cuéntame qué necesitas" a quien acaba de contarlo queda incoherente y alarga
// el mensaje sin aportar nada. Visto en real con un cliente que preguntó si
// seguían necesitando personal para reparto: recibió la invitación a preguntar
// justo antes de la respuesta a su pregunta.
// Se quitó lo de "nuevo" y "todavía estoy aprendiendo" (8/9/2026). Tenía sentido
// el primer mes; a estas alturas juega en contra, porque le pide desconfianza al
// cliente justo antes de darle un precio que es correcto. Lo que sí se conserva
// es la salida a una persona, que era lo único importante de aquella frase.
const PRESENTACION = `¡Hola! 👋 Soy el asistente virtual de ${BUSINESS_NAME}. Puedo consultarte precios, disponibilidad y el estado de tu pedido — y si prefieres hablar con una persona del equipo, dímelo y te paso.\n\nCuéntame qué necesitas: horarios, tiendas, productos, el estado de tu pedido...\n\nWe also speak English 🇬🇧`;

// El "We also speak English" se mantiene también en la corta: la mayoría de la
// gente abre con su pregunta, así que si solo fuera en la larga casi nadie lo
// llegaría a ver.
const PRESENTACION_BREVE = `¡Hola! 👋 Soy el asistente virtual de ${BUSINESS_NAME}. Puedo consultarte precios, disponibilidad y el estado de tu pedido — y si prefieres hablar con una persona del equipo, dímelo y te paso. We also speak English 🇬🇧`;

// Lo único que contesta el bot cuando está pausado del todo desde el panel (el
// interruptor de emergencia). Se manda UNA sola vez por cliente y por pausa, no
// en cada mensaje. A propósito no dice "el bot está caído": el cliente no tiene
// por qué enterarse de nuestros problemas, solo necesita saber que su mensaje ha
// llegado y que le va a contestar una persona.
const PAUSA_GLOBAL_REPLY = `¡Hola! Hemos recibido tu mensaje y en breve te responderá una persona del equipo.\n\nSi es urgente, puedes llamarnos al ${STORES[0].phone} en horario de tienda (${STORES[0].hours}).`;

// Lo que se le dice al cliente cuando la web no ha contestado y hay que volver
// a intentarlo en segundo plano. Deliberadamente corto y sin excusas técnicas:
// al cliente no le importa si la web va lenta, solo necesita saber que su
// mensaje ha llegado y que la respuesta viene enseguida.
const ESPERA_REPLY = 'Un segundo, por favor — estoy consultando el catálogo y te contesto enseguida.';

// Detección de saludo robusta: NO cuenta palabras totales (eso rompía con mensajes
// tipo "Buenas tardes, ¿hacéis escaneados?", que caían justo en 6 palabras y se
// comían la pregunta real). En vez de eso, quita el saludo del principio del texto
// y mira si queda algo con contenido detrás.
const GREETING_PHRASES = ['buenos dias', 'buenos días', 'buenas tardes', 'buenas noches', 'hola', 'buenas'];

// Se quitan los saludos ENCADENADOS, no solo el primero: "Hola buenas" es de lo
// más corriente aquí, y quitando solo "hola" quedaba "buenas", que se tomaba por
// contenido real — el mensaje se iba a la IA para acabar contestando un saludo.
function stripLeadingGreeting(normalizedText) {
  let resto = normalizedText.trim();
  let encontrado = false;

  for (;;) {
    const phrase = GREETING_PHRASES.find((p) => resto.startsWith(p));
    if (!phrase) break;
    encontrado = true;
    resto = resto.slice(phrase.length).replace(/^[\s,.!¡¿?-]+/, '').trim();
  }

  return encontrado ? resto : null;
}

// Saludo "puro": el cliente solo saluda, sin ninguna pregunta detrás.
function isPureGreeting(normalizedText) {
  return stripLeadingGreeting(normalizedText) === '';
}

// Para usar desde whatsapp-webhook.js sobre el texto tal cual llega (sin normalizar
// a mano) — cierto tanto si es un saludo puro como si el saludo va seguido de una
// pregunta real, para poder anteponer un "¡Hola!" a la respuesta que sea.
function startsWithGreeting(rawText) {
  const normalized = rawText.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return stripLeadingGreeting(normalized) !== null;
}

// ¿El mensaje es SOLO un saludo, o ya trae algo que responder? Decide cuál de
// las dos presentaciones se usa. Un mensaje sin saludo ninguno ("¿hacéis
// fotocopias?") también cuenta como que trae contenido.
function esSoloSaludo(rawText) {
  const normalized = (rawText || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const resto = stripLeadingGreeting(normalized);
  if (resto === null) return false; // ni siquiera empieza saludando: es una pregunta
  return resto.replace(/[\s,.!¡¿?-]/g, '') === '';
}

// La presentación que toca según cómo abra el cliente la conversación.
// Las mismas, en inglés. El bot promete "We also speak English" y hasta ahora
// esa promesa la cumplía solo la IA: los textos fijos iban en español pasara lo
// que pasara. Un cliente inglés recibía la presentación en español justo debajo
// de la frase que le decía que hablamos su idioma.
//
// Ojo: aquí NO se repite "We also speak English" — a quien ya le estás hablando
// en inglés, decírselo sobra.
const PRESENTACION_EN = `Hi! 👋 I'm ${BUSINESS_NAME}'s virtual assistant. I can check prices, availability and the status of your order — and if you'd rather talk to someone from the team, just say so and I'll pass you on.\n\nTell me what you need: opening hours, shops, products, your order status...`;

const PRESENTACION_BREVE_EN = `Hi! 👋 I'm ${BUSINESS_NAME}'s virtual assistant. I can check prices, availability and the status of your order — and if you'd rather talk to someone from the team, just say so and I'll pass you on.`;

// La presentación que toca: por idioma y por si el cliente solo ha saludado.
function presentacionEn(idioma, rawText) {
  const soloSaludo = esSoloSaludo(rawText);
  if (idioma === 'en') return soloSaludo ? PRESENTACION_EN : PRESENTACION_BREVE_EN;
  return soloSaludo ? PRESENTACION : PRESENTACION_BREVE;
}

function presentacionPara(rawText) {
  return esSoloSaludo(rawText) ? PRESENTACION : PRESENTACION_BREVE;
}

// Mismo criterio que el saludo, pero para "gracias"/"perfecto": el mensaje ENTERO
// (troceado por comas/puntos) tiene que ser solo agradecimiento — así "gracias" al
// final de una pregunta real, o "perfecto" dentro de una frase ("el regalo
// perfecto"), no cuentan como agradecimiento puro.
const THANKS_PHRASES = ['muchas gracias', 'vale gracias', 'gracias', 'perfecto'];

function isPureThanks(normalizedText) {
  const parts = normalizedText
    .trim()
    .split(/[,.!¡]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => THANKS_PHRASES.includes(part));
}

// El apartado de la web se llama "Acceder o Registrarse", no "Mi cuenta".
//
// La dirección sí es ésa (/mi-cuenta/, que es como la nombra WooCommerce por
// dentro), y de ahí venía el lío: la IA leía la dirección y le decía al cliente
// que entrara en "Mi cuenta", un apartado que ya no se llama así. Visto en real
// el 25/9/2026. Por eso el nombre del apartado va escrito aparte del enlace, y
// no se deduce de la dirección.
const REGISTRO_URL = 'https://ofipapel.net/mi-cuenta/';
const REGISTRO_APARTADO = 'Acceder o Registrarse';

// QUÉ DATOS PIDE EL FORMULARIO. Comprobado contra el formulario real de
// ofipapel.net (25/9/2026). Estaba sin poner, y a la pregunta más normal del
// mundo —"¿qué datos hacen falta para abrir una cuenta de empresa?"— el bot
// contestaba mandando a llamar a Administración para algo que se ve entrando.
const REGISTRO_DATOS =
  'nombre y apellidos, empresa, teléfono, dirección, población, país, código postal, DNI/NIF/NIE, un nombre de usuario, el email y una contraseña';

const REGISTRO_INFO = `Puedes registrarte aquí: ${REGISTRO_URL} — es el apartado "${REGISTRO_APARTADO}" de la web.\nTe pide ${REGISTRO_DATOS}. Para una cuenta de empresa, los datos que importan son el nombre de la empresa y el NIF.\nEl mismo registro sirve tanto para comprar en la web como en cualquiera de nuestras tiendas. Al registrarte, tienes una tarifa de precios mejorada. Además, si es tu primer pedido en la web, puedes usar el código B1ENVEN1DA para un 10% extra de descuento.`;

// Horario comercial estructurado (mismo horario que STORES[0].hours, la sede
// principal, en texto), para poder comprobar por código si ahora mismo hay
// alguien del equipo disponible o no. Minutos desde medianoche, hora de
// Canarias. Día: 0=domingo ... 6=sábado.
const TIMEZONE = 'Atlantic/Canary';
const BUSINESS_HOURS_RANGES = {
  1: [[540, 840], [960, 1140]], // lunes 9:00-14:00 y 16:00-19:00
  2: [[540, 840], [960, 1140]],
  3: [[540, 840], [960, 1140]],
  4: [[540, 840], [960, 1140]],
  5: [[540, 840], [960, 1140]],
  6: [[540, 780]], // sábado 9:00-13:00
  0: [], // domingo cerrado
};

function isWithinBusinessHours(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = weekdayMap[parts.find((p) => p.type === 'weekday').value];
  const minutesNow = Number(parts.find((p) => p.type === 'hour').value) * 60 + Number(parts.find((p) => p.type === 'minute').value);

  return (BUSINESS_HOURS_RANGES[day] || []).some(([start, end]) => minutesNow >= start && minutesNow < end);
}

// Dos variantes del mensaje de escalado a persona: en horario dice que se revisa
// "ahora mismo"; fuera de horario deja claro que hasta que abra la tienda solo
// puede seguir ayudando el bot, para no generar una falsa expectativa.
// PROBLEMAS DE CUENTA EN LA WEB: contraseña, acceso, correos que no llegan.
//
// Es una categoría que faltaba entera, y falla de la peor manera posible.
// Visto en real (8/9/2026, 23:03): "soy cliente de ustedes pero al hacer el
// pedido no recuerdo la contraseña y no se envía el correo de restablecimiento".
// Como la frase lleva "hacer el pedido", saltó la regla de CÓMO COMPRAR y se le
// explicó cómo comprar en la web... a quien acababa de decir que la web no le
// deja entrar. El cliente insistió dos veces más y acabó preguntando si podía
// hacer el pedido por WhatsApp.
//
// Esto el bot NO lo puede resolver: si el correo de restablecimiento no sale,
// hay un problema en la web que toca mirar a una persona. Lo único útil que
// puede hacer es (a) desatascar al cliente ahora, diciéndole que no necesita la
// web para comprar, y (b) avisar al equipo. Por eso engancha con el escalado
// real en vez de contestar con un texto fijo.
// LA WEB SE LE HA ATASCADO. ESO NO ES UNA PREGUNTA.
//
// Visto en real el 3/11/2026, y es el mejor ejemplo de lo que lleva fallando
// desde el principio. El cliente escribió:
//
//   «estoy intentando hacer un pedido, pero cuando meto mis datos como cliente
//    me sale todo el rato verificando»
//
// y se llevó la respuesta fija de «por WhatsApp no puedo tomarte el pedido,
// entra en la web, busca el producto, añádelo al carrito y finaliza la compra».
// O sea: le mandaron a hacer exactamente lo que se le está rompiendo.
//
// Palabras del propietario: «comprensión CERO». Y tiene razón, pero el culpable
// no fue la IA — fue una REGLA, que saltó con «hacer un pedido» y se comió el
// turno antes de que nadie leyera el resto de la frase. Una palabra clave no
// distingue entre «¿cómo hago un pedido?» y «no puedo hacer un pedido».
//
// Esto no se arregla afinando esa regla: se arregla reconociendo antes que el
// cliente está CONTANDO UN FALLO, no preguntando cómo se hace algo. Y lo que
// hace falta entonces no es una explicación, es una persona — la misma
// decisión que ya se tomó con los problemas de cuenta.
//
// Hacen falta las DOS mitades, y por eso no se dispara sola: algo que falla Y
// que sea de lo nuestro. «No me funciona la impresora, ¿qué cartucho lleva?»
// tiene la primera pero no la segunda, y es una consulta de producto normal.
const ALGO_FALLA =
  /\bno\s+(?:me\s+)?(?:puedo|deja|dejan|funciona|va|carga|llega|termina|avanza|consigo)\b|\bme\s+(?:sale|da|aparece|salta|pide)\b|\bse\s+(?:me\s+)?(?:queda|cuelga|bloquea)\b|\berror\b|\bfall(?:a|o)\b|\bbloquead|\bcolgad|\bno\s+hay\s+manera\b|\bimposible\b/i;

// Lo nuestro: la web y el proceso de compra. A propósito NO entra «pedido» a
// secas — «no me ha llegado el pedido» es otra cosa y tiene su propio camino,
// que funciona (se busca en WooCommerce). Aquí solo lo que se rompe mientras
// intenta comprar.
const ALGO_NUESTRO =
  /\bweb\b|\bp[áa]gina\b|\bonline\b|\bcarrito\b|\bfinalizar\s+(?:la\s+)?compra\b|\bpasarela\b|\bpagar\b|\bel\s+pago\b|\bregistrar|\bregistro\b|\bformulario\b|\bverificando\b|\bverificaci[óo]n\b|\bmis\s+datos\b|\blos\s+datos\b|\bla\s+app\b/i;

function esFalloDeLaWeb(texto) {
  const t = String(texto || '');
  return ALGO_FALLA.test(t) && ALGO_NUESTRO.test(t);
}

// No se le explica nada ni se le dan botones: ya ha intentado resolverlo solo y
// no ha podido. Se le dice la verdad —esto no lo arregla el bot—, se le pide lo
// único que de verdad ayuda a quien lo vaya a mirar (una captura), y se avisa
// al equipo.
const FALLO_WEB_INFO =
  'Eso que te pasa en la web no lo puedo arreglar yo desde aquí. Se lo paso a una persona del equipo con lo que me cuentas. ' +
  'Si puedes, mándame una captura de la pantalla donde se queda: así ven exactamente en qué punto se atasca.';
const FALLO_WEB_INFO_EN =
  "I can't fix that website problem from here. I'm passing it to someone on the team with what you've told me. " +
  'If you can, send me a screenshot of the screen where it gets stuck, so they can see exactly where it fails.';

function mensajeFalloDeLaWeb(idioma = 'es') {
  return idioma === 'en' ? FALLO_WEB_INFO_EN : FALLO_WEB_INFO;
}

// UNA INCIDENCIA NO LA CONTESTA EL BOT (17/11/2026, decisión del propietario).
//
// Mercancía que ya tiene el cliente y vino rota, no llegó, o quiere devolver.
// Hasta ahora lo redactaba la IA: de las 10 preguntas de esta clase que hace el
// sondeo, las 10. Y es justo donde no tenemos el dato —no hay en el bot ni una
// línea sobre garantías, plazos de devolución o quién paga el porte—, así que
// cada respuesta era la IA improvisando una condición de venta.
//
// Mismo trato que el fallo de la web, que es el caso hermano: se le dice la
// verdad, se le pide lo único que de verdad ayuda a quien lo vaya a mirar, y se
// avisa al equipo. Sin botones: no hay nada que preguntarle, esto va a una
// persona sí o sí.
const INCIDENCIA_INFO =
  'Siento el problema. Esto no lo resuelvo yo desde aquí: se lo paso a una persona del equipo con lo que me cuentas. ' +
  'Si puedes, dime el número de pedido y mándame una foto de lo que te ha llegado — así lo ven enseguida y no te lo preguntan otra vez.';
const INCIDENCIA_INFO_EN =
  "I'm sorry about that. I can't sort this out from here: I'm passing it to someone on the team with what you've told me. " +
  'If you can, send me your order number and a photo of what arrived — that way they can see it straight away and won\'t have to ask you again.';

function mensajeIncidencia(idioma = 'es') {
  return idioma === 'en' ? INCIDENCIA_INFO_EN : INCIDENCIA_INFO;
}

// NOS QUIEREN VENDER ALGO (23/11/2026). Caso hermano de la incidencia: el bot
// no tiene ni un dato con el que contestar, así que no contesta. Y se le pide
// lo único que de verdad adelanta trabajo a quien lo vaya a valorar —qué es,
// cuántos y fotos—, que es lo que el cliente de los armarios estaba intentando
// mandar por su cuenta mientras el bot le hablaba de sillas.
const VENDERNOS_INFO =
  'Eso no lo decido yo desde aquí: se lo paso a una persona del equipo. ' +
  'Mientras tanto, si me cuentas qué es, cuántas unidades y me mandas fotos, lo tendrán todo delante cuando te contesten.';
const VENDERNOS_INFO_EN =
  "That's not something I can decide from here: I'm passing it to someone on the team. " +
  'In the meantime, tell me what it is and how many, and send me photos — they will have everything in front of them when they get back to you.';

function mensajeVendernos(idioma = 'es') {
  return idioma === 'en' ? VENDERNOS_INFO_EN : VENDERNOS_INFO;
}

// «¿ES CORRECTA ESTA DIRECCIÓN?» — UNA PREGUNTA QUE EL BOT SABE CONTESTAR.
//
// Visto en real el 4/11/2026. Fabiana escribió:
//
//   «anoche envié un email para pedir un presupuesto. Querría SOLO saber si el
//    email que he encontrado en su sitio web "pedidos@ofipapel.net" es el
//    correcto.»
//
// Y el bot le contestó su presentación entera —«soy el asistente virtual,
// puedo consultarte precios, disponibilidad… We also speak English»— y
// «¿quieres que te ponga en contacto con una persona?». Ni sí, ni no, ni el
// correo bueno. Ella había dicho «solo saber»: lo que menos quería era una
// persona.
//
// Por qué: la palabra «presupuesto» dispara el escalado, y ese camino NO
// contesta — solo ofrece una persona, diga lo que diga el mensaje. Es el mismo
// fallo del 3/11 con «me sale verificando»: una palabra suelta decide el turno
// entero y nadie lee la frase.
//
// Y es de lo más fácil de contestar que hay: las direcciones de la casa están
// en este mismo fichero. Si la que nombra es una de las nuestras, se le dice
// que sí; si no, se le da la buena. NUNCA se afirma que la suya «no existe»
// —eso no lo sabemos— y se le ofrece igualmente una persona, porque lo que de
// verdad le preocupa es si llegó su presupuesto, y eso solo lo puede mirar
// alguien.
const CORREOS_DE_LA_CASA = [
  'pedidos@ofipapelsl.com',
  'compras@ofipapelsl.com',
  'comercial@ofipapelsl.com',
  'administracion@ofipapelsl.com',
  'impresion.ofipapel@gmail.com',
];

const UN_CORREO = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

// Preguntar si algo es correcto, no anunciar que se ha escrito a una dirección.
// El bot atiende también en inglés, así que «correct», «right» y «valid»
// cuentan igual: sin ellas, «is this the correct email?» no se reconocía.
// El 8/11/2026 el sondeo (`scripts/sondeo-bot.js`) descubrió que esta red no
// saltaba con la forma MÁS normal de preguntarlo, que es sin artículo:
// «pedidos@ofipapel.net es vuestro correo?», «este correo es vuestro?». El
// patrón pedía «es EL vuestro». Se añaden también el plural y el «de ustedes»
// que se usa aquí.
const PREGUNTA_SI_VALE =
  /\b(correct[oa]?s?|right|valid|v[áa]lid[oa]s?|buen[oa]s?|bien|works?)\b|\b(?:es|son)\s+(?:el\s+|la\s+|los\s+|las\s+)?(?:vuestr|suy|tuy)|\b(?:es|son)\s+de\s+(?:ustedes|vosotros)\b|\bsigue\s+(?:siendo|activ)|\bfunciona\b|\bexiste\b|\bes\s+esa?\b/i;

// EL CLIENTE QUE YA ESCRIBIÓ A UN BUZÓN QUE NO EXISTE (8/11/2026).
//
// Peor que preguntar si vale: ya lo mandó. «Os mandé el pedido a
// pedidos@ofipapel.net y no me habéis contestado». Y claro que no: en
// ofipapel.net no hay correo, así que eso no llegó a ninguna parte — y la
// persona está esperando con razón, convencida de que la pelota está en
// nuestro tejado.
//
// Antes caía en la IA, que podía contestar cualquier cosa (y de hecho invitaba
// a esperar). Esto se contesta con lo único cierto: no ha llegado, y hay que
// volver a mandarlo. Es el mismo problema que el de Fabiana (6/11/2026) visto
// desde el otro lado: un mensaje que nadie recibió.
const DICE_QUE_ESCRIBIO =
  /\b(?:mand[eéo]|mandado|mand[eé]|envi[eéo]|enviado|escrib[ií]|escrito|pas[eé]|ped[ií]|solicit[eé])\b|\bhe\s+(?:mandado|enviado|escrito)\b|\bno\s+me\s+(?:hab[eé]is|han|hab[ií]an)\s+(?:contestado|respondido)\b/i;

// Devuelve { correo } si el cliente cuenta que escribió a una dirección de un
// dominio nuestro que NO existe, o null. Un correo de otro dominio
// («mándame el presupuesto a juan@gmail.com») no es esto: ahí el buzón es suyo
// y funciona.
function avisaQueEscribioA(texto) {
  const t = String(texto || '');
  if (!DICE_QUE_ESCRIBIO.test(t)) return null;
  UN_CORREO.lastIndex = 0;
  const encontrados = t.match(UN_CORREO) || [];
  for (const bruto of encontrados) {
    const correo = bruto.toLowerCase().replace(/[.,;:]+$/, '');
    if (CORREOS_DE_LA_CASA.includes(correo)) continue;
    if (/@[\w.-]*ofipapel/i.test(correo)) return { correo };
  }
  return null;
}

// Devuelve { correo, esNuestro } si el cliente pregunta por una dirección
// nuestra, o null. Hacen falta las dos cosas: una dirección escrita Y la
// pregunta de si vale — «mándame el presupuesto a juan@gmail.com» no es esto.
function preguntaSiEsNuestroCorreo(texto) {
  const t = String(texto || '');
  if (!PREGUNTA_SI_VALE.test(t)) return null;
  UN_CORREO.lastIndex = 0;
  const encontrados = t.match(UN_CORREO);
  if (!encontrados || encontrados.length === 0) return null;
  const correo = encontrados[0].toLowerCase().replace(/[.,;:]+$/, '');
  return { correo, esNuestro: CORREOS_DE_LA_CASA.includes(correo) };
}

// EN ofipapel.net NO HAY CORREO. Confirmado por el propietario el 4/11/2026:
// «pedidos.net no existe». La web publica esa dirección y todo lo que se manda
// ahí se pierde sin que nadie se entere — a Fabiana le pasó con un presupuesto.
// Con el dominio equivocado se puede ser tajante y decirle que lo reenvíe, que
// es lo único que le sirve.
const DOMINIO_QUE_NO_EXISTE = /@ofipapel\.net$/i;

function mensajeSobreElCorreo({ correo, esNuestro }, idioma = 'es') {
  const inexistente = DOMINIO_QUE_NO_EXISTE.test(correo);
  if (idioma === 'en') {
    if (esNuestro) return `Yes, ${correo} is ours — that's the right address for orders and quotes. `;
    return inexistente
      ? `No — we have no mailboxes at ofipapel.net (that's just our website). Anything sent to ${correo} never reached us. Please resend it to pedidos@ofipapelsl.com. `
      : `${correo} isn't an address I have on record for us. The one we use for orders and quotes is pedidos@ofipapelsl.com — if you sent something to the other one, it's safest to resend it there. `;
  }
  if (esNuestro) return `Sí, ${correo} es nuestra: es la dirección correcta para pedidos y presupuestos. `;
  return inexistente
    ? `No, esa no existe: en ofipapel.net no tenemos correo (es solo nuestra web). Lo que mandaste a ${correo} no nos ha llegado — vuelve a mandarlo a pedidos@ofipapelsl.com y así no se pierde. `
    : `${correo} no me consta como dirección nuestra. La que usamos para pedidos y presupuestos es pedidos@ofipapelsl.com — si mandaste algo a la otra, lo más seguro es que lo reenvíes ahí. `;
}

// ¿LO HA PEDIDO ÉL, O SE LO ESTAMOS PROPONIENDO NOSOTROS?
//
// No es lo mismo. Si el cliente escribe «pásame a un agente», preguntarle
// «¿quieres que te pongamos en contacto?» es un aro de más para algo que
// acaba de pedir (visto el 6/11/2026). Si lo que hay es una queja o un
// presupuesto, el escalado lo propone el bot y entonces sí hay que preguntar:
// nadie ha pedido todavía que se moleste a una persona.
//
// Tiene que ser una PETICIÓN, no la palabra suelta: «un agente comercial pasó
// por la tienda» no pide nada, y «no quiero hablar con una persona» menos.
const _QUIEN =
  '(?:agente|persona|alguien|humano|operador|operadora|teleoperador|comercial|encargad[oa]|' +
  'dependient[ae]|responsable|supervisor|atenci[óo]n\\s+al\\s+cliente)';
const PIDE_UNA_PERSONA = [
  // «pásame con un agente», «ponme con alguien», «quiero hablar con una persona»
  new RegExp(`\\b(p[áa]same|pasame|ponme|p[áa]sa?me|comun[íi]came|derívame|derivame)\\b[^.!?]{0,20}\\b${_QUIEN}\\b`, 'i'),
  // EN INFINITIVO, que es como lo pide media España (20/11/2026).
  //
  // «¿me pueden pasar con un agente?» no lo cogía NADIE: ni esta regla ni la
  // lista de la FAQ. El cliente lo pedía con todas las letras y el aviso no
  // salía. Lo mismo con «¿puedo hablar con atención al cliente?».
  new RegExp(`\\b(pasar|pasarme|pasarle|poner|ponerme|derivar|derivarme|comunicarme|hablar|atender|atenderme)\\b\\s*(?:me\\s+)?(?:con|a)\\s+(?:un|una|alg[úu]n|alguna|el|la|los|las)?\\s*${_QUIEN}\\b`, 'i'),
  // «quiero que me atienda una persona», «¿me puede atender alguien del equipo?»
  new RegExp(`\\b(atienda|atiende|atiendan|atender|atenderme)\\b[^.!?]{0,20}\\b${_QUIEN}\\b`, 'i'),
  // «¿hay alguien ahí?», «¿hay alguna persona?» — preguntar si hay alguien al
  // otro lado ES pedir una persona, por mucho que no lleve verbo de petición.
  new RegExp('\\bhay\\s+(?:alg[úu]n[ao]?\\s+)?(?:alguien|persona|agente|humano)\\b', 'i'),
  // «Con una persona, por favor» — el mensaje ENTERO es la petición. Casi
  // siempre es la respuesta a un «¿te paso con alguien?» del propio bot, y
  // volver a enseñarle los botones es el aro de más del 6/11/2026.
  new RegExp(`^\\s*(?:con|a)\\s+(?:un|una|alg[úu]n[ao]?)\\s*${_QUIEN}\\b`, 'i'),
  new RegExp(`\\b(quiero|necesito|prefiero|puedo|podr[íi]a|quisiera|me\\s+gustar[íi]a|d[ée]jame)\\b[^.!?]{0,25}\\bhablar\\b[^.!?]{0,20}\\b${_QUIEN}\\b`, 'i'),
  new RegExp(`\\bhablar\\s+con\\s+(?:un|una|alg[úu]n|el|la)?\\s*${_QUIEN}\\b`, 'i'),
  // En inglés, que el bot también atiende.
  /\b(connect|put|transfer)\s+me\b[^.!?]{0,20}\b(agent|person|someone|human)\b/i,
  /\b(i\s+want|i'd\s+like|can\s+i|let\s+me)\b[^.!?]{0,20}\b(speak|talk)\b[^.!?]{0,20}\b(agent|person|someone|human)\b/i,
];

// «No quiero hablar con nadie», «sin pasarme con una persona»: lo contrario.
const _NO_QUIERE = /\bno\s+(quiero|necesito|hace\s+falta|me\s+pases)\b|\bsin\s+(hablar|pasarme)\b/i;

function pidioHablarConAlguien(texto) {
  const t = String(texto || '');
  if (_NO_QUIERE.test(t)) return false;
  return PIDE_UNA_PERSONA.some((re) => re.test(t));
}

function esProblemaDeCuenta(texto) {
  return /\b(contrase[nñ]a|password|restablec|recuperar (?:mi )?(?:cuenta|acceso)|iniciar sesi[oó]n|login|no puedo (?:entrar|acceder)|no me deja (?:entrar|acceder)|mi cuenta|correo de confirmaci[oó]n|no me llega (?:el|ning[uú]n) (?:correo|email|mail))\b/i.test(
    String(texto || '')
  );
}

// Lo que se le dice ANTES de ofrecerle la persona, cuando el problema es de
// cuenta. Va como prefijo de los botones de escalado (ver whatsapp-webhook.js):
// así el cliente se lleva la salida práctica en el acto y, además, el aviso al
// equipo se dispara de verdad.
// LA CAUSA REAL, casi siempre: el pedido se hizo COMO INVITADO.
//
// El primer caso (8/9/2026) se cerró creyendo que la web tenía algo roto en el
// envío de correos. No era eso: el cliente había pedido como invitado, así que
// nunca llegó a existir una cuenta con su email — y el correo de
// restablecimiento no llega porque no hay nada que restablecer.
//
// Es una confusión que se va a repetir con cualquiera que pida como invitado y
// luego intente entrar, así que el bot la explica en vez de limitarse a pasar
// el marrón. Se dice como lo MÁS PROBABLE, no como un hecho: desde aquí no se
// puede comprobar si esa persona tiene cuenta o no. Y se dan las dos salidas
// (comprar sin cuenta, o crearse una), más la de siempre por email o teléfono.
//
// Sigue enganchado al escalado, pero con botones: si esta explicación le
// resuelve la duda, dice que no y sigue con el bot; si no, pide la persona.
// Aquí NO se ofrecen atajos ni se le manda a hacer nada: pasa a una persona,
// directo y sin preguntar.
//
// Es criterio del dueño, y tiene razón: quien no puede entrar en su cuenta ya
// ha intentado resolverlo solo y ha fallado. Decirle "mándanos el pedido por
// email" es darle MÁS trabajo a quien viene precisamente porque algo no le
// funciona. Y ponerle un botón de "¿quieres hablar con una persona?" es un aro
// más: la respuesta es obviamente sí.
//
// Se le dice la causa probable porque es información útil de verdad (casi
// siempre pidió como invitado y no hay cuenta que recuperar), pero como dato,
// no como tarea.
const CUENTA_ABIERTO = `Entiendo, y siento el lío. Lo más habitual cuando pasa esto es que el pedido se hiciera como invitado, sin llegar a crear cuenta: en ese caso no hay contraseña que recuperar, y por eso no te llega el correo. En cualquier caso, esto lo mira una persona del equipo — le paso tu conversación ahora mismo y te contesta directamente. Si prefieres llamar, estamos en el ${STORES[0].phone} (${STORES[0].hours}).`;

const CUENTA_CERRADO = `Entiendo, y siento el lío. Lo más habitual cuando pasa esto es que el pedido se hiciera como invitado, sin llegar a crear cuenta: en ese caso no hay contraseña que recuperar, y por eso no te llega el correo. Le paso tu conversación a una persona del equipo. Ahora mismo estamos cerrados (${STORES[0].hours}), así que te contestará en cuanto abramos.`;

const CUENTA_ABIERTO_EN = `I understand, and I'm sorry about the trouble. The most common reason for this is that the order was placed as a guest, without ever creating an account: in that case there's no password to recover, which is why the email never arrives. Either way, someone from the team will look at this — I'm passing your conversation on right now and they'll get back to you directly. If you'd rather call, we're on ${STORES[0].phone} (${STORES[0].hoursEn}).`;

const CUENTA_CERRADO_EN = `I understand, and I'm sorry about the trouble. The most common reason for this is that the order was placed as a guest, without ever creating an account: in that case there's no password to recover, which is why the email never arrives. I'm passing your conversation on to someone from the team. We're closed at the moment (${STORES[0].hoursEn}), so they'll get back to you as soon as we're open.`;

function mensajeProblemaDeCuenta(idioma = 'es') {
  if (idioma === 'en') return isWithinBusinessHours() ? CUENTA_ABIERTO_EN : CUENTA_CERRADO_EN;
  return isWithinBusinessHours() ? CUENTA_ABIERTO : CUENTA_CERRADO;
}

const AGENTE_INFO_ABIERTO = `Claro, ahora mismo un miembro del equipo revisará tu conversación y te atenderá personalmente. Si es urgente, también puedes llamarnos directamente al ${STORES[0].phone} en horario de tienda (${STORES[0].hours}).`;

const AGENTE_INFO_CERRADO = `Ahora mismo estamos fuera del horario comercial (${STORES[0].hours}). Un miembro del equipo atenderá tu petición en cuanto retomemos la actividad.`;

// En inglés. El escalado es lo ÚNICO que se le sigue permitiendo a una regla
// fija cuando el cliente escribe en inglés (ver el webhook), porque poner en
// contacto con una persona importa más que el idioma — así que tiene que estar
// traducido, o se acaba escalando en español a quien no lo entiende.
const AGENTE_INFO_ABIERTO_EN = `Of course — someone from the team will look at your conversation right now and get back to you personally. If it's urgent, you can also call us on ${STORES[0].phone} during shop hours (${STORES[0].hoursEn}).`;

const AGENTE_INFO_CERRADO_EN = `We're closed at the moment (${STORES[0].hoursEn}). Someone from the team will get back to you as soon as we're open again.`;

function agenteInfoEn(idioma) {
  if (idioma === 'en') return isWithinBusinessHours() ? AGENTE_INFO_ABIERTO_EN : AGENTE_INFO_CERRADO_EN;
  return agenteInfo();
}

// Para reconocer el mensaje de escalado en cualquiera de los dos idiomas.
function isAgenteInfoEnCualquierIdioma(text) {
  return isAgenteInfoMessage(text) || text === AGENTE_INFO_ABIERTO_EN || text === AGENTE_INFO_CERRADO_EN;
}

function agenteInfo() {
  return isWithinBusinessHours() ? AGENTE_INFO_ABIERTO : AGENTE_INFO_CERRADO;
}

// Para detectar si un texto ya guardado es "el" mensaje de escalado a persona,
// sin importar si se mandó en horario o fuera de horario.
function isAgenteInfoMessage(text) {
  return text === AGENTE_INFO_ABIERTO || text === AGENTE_INFO_CERRADO;
}

// La regla de "hablar con alguien"/queja hace match por substring, así que un
// mensaje como "no quiero hablar con una persona" también la dispara aunque el
// cliente esté diciendo justo lo contrario. Si el mensaje contiene una negación
// clara delante, no se escala (se deja pasar a la IA en vez de ofrecer el botón).
const NEGATION_MARKERS = ['no quiero', 'no necesito', 'no hace falta', 'no me hace falta', 'sin necesidad de', 'no quisiera', "don't want", 'do not want', "don't need"];

function agenteInfoOrDecline(normalizedText) {
  const declined = NEGATION_MARKERS.some((marker) => normalizedText.includes(marker));
  return declined ? null : agenteInfo();
}

const PEDIDOS_INFO = `Para el seguimiento de tu pedido o cualquier incidencia relacionada, lo mejor es que contactes directamente con el departamento de Pedidos: ${STORES[0].phone} (extensión 2) o pedidos@ofipapelsl.com.`;

// Cuando preguntan por el estado de un pedido concreto, en vez de dar solo el
// contacto (PEDIDOS_INFO) se arranca una búsqueda real en WooCommerce — este texto
// hace de sentinela (como SELLOS_QUESTION) y a la vez es la pregunta real que se le
// manda al cliente para empezar esa búsqueda (ver whatsapp-webhook.js).
const PEDIDO_ESTADO_TRIGGER = 'Claro, dime el número de tu pedido (lo tienes en el email de confirmación) y te digo en qué estado está.';

function isPedidoEstadoQuestion(text) {
  return text === PEDIDO_ESTADO_TRIGGER;
}

// EL PLAZO GENÉRICO NO CONTESTA «¿CUÁNDO LLEGA EL MÍO?».
//
// La regla de envíos cuenta los portes y los plazos de cada isla, y está bien
// para «¿cuánto tardáis?». Pero cuando el cliente trae SU número de pedido
// —«684824 donataco, quiero saber cuando entregan mi Pedido»— lo que quiere es
// el estado de ESE pedido, no la tabla de plazos.
//
// Salió el 16/11/2026, y de rebote: al añadir «cuándo entregan» a las palabras
// clave de envíos (para que esa pregunta no se fuera a la IA), la regla empezó
// a comerse también los mensajes que traen número de pedido. Con número, manda
// el pedido; sin número, manda la regla de envíos, como siempre.
function esRespuestaDeEnvios(text) {
  if (!text) return false;
  return String(text).startsWith(ENVIOS_GENERAL_INTRO) || ISLAND_SHIPPING.some(
    (isla) => String(text).startsWith(`A ${isla.name} el envío es gratis`)
  );
}

// Las dos en inglés. El flujo de "estado de mi pedido" es el único camino de
// reglas fijas que un cliente en inglés recorre entero (lo arranca la IA o el
// atajo del número suelto, no una regla de FAQ), así que sus textos tienen que
// estar traducidos o la conversación vuelve al español a mitad — que es
// exactamente lo que se vio en real el 10/9/2026.
const PEDIDOS_INFO_EN = `To track your order or for any issue related to it, the best thing is to contact our Orders department directly: ${STORES[0].phone} (extension 2) or pedidos@ofipapelsl.com.`;

const PEDIDO_ESTADO_TRIGGER_EN = "Sure — tell me your order number (it's in your confirmation email) and I'll check its status for you.";

function pedidosInfo(idioma = 'es') {
  return idioma === 'en' ? PEDIDOS_INFO_EN : PEDIDOS_INFO;
}

function pedidoEstadoTrigger(idioma = 'es') {
  return idioma === 'en' ? PEDIDO_ESTADO_TRIGGER_EN : PEDIDO_ESTADO_TRIGGER;
}

// Las facturas de un pedido las lleva el repartidor con la mercancía: quien
// pregunta por la suya normalmente no sabe eso, no le falta nada. Por eso se
// dice primero, y solo después la vía para pedir una copia.
//
// Va a Pedidos, no a Administración: la copia de la factura de un pedido la
// saca quien gestionó el pedido. Administración es para pagos, cuentas e
// impagos, que es otra cosa.
//
// IMPORTANTE: esto solo se cuenta si el cliente pregunta por la factura. No es
// información que haya que meter en cualquier respuesta sobre un pedido.
const FACTURA_INFO = `La factura te la entrega el repartidor junto con la mercancía, dentro del pedido. Si no te la dejó o necesitas otra copia, escribe a pedidos@ofipapelsl.com con el número de pedido y te la mandan — o llama al ${STORES[0].phone} (extensión 2).`;

const ADMINISTRACION_INFO = `Para temas administrativos (facturas, pagos, cuentas) contacta directamente con Administración: ${STORES[0].phone} (extensión 1) o administracion@ofipapelsl.com.`;

// Currículums y ofertas de empleo van SIEMPRE a comercial@ofipapelsl.com. Sin
// esta regla lo contestaba la IA por su cuenta y se inventaba los detalles
// (mencionó un departamento de Recursos Humanos y una sección "Trabaja con
// Nosotros" en la web, y acabó dando el email de pedidos).
const EMPLEO_INFO = `Para enviar tu currículum o preguntar por ofertas de empleo, escribe a comercial@ofipapelsl.com — es el correo que gestiona las candidaturas. ¡Mucha suerte!`;

// Los presupuestos de material escolar y de colegios/cursos NO se atienden por
// WhatsApp (criterio del propietario): llevan una lista larga, a menudo en foto,
// y los prepara el departamento de Pedidos. Se remite ahí en vez de escalar a
// una persona por este canal, que es lo que se hacía con cualquier presupuesto.
// Se ofrecen las dos vías reales, y en el orden en que de verdad se usan: lo
// normal es traer la lista a la tienda, pero mucha gente prefiere no desplazarse
// y que se lo demos hecho. Lo que Pedidos necesita para no tener que
// repreguntar es siempre lo mismo: la lista, el centro y el curso.
const PRESUPUESTO_ESCOLAR_INFO = `Los presupuestos de material escolar no los gestionamos por WhatsApp, pero tienes dos formas fáciles:

📍 *En tienda*: pásate por cualquiera de nuestras tiendas con la lista del colegio y te preparamos el pedido allí mismo.

📧 *Por correo*, si prefieres no desplazarte: manda la lista a pedidos@ofipapelsl.com (vale una foto), indicando el *nombre del centro* y el *curso*. Te preparamos el presupuesto y te contestamos por ahí.`;

// Señales de que un presupuesto es escolar. Se comprueban con límites de palabra
// para no engancharse dentro de otra: sin eso, "curso" saltaría con "concurso" y
// "eso" (la etapa) con media frase en español. Por lo mismo, "eso" solo cuenta
// escrito en mayúsculas o junto a "la/el", que es como se usa de verdad.
const ESCOLAR_RE = new RegExp(
  '(^|[^a-z])(' +
    [
      'colegio', 'colegios', 'cole', 'escolar', 'escolares', 'instituto', 'institutos',
      'alumno', 'alumnos', 'alumna', 'alumnas', 'alumnado', 'ampa', 'guarderia',
      'infantil', 'primaria', 'secundaria', 'bachillerato', 'preescolar',
      'curso escolar', 'lista de material', 'listado de material', 'libros de texto',
      'material del cole', 'material para el cole', 'vuelta al cole',
    ].join('|') +
    ')([^a-z]|$)',
  'i'
);

function isPresupuestoEscolar(normalizedText) {
  return ESCOLAR_RE.test(normalizedText);
}

// Un presupuesto escolar va a Pedidos; cualquier otro presupuesto sigue pasando
// con una persona, como hasta ahora.
function presupuestoReply(normalizedText) {
  return isPresupuestoEscolar(normalizedText) ? PRESUPUESTO_ESCOLAR_INFO : agenteInfo();
}

const REPROGRAFIA_INFO = `Imprimimos todo tipo de documentos, en blanco y negro o a color, desde A4 hasta A3 (el tamaño más grande que hacemos). Hay distintos tipos de papel según lo que necesites, y el precio varía según la cantidad y el acabado — por eso, para impresiones, copias, fotocopias, encuadernados, plastificados, folletos, tarjetas de visita, sellos personalizados, talonarios, tarjetas para bodas o cualquier trabajo de imprenta (y sobre todo para precios), lo mejor es contactar directamente con el departamento de Reprografía: ${STORES[0].phone} extensión 3010, o impresion.ofipapel@gmail.com. Los sellos personalizados se piden en la tienda de Los Cristianos o desde la web (indicando el diseño en las observaciones del pedido, o por email si lleva logotipo).`;

const REPROGRAFIA_CONTACT = `${STORES[0].phone} extensión 3010, o impresion.ofipapel@gmail.com`;

// En vez de soltar la parrafada de las dos vías, se le pregunta al cliente cuál
// prefiere (con botones) y se le da solo el dato que le corresponde.
const SELLOS_QUESTION = '¿Vas a pedir el sello desde la web o prefieres pasar por la tienda de Los Cristianos?';

const SELLOS_FABRICACION_INFO = 'La fabricación es casi al instante, aunque depende un poco del volumen de trabajo que haya en producción en ese momento.';

const SELLOS_WEB_INFO = `Busca el producto "Sello Printy Brother" en la web — hay varios tamaños disponibles y cada uno tiene su precio (varía según el tamaño). Si el diseño es sencillo, indícalo en las observaciones del pedido; si lleva logotipo o es más complejo, mándanos el diseño por email a impresion.ofipapel@gmail.com después de finalizar el pedido. Antes de imprimirlo, siempre te enviamos una prueba para que nos des el OK. ${SELLOS_FABRICACION_INFO}`;

const SELLOS_TIENDA_INFO = `Perfecto, puedes pasar por la tienda de Los Cristianos (C/ Bulevar Chajofe, n.º 4) o llamar al ${REPROGRAFIA_CONTACT} para que te asesoren sobre el diseño, el tamaño y el precio (varía según el tamaño elegido). ${SELLOS_FABRICACION_INFO}`;

// Para detectar si un texto ya guardado es "la" pregunta de web/tienda de sellos
// (mismo patrón que isAgenteInfoMessage), y así el webhook sepa cuándo mandar los
// botones en vez de la respuesta de texto normal.
function isSellosQuestion(text) {
  return text === SELLOS_QUESTION;
}

// Sentinela para cuando la IA no tiene ninguna respuesta fiable: en vez de dejar que
// improvise una promesa vacía ("le paso tu consulta al equipo") o se limite a decir
// "no lo sé" sin más, se le instruye (ver AI_SYSTEM_PROMPT) a devolver EXACTAMENTE
// este texto — así whatsapp-webhook.js lo detecta y dispara el flujo real de
// escalado (botones Sí/No) en vez de mandar la frase tal cual como si fuera la
// respuesta final.
const NO_SE_LA_RESPUESTA = 'Lo siento, no tengo la respuesta para eso, pero puedo pasarte con un agente.';

// Se comprueba por "includes", no por igualdad exacta: la IA (aunque se le pida
// literalmente esa frase y nada más) a veces le añade una frase propia delante o
// detrás ("No tengo información sobre ese producto en concreto. Lo siento..."), y
// con igualdad exacta ese caso NO se detectaba — se mandaba como texto normal en
// vez de disparar el escalado real, y el cliente se quedaba con una respuesta a
// medias (y el siguiente mensaje suyo volvía a caer en la IA, que podía inventarse
// una promesa falsa tipo "te paso con un agente ahora mismo"). Con "includes" da
// igual lo que la IA añada alrededor: si la frase exacta aparece en algún punto,
// se dispara el escalado real de todas formas.
function isNoSeLaRespuesta(text) {
  return (text || '').includes(NO_SE_LA_RESPUESTA);
}

// Red de seguridad determinista: pedirle a la IA por instrucciones que no confirme
// productos concretos sin datos reales AYUDA, pero no es 100% fiable — un modelo
// rápido como Haiku a veces igualmente suelta un "sí, vendemos ese tipo de
// artículos" por pura plausibilidad (se ha visto en pruebas reales, con productos
// inventados como "reparador de arañazos" o "sangrías de fibra"). En vez de confiar
// en que la IA se porte bien siempre, se analiza su propia respuesta: si confirma
// con un "sí, vendemos/tenemos" (verbos de catálogo/stock de PRODUCTO) sin que
// haya venido de una regla fija, no nos fiamos y se sustituye entera por la
// respuesta segura. Ojo: solo "vendemos"/"tenemos" — "hacemos" se quitó porque
// también sale en confirmaciones legítimas de SERVICIOS que la IA sí conoce de
// verdad (p. ej. "sí, hacemos entregas a otras islas", que es un hecho real de
// ENVIOS_INFO, no una invención) y daba falsos positivos.
// Sin datos de catálogo, cualquier "sí, tenemos" es inventado. El patrón era
// demasiado estrecho — solo pillaba "sí tenemos" y "sí vendemos" pegados — y
// "Sí, claro que tenemos plumas estilográficas" se le colaba entero al cliente
// como si fuera un dato (5/10/2026). Ampliarlo no tiene coste: esto solo se
// mira cuando NO hay resultados de catálogo, así que una confirmación aquí es
// inventada por definición, y lo que dispara ahora es buscar de verdad antes de
// contestar (ver whatsapp-webhook.js).
//
// OJO CON EL \b DETRÁS DE «Sí». En JavaScript la «í» NO es carácter de palabra,
// así que un \b detrás de «sí» no casa donde uno cree: con «Sí, tenemos» el
// patrón fallaba y la confirmación se le colaba entera al cliente. Solo saltaba
// escrito sin tilde («Si, tenemos»), que es justo lo que la IA no escribe.
// Comprobado el 2/11/2026 con «Sí, tenemos tornillos de rosca chapa»: esta red
// llevaba ciega desde que se escribió para el caso que la motivó. Es el mismo
// fallo que ya se corrigió en los verbos en futuro («comentaré»), y por eso
// aquí va (?![a-z]) en vez de \b.
const FALSE_CONFIDENCE_PATTERN =
  /\b(s[ií]|claro|por supuesto|desde luego|efectivamente)(?![a-z])[,!]?\s+(?:que\s+)?(vendemos|tenemos|disponemos|contamos)\b/i;

// CONFIRMAR UN PRODUCTO QUE NO ESTÁ EN LOS RESULTADOS.
//
// La red de arriba solo se mira cuando la búsqueda vuelve VACÍA. Pero el
// 2/11/2026, con resultados en la mano —ninguno un tornillo—, la IA contestó
// «Sí, tenemos tornillos de rosca chapa» y el enlace que mandó daba «No se
// encontraron resultados». O sea: tener catálogo no es tener ESO.
//
// Es la lección del cartón pluma a medio aplicar. Entonces se tapó que no se
// inventara las MEDIDAS teniendo catálogo; faltaba que no confirmara el
// PRODUCTO. La comprobación es la misma de siempre y no depende de que la IA
// se porte bien: lo que el cliente pidió tiene que aparecer en lo que la
// búsqueda devolvió. Si no aparece por ningún lado, la confirmación es suya.
const CONFIRMA_TENER = /\b(tenemos|vendemos|disponemos|contamos|trabajamos)\b/gi;

// «NO tenemos», «no lo vendemos»: negar no es confirmar. Se mira lo que hay
// justo delante del verbo, no toda la frase, para no tragarse un «no» que
// pertenece a otra oración.
function esNegacion(texto, posicion) {
  return /\bno\b[\s\w]{0,12}$/i.test(texto.slice(Math.max(0, posicion - 20), posicion));
}

function afirmaTenerAlgo(texto) {
  return loQueAfirmaTener(texto) !== null;
}

// Lo que viene DETRÁS del verbo, que es lo que la IA dice tener. Devuelve null
// si no afirma tener nada.
//
// Hace falta saberlo porque «tenemos» no siempre habla de un artículo
// (30/12/2026): a «¿se puede pagar con tarjeta?» la IA contesta «sí, contamos
// con datáfono» y a «¿tenéis parking?», «sí, disponemos de aparcamiento». Las
// dos son correctas y las dos llevan el verbo, así que mirar solo el verbo
// convierte cualquier pregunta de circunstancias en una confirmación de
// producto inventada. Lo que distingue el caso de verdad —«sí, tenemos
// tornillos de rosca chapa»— es que detrás del verbo está lo que pidió el
// cliente.
const HASTA_PUNTUACION = /[.!?;]/;
function loQueAfirmaTener(texto) {
  const t = String(texto || '');
  CONFIRMA_TENER.lastIndex = 0;
  let m;
  while ((m = CONFIRMA_TENER.exec(t)) !== null) {
    // «tenemos que pedirlo», «tenemos previsto»: no es tener el artículo.
    if (/^\s+(que|previsto|pensado)\b/i.test(t.slice(m.index + m[0].length))) continue;
    if (esNegacion(t, m.index)) continue;
    const detras = t.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const corte = detras.search(HASTA_PUNTUACION);
    return corte === -1 ? detras : detras.slice(0, corte);
  }
  return null;
}

function sinAcentos(texto) {
  return String(texto || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Devuelve las palabras del cliente que NO aparecen en los resultados, o []
// si la respuesta no confirma nada o sí hay respaldo. Con el mensaje vacío de
// contenido propio («¿tenéis de eso?») devuelve [] a propósito: sin saber qué
// pidió, no se puede decir que falte.
function confirmaLoQueNoHay(respuesta, contexto, textoCliente) {
  const afirma = loQueAfirmaTener(respuesta);
  if (afirma === null) return [];
  const pedidas = palabrasPropias(sinAcentos(textoCliente));
  if (pedidas.length === 0) return [];
  // Lo que la IA dice tener tiene que ser LO QUE PIDIÓ EL CLIENTE. Si detrás
  // del verbo no hay ni una de sus palabras, está hablando de otra cosa
  // («contamos con datáfono», «disponemos de aparcamiento») y esto no es una
  // confirmación de producto. Ver loQueAfirmaTener.
  const loDicho = sinAcentos(afirma);
  if (!pedidas.some((p) => loDicho.includes(p))) return [];
  const hay = sinAcentos(contexto);
  const sinRespaldo = pedidas.filter((p) => !hay.includes(p));
  // Basta con que UNA de las palabras del cliente esté en los resultados para
  // dar la confirmación por respaldada: quien pide «tornillos de rosca chapa»
  // y recibe tornillos está servido aunque no diga «chapa» en ninguna ficha.
  return sinRespaldo.length === pedidas.length ? sinRespaldo : [];
}

// ¿El mensaje trae una referencia de producto? ("305XL", "TN-248", "nº305",
// "XP-4200"...). Sirve para no dejar que una regla de contexto se coma una
// consulta de producto — ver reglaDeContexto más abajo.
const REFERENCIA_DE_PRODUCTO = new RegExp(
  [
    '\\d{2,4}\\s?xx?l', //          603XL, 305XXL
    '\\d{2,4}-?[ax]', //             219X, 415-A, 212A — el formato de los tóneres HP
    '[a-z]{2,4}-?\\d{2,5}[a-z]{0,3}', // TN-248, TK5490, XP-4200
    'n[ºo°]\\s?\\d{2,4}', //          nº305
  ].map((forma) => `(?<![a-z0-9])(?:${forma})(?![a-z0-9])`).join('|'),
  'i'
);

function pareceConsultaDeProducto(text) {
  return REFERENCIA_DE_PRODUCTO.test(String(text || ''));
}

// ¿EL MENSAJE NOMBRA UN ARTÍCULO DE LOS QUE VENDEMOS?
//
// Encontrado con el sondeo del 8/11/2026 (`scripts/sondeo-bot.js`), y es el
// agujero más grande que había: para decidir si se mira el catálogo se
// buscaban **formas de preguntar** («tenéis», «precio», «busco»…). Pero media
// clientela no pregunta, enumera:
//
//   «post it amarillos»        «boligrafos bic azules»
//   «sillas de oficina»        «una calculadora cientifica»
//   «carton pluma 100x140»     «archivadores de palanca»
//
// De 18 formas normales de pedir algo, 16 no abrían la puerta: el catálogo no
// se miraba y contestaba la IA de memoria. Se tapaba a medias porque, si la IA
// intentaba confirmar un producto, eso disparaba una segunda búsqueda — pero
// eso depende de que la IA lo intente, y desde que la respuesta de producto la
// escribe el catálogo (8/11/2026) esa búsqueda tardía ya no sirve: llega
// después del punto donde se compone la respuesta.
//
// La señal de verdad no es el verbo: es **nombrar una cosa de la tienda**. Así
// que esto es el vocabulario del negocio. Buscar de más solo cuesta unos
// segundos; buscar de menos es contestar a ciegas, que es lo que llevamos dos
// semanas pagando.
//
// NO se invierte la puerta («buscar siempre salvo…») a propósito: ahora que la
// respuesta de producto sale del catálogo, una búsqueda sobre «cuánto es 2+2»
// podría devolver cualquier cosa por parecido y acabar en una lista de precios
// a quien no ha pedido nada. Por eso hace falta que el mensaje nombre algo.
//
// Las reglas fijas (horarios, envíos, pedidos, devoluciones, quejas) contestan
// y cortan el turno ANTES de llegar aquí, así que esta lista no compite con
// ellas.
const ARTICULOS = [
  // Papel y soportes
  'papel', 'papeles', 'folio', 'folios', 'cartulina', 'carton', 'cartones', 'pluma', 'plumas',
  'resma', 'resmas', 'bloc', 'blocs', 'cuaderno', 'cuadernos', 'libreta', 'libretas',
  'agenda', 'agendas', 'calendario', 'calendarios', 'planning', 'cuadriculado',
  // Archivo
  'archivador', 'archivadores', 'archivadora', 'archivadoras', 'carpeta', 'carpetas', 'subcarpeta', 'subcarpetas',
  'funda', 'fundas', 'clasificador', 'clasificadores', 'revistero', 'revisteros',
  'caja', 'cajas', 'cajonera', 'cajoneras', 'separador', 'separadores', 'portafolios',
  // Escritura
  'boligrafo', 'boligrafos', 'boli', 'bolis', 'portaminas', 'lapiz', 'lapices', 'lapicero',
  'goma', 'gomas', 'sacapuntas', 'afilalapices', 'rotulador', 'rotuladores', 'marcador',
  'marcadores', 'subrayador', 'subrayadores', 'tiza', 'tizas', 'mina', 'minas',
  'recambio', 'recambios', 'estilografica', 'estilograficas',
  // Manualidades y bellas artes
  'pincel', 'pinceles', 'acuarela', 'acuarelas', 'tempera', 'temperas', 'plastilina',
  'cera', 'ceras', 'oleo', 'lienzo', 'lienzos', 'bastidor', 'purpurina', 'goma eva',
  // Pegar y unir
  'pegamento', 'pegamentos', 'cola', 'spray', 'celo', 'cinta', 'cintas', 'precinto',
  'grapadora', 'grapadoras', 'grapa', 'grapas', 'clip', 'clips', 'chincheta', 'chinchetas',
  'quitagrapas', 'taladradora', 'taladro', 'perforadora', 'encuadernadora', 'canutillo',
  // Cortar y medir
  'tijera', 'tijeras', 'cutter', 'cuter', 'regla', 'reglas', 'escuadra', 'cartabon',
  'compas', 'metro', 'guillotina',
  // Informática y consumibles
  'calculadora', 'calculadoras', 'impresora', 'impresoras', 'cartucho', 'cartuchos',
  'toner', 'toners', 'tinta', 'tintas', 'multifuncion', 'escaner', 'destructora',
  'plastificadora', 'laminadora', 'monitor', 'teclado', 'raton', 'usb', 'pendrive',
  'disco', 'cable', 'cables', 'cargador', 'auriculares', 'altavoz', 'altavoces', 'webcam',
  'pila', 'pilas', 'bateria', 'baterias', 'alfombrilla', 'funda de portatil',
  // Mobiliario
  'silla', 'sillas', 'sillon', 'sillones', 'mesa', 'mesas', 'escritorio', 'armario',
  'estanteria', 'estanterias', 'lampara', 'flexo', 'papelera', 'papeleras',
  'pizarra', 'pizarras', 'corcho', 'rotafolios', 'atril', 'expositor', 'expositores',
  'reposapies', 'percha', 'buzon',
  // Sellos y envíos
  'sello', 'sellos', 'tampon', 'almohadilla', 'sobre', 'sobres', 'bolsa', 'bolsas',
  'etiqueta', 'etiquetas', 'film', 'burbuja', 'embalaje', 'flejado',
  // Escolar y mochilas
  'mochila', 'mochilas', 'estuche', 'estuches', 'portatodo', 'cartera', 'maletin',
  'fiambrera', 'botella', 'termo', 'taza', 'babi', 'bata', 'forro',
  // Limpieza e higiene (lo vendemos a empresas)
  'servilleta', 'servilletas', 'vaso', 'vasos', 'plato', 'platos', 'mantel',
  'guantes', 'mascarilla', 'mascarillas', 'gel', 'jabon', 'bayeta', 'fregona',
  'escoba', 'detergente', 'lejia', 'ambientador', 'higienico', 'secamanos',
  // Marcas (nombrar una marca es nombrar un producto)
  'bic', 'pilot', 'staedtler', 'faber', 'castell', 'posca', 'uni', 'stabilo', 'pelikan',
  'milan', 'oxford', 'finocam', 'miquelrius', 'apli', 'fellowes', 'leitz', 'esselte',
  'petrus', 'dymo', 'casio', 'epson', 'canon', 'brother', 'kyocera', 'lexmark', 'ricoh',
  'post-it', 'postit', 'post it', 'tesa', 'scotch', 'pritt', 'parker', 'waterman', 'sadipal',
  'guarro', 'canson', 'liderpapel', 'grafoplas', 'exacompta', 'erik', 'senfort',
  'mattio', 'navigator', 'rotring', 'edding', 'artline', 'giotto', 'alpino', 'plastidecor',
  // Formatos: fuera de un producto no se escriben
  'a4', 'a3', 'a5', 'a2', 'a6', 'din a4', 'dina4', 'dina 4', 'folio apaisado',
];

// LA MÁQUINA QUE HACE X TAMBIÉN ES UN ARTÍCULO (28/11/2026).
//
// «¿Tienen alguna ETIQUETADORA de precios?» — vendemos seis modelos (MAQUINA
// ETIQUETADORA Apli, Open, la metálica…) y el bot no la reconoció como
// artículo: en el vocabulario estaba «etiqueta», y como cada entrada se busca
// como palabra entera, «etiquetadora» no casaba con nada. Consecuencias en
// cadena en una conversación real: el catálogo no mandaba la respuesta, la IA
// improvisó un «sí tenemos etiquetadoras de precios» y dos mensajes después
// se contradijo («no veo el precio exacto en mis resultados») y mandó al
// cliente a la tienda — teniéndolas, con su precio, en la web.
//
// Esto NO se arregla añadiendo «etiquetadora» a la lista, que es lo que haría
// que mañana faltara otra. En español la herramienta se nombra con el sufijo
// -dor/-dora sobre lo que hace, y eso es una REGLA: la lista ya tiene
// grapadora, perforadora, plastificadora, encuadernadora, taladradora… todas
// metidas a mano una por una. Así que cualquier entrada del vocabulario que
// acabe en vocal vale también con ese sufijo.
//
// Las palabras inventadas que salen de aquí (una «cajadora», una
// «plastilinadora») no existen y no las escribe nadie, así que no abren
// ninguna puerta de más.
const SUFIJOS_DE_MAQUINA = ['dor', 'dora', 'dores', 'doras'];

function formasDelArticulo(a) {
  // «rotulador» → «rotuladora» (la máquina de rotular, que es justo lo que
  // pedía el cliente): el género y el número de una entrada que ya acaba en
  // -dor.
  if (/dor$/.test(a)) return [a, `${a}a`, `${a}es`, `${a}as`];
  if (!/^[a-z]{4,}[aeiou]$/.test(a)) return [a];
  return [a, ...SUFIJOS_DE_MAQUINA.map((s) => a + s)];
}

// Cada entrada se busca como palabra entera, para que «cola» no salte con
// «colaborar» ni «mina» con «terminal». Los acentos se quitan antes, así que
// el vocabulario va sin ellos.
const RE_ARTICULOS = new RegExp(
  '(?<![a-z0-9])(?:'
    + [...new Set(ARTICULOS.flatMap(formasDelArticulo))]
      .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
      .join('|')
    + ')(?![a-z0-9])',
  'i',
);

function nombraUnArticulo(texto) {
  return RE_ARTICULOS.test(sinAcentos(texto));
}

// UN ENVASE NO ES UN ARTÍCULO.
//
// «Caja» está en el vocabulario, y con razón: una caja archivadora es un
// producto. Pero en «quiero una caja», «no sé cuántas pack viene en una caja»
// o «cuántas cajas tengo que pedir», la caja es el ENVASE de lo que se pidió
// antes, no lo que se pide.
//
// Visto en real el 14/11/2026 (propietario: «si analizas el link que pone no
// tiene nada que ver con lo que el cliente pide»). El cliente pidió «una caja
// de bloc de nota blanca A7 para el bar Bojangles» y, tres mensajes después,
// el bot le mandó esto diciendo que eran «todos los blocs A7 que vendemos»:
//
//   ofipapel.net/?s=pack+viene+caja     ← de «No sé cuántas pack viene en una caja»
//
// Cada mensaje de seguimiento armaba su propia búsqueda con sus propias
// palabras. «Hay pedido mínimo» llegó a dar «?s=pedido+minimo».
//
// Esta función dice si lo único «de producto» que hay en el mensaje es el
// envase. Cuando es así, el mensaje NO trae artículo nuevo: habla del de
// antes, y hay que mirar el hilo (ver consultaDelHilo en whatsapp-catalogo.js).
const ENVASES = [
  'caja', 'cajas', 'cajita', 'cajitas',
  'pack', 'packs', 'paquete', 'paquetes',
  'unidad', 'unidades', 'ud', 'uds',
  'blister', 'bolsa', 'bolsas', 'bote', 'botes', 'juego', 'juegos', 'lote', 'lotes',
];
const RE_SOLO_ENVASE = new RegExp(`(?<![a-z0-9])(${ENVASES.join('|')})(?![a-z0-9])`, 'gi');

function soloNombraEnvase(texto) {
  const limpio = sinAcentos(String(texto || ''));
  if (!RE_ARTICULOS.test(limpio)) return false;
  // Se quitan los envases y se vuelve a mirar: si ya no queda ningún artículo,
  // es que el envase era lo único que había.
  return !RE_ARTICULOS.test(limpio.replace(RE_SOLO_ENVASE, ' '));
}

function isUnverifiedConfirmation(text) {
  return FALSE_CONFIDENCE_PATTERN.test(text || '');
}

// La misma red, para la disponibilidad. Saber qué cartucho lleva una impresora
// NO es saber si nos queda: son dos datos distintos y solo el segundo sale del
// catálogo. Visto en real: con la lista de consumibles delante pero sin datos de
// catálogo, contestó "Tenemos cartuchos para la Epson XP-4200 EN STOCK. Los
// modelos DISPONIBLES son los Epson 604" — la referencia era correcta, el stock
// se lo inventó entero.
//
// Solo se mira cuando no hubo resultados reales de búsqueda; con catálogo
// delante, decir "en stock" es legítimo. Y solo afirmaciones: "¿quieres que te
// confirme la disponibilidad?" no es afirmar nada, por eso no entra
// "disponibilidad" a secas.
const STOCK_SIN_DATOS_PATTERN =
  /\ben stock\b|\b(est[áa]n?|hay|tenemos|tengo|quedan|los|las|varios|varias)\s+(\w+\s+){0,3}disponibles?\b/i;

function isUnverifiedStockClaim(text) {
  return STOCK_SIN_DATOS_PATTERN.test(text || '');
}

// QUIEN LLAMA A ALGUIEN POR SU NOMBRE YA CONOCE LA CASA.
//
// «Buenos días Rober!!» — así empezaba la conversación del 29/10/2026 que
// acabó con el bot quedando en recibir film negro. Palabras del propietario:
// «si de entrada me llama Rober es que es alguien conocido».
//
// Y tiene razón: a un bot de atención al cliente no se le saluda por el nombre
// de pila del dueño. Quien lo hace es un proveedor, un comercial, un vecino o
// un amigo — gente cuya conversación no va de precios ni de pedidos, que es lo
// único que el bot sabe hacer. Esta señal llega ANTES de que haya nada que
// corregir, al revés que la red de los compromisos.
//
// Los nombres se añaden aquí cuando entre alguien nuevo al equipo.
const NOMBRES_DEL_EQUIPO = ['rober', 'roberto', 'luis', 'miguel', 'm[óo]nica', 'david'];
const _NOMBRE = `(?:${NOMBRES_DEL_EQUIPO.join('|')})`;
const _SALUDO = '(?:hola|buenas|buenos\\s*d[íi]as|buenas\\s*tardes|buenas\\s*noches|hey|qu[ée]\\s+tal|oye|perdona|disculpa)';

// «soy Luis», «me llamo Miguel», «aquí David»: quien escribe se está
// presentando, no preguntando por nadie. Un cliente que se llame como alguien
// del equipo no puede acabar en una persona por eso.
const _SE_PRESENTA = new RegExp(`\\b(soy|me\\s+llamo|aqu[íi]|habla|les\\s+habla)\\s+${_NOMBRE}\\b`, 'i');

const _PREGUNTA_POR_ALGUIEN = [
  // «Buenos días Rober», «Hola, Luis!»
  new RegExp(`\\b${_SALUDO}[\\s,!¡.·\\-]*${_NOMBRE}\\b`, 'i'),
  // «¿está Rober?», «me pasas con Luis», «quería hablar con Miguel»
  new RegExp(`\\b(est[áa]|se\\s+encuentra|me\\s+pasas\\s+con|p[áa]same\\s+con|hablar\\s+con|preguntar\\s+por)\\s+${_NOMBRE}\\b`, 'i'),
  // «Rober, …» abriendo el mensaje
  new RegExp(`^\\s*${_NOMBRE}\\s*[,:!]`, 'i'),
];

// Devuelve el nombre al que llaman, o null. Se devuelve el nombre para poder
// decirle la verdad a quien escribe: que esa persona no está en este chat.
function preguntaPorAlguienDelEquipo(texto) {
  const t = String(texto || '');
  if (!t.trim() || _SE_PRESENTA.test(t)) return null;
  for (const patron of _PREGUNTA_POR_ALGUIEN) {
    const encontrado = t.match(patron);
    if (encontrado) {
      // El \b final importa: sin él, «Roberto» se extrae como «Rober», porque
      // la alternancia prueba «rober» primero y sin frontera se la queda.
      const nombre = encontrado[0].match(new RegExp(`${_NOMBRE}\\b`, 'i'))[0].toLowerCase();
      return nombre.charAt(0).toUpperCase() + nombre.slice(1);
    }
  }
  return null;
}

function llamaPorSuNombreInfo(nombre, idioma = 'es') {
  return idioma === 'en'
    ? `I'm Ofipapel's virtual assistant — ${nombre} doesn't see this chat. `
    : `Soy el asistente virtual de Ofipapel, y ${nombre} no ve este chat. `;
}

// LO QUE EL BOT NO PUEDE COMPROMETER.
//
// Visto en real el 29/10/2026. Alguien escribió «Buenos días Rober!!» y, acto
// seguido, «Film negro te mando?». El bot contestó:
//
//   «Claro, mándamelo y vemos qué es 👍»
//   «Vale, sin problema. Cuando lo tengas, me lo pasas y te digo si lo vendemos 👍»
//
// No era un cliente preguntando: era alguien OFRECIENDO mercancía — un
// comercial o un proveedor —, y el bot lo aceptó en nombre de Ofipapel. Quedó
// citado para recibir un material que nadie espera y prometió una decisión
// («te digo si lo vendemos») que no puede tomar ni trasladar a nadie. Quien
// escribió se queda esperando una respuesta que no va a llegar nunca.
//
// Por qué no basta con pedírselo al prompt: TODAS las reglas de ahí dan por
// hecho que quien escribe es un cliente que PREGUNTA. Cuando quien escribe
// OFRECE, no hay ninguna regla que le aplique, y la IA hace lo que hace por
// defecto — ser simpática y decir que sí. Así que se comprueba en la respuesta,
// como con los precios y el stock.
//
// Lo que se busca es muy concreto, a propósito: que el bot se cite para
// recibir algo o prometa una decisión comercial. Nada de «mándame una foto» ni
// «pásame el número de pedido», que son su trabajo de todos los días y tienen
// su prueba para que no se los lleve esta red por delante.
const COMPROMISO_PATTERNS = [
  // «te digo si lo vendemos», «te confirmo si nos interesa».
  //
  // OJO: nada de \b justo detrás del verbo. En JavaScript «é» no es carácter de
  // palabra, así que \b detrás de «comentaré» no casa donde uno cree y la red
  // se saltaba media lista de futuros.
  /\bte\s+(digo|dir[ée]|confirmo|confirmar[ée]|aviso|avisar[ée]|comento|comentar[ée]|contesto|contestar[ée]|respondo|responder[ée])(?![a-z])[^.!?]{0,40}\bsi\b[^.!?]{0,40}\b(vendemos|compramos|cogemos|interesa|interesar[íi]a|encaja|nos\s+sirve|nos\s+vale)\b/i,

  // «vemos qué es», «valoramos si nos interesa», «estudiamos tu propuesta»
  /\b(vemos|veremos|miramos|miraremos|valoramos|valoraremos|estudiamos|estudiaremos)\b[^.!?]{0,30}\b(qu[ée]\s+es|si\s+nos\s+interesa|si\s+lo\s+vendemos|tu\s+(producto|propuesta|muestra|oferta))\b/i,

  // Citarse para recibir género: «mándame una muestra», «enséñame tu tarifa».
  // Ojo con "material", que aquí NO entra: «mándame la lista del material» es
  // un presupuesto escolar de verdad.
  /\b(m[áa]ndame|env[íi]ame|tr[áa]eme|ens[ée]ñame|pas[áa]me)\b[^.!?]{0,25}\b(muestra|muestras|tarifa|tarifas|mercanc[íi]a|cat[áa]logo\s+de\s+precios)\b/i,
];

function prometeUnCompromiso(texto) {
  const t = String(texto || '');
  return COMPROMISO_PATTERNS.some((p) => p.test(t));
}

// Lo que se contesta en su lugar. No disimula que el bot no es quien decide, y
// de ahí se sigue con los botones de hablar con una persona.
// Sin «una persona del equipo» dentro: la pregunta del escalado que va justo
// detrás ya lo dice, y juntas quedaba «...una persona del equipo. ¿Quieres que
// te ponga en contacto con una persona del equipo?».
const COMPROMISO_INFO = 'Eso no lo llevo yo. ';
const COMPROMISO_INFO_EN = "That's not something I handle. ";

function compromisoInfo(idioma = 'es') {
  return idioma === 'en' ? COMPROMISO_INFO_EN : COMPROMISO_INFO;
}

// Lo que se contesta cuando la IA confirma algo que no está en los resultados.
//
// No dice «no lo tenemos» —eso tampoco lo sabemos: puede estar en la tienda y
// no en la web— sino lo único que consta de verdad: que no aparece. Y se
// ofrece una persona, que es quien puede mirarlo.
const NO_CONSTA_INFO = 'No me aparece en nuestro catálogo, así que no te lo puedo confirmar yo. ';
const NO_CONSTA_INFO_EN = "I can't find it in our catalogue, so I can't confirm it myself. ";

function noConstaInfo(idioma = 'es') {
  return idioma === 'en' ? NO_CONSTA_INFO_EN : NO_CONSTA_INFO;
}

// UNA MEDIDA QUE NO SALE DE NINGÚN SITIO.
//
// Visto en real el 1/11/2026. Karin preguntó «¿Tenéis papel pluma?» y el bot,
// con unos cuantos cartones pluma de verdad en los resultados, contestó:
//
//   «Sí, tenemos láminas de cartón pluma en varios tamaños y grosores.
//    ¿Qué medida necesitas: A4, A3 o 70x100? ¿Y qué grosor prefieres: 3mm o 5mm?»
//
// Ninguna de esas medidas ni grosores estaba en el catálogo que se le pasó. Se
// las inventó enteras, y a partir de ahí la conversación fue cuesta abajo: le
// confirmó un 70x100 que nadie había visto y acabó diciendo que le daría el
// precio «cuando abramos y tenga acceso al catálogo completo», que es falso.
//
// Es exactamente el mismo fallo que el de los precios inventados, y se
// comprueba igual: cada medida que diga tiene que aparecer en lo que le hemos
// dado de comer o en lo que ha escrito el cliente. Si no aparece, es suya.
//
// Se comparan normalizadas, porque el catálogo escribe «A-4» y la IA «A4», y
// el cliente «70 x 100» y la IA «70x100».
const MEDIDA_A = /\b(?:din\s*)?a-?([2-6])\b/gi;        // A4, A-4, DIN A3
const MEDIDA_POR = /\b(\d{1,3})\s*[x×]\s*(\d{1,4})\b/gi; // 70x100, 70 x 100
const MEDIDA_MM = /\b(\d{1,3})\s*mm\b/gi;               // 3mm, 5 mm
const MEDIDA_GR = /\b(\d{2,3})\s*(?:gr|grs|gramos|g)\b/gi; // 80gr, 100 gramos

function medidasDe(texto) {
  const t = String(texto || '').toLowerCase();
  const encontradas = new Set();
  for (const m of t.matchAll(MEDIDA_A)) encontradas.add(`a${m[1]}`);
  for (const m of t.matchAll(MEDIDA_POR)) encontradas.add(`${m[1]}x${m[2]}`);
  for (const m of t.matchAll(MEDIDA_MM)) encontradas.add(`${m[1]}mm`);
  for (const m of t.matchAll(MEDIDA_GR)) encontradas.add(`${m[1]}gr`);
  return [...encontradas];
}

// Las medidas de la respuesta que no están en `respaldo` (el prompt con los
// resultados del catálogo dentro, más lo que haya escrito el cliente).
function medidasSinRespaldo(respuesta, respaldo) {
  const dichas = medidasDe(respuesta);
  if (dichas.length === 0) return [];
  const respaldadas = new Set(medidasDe(respaldo));
  return dichas.filter((m) => !respaldadas.has(m));
}

// «DÉJAME CONSULTARLO» — UNA CITA QUE NO VA A CUMPLIR.
//
// De la misma conversación: «Déjame consultar si tenemos ese tamaño exacto en
// stock» y «déjame verificar si lo tenemos en blanco». No hay ningún después:
// el bot no vuelve, no consulta nada y nadie se entera. El cliente se queda
// esperando.
//
// Y la peor de todas: «El precio te lo puedo ver cuando abramos y tenga acceso
// al catálogo completo». El catálogo no depende del horario — se consulta
// igual a las cuatro de la mañana. Eso es decirle al cliente una cosa que no
// es, para ganar tiempo.
const MIRARLO_LUEGO_PATTERNS = [
  // «preguntar/pregunte» y «pedir/pida» faltaban (sondeo del 8/11/2026):
  // «déjame que lo pregunte al equipo» es la forma más natural de todas.
  /\bd[ée]jame\s+(?:que\s+)?(?:lo\s+|la\s+|eso\s+)?(consultar|consulte|verificar|verifique|comprobar|compruebe|mirar|mire|revisar|revise|confirmar|confirme|preguntar|pregunte|pedir|pida|averiguar|averig[üu]e)\b/i,
  /\bvoy\s+a\s+(consultar|verificar|comprobar|mirar|revisar|confirmar)\b/i,
  // La mentira del catálogo que «se abre» con la tienda.
  /\b(tenga|tengamos|tener|tenemos)\s+acceso\s+al\s+cat[áa]logo\b/i,
  // Y su hermana, vista el 2/11/2026 a las 19:58: «no tengo acceso al catálogo
  // en tiempo real». También es falso — el catálogo se consulta en ese mismo
  // turno, a cualquier hora. El cliente se queda pensando que el bot está
  // ciego cuando no lo está.
  /\bno\s+tengo\s+acceso\s+al\s+cat[áa]logo\b/i,
  /\bte\s+(?:lo\s+)?(confirmo|digo|aviso)\s+(?:en\s+cuanto|cuando)\s+(?:lo\s+)?(mire|consulte|compruebe|revise|verifique)\b/i,
  // Encontradas con el sondeo del 8/11/2026 (`scripts/sondeo-bot.js`). La red
  // existía; le faltaban las formas más naturales de prometer, que son
  // precisamente las que suenan mejor:
  //
  //   «lo consulto con el almacén y te confirmo en un rato»
  //   «te lo reservo»  ·  «te lo dejo apartado»
  //
  // Son peores que una medida inventada, porque el cliente se queda esperando
  // sin motivo: aquí no hay nadie que vaya a volver con la respuesta, y el
  // mensaje no le llega a ninguna persona. Pasó de verdad con Fabiana
  // (6/11/2026), que se quedó esperando un presupuesto que nunca salió.
  /\b(?:lo|la|eso)\s+(?:consulto|pregunto|miro|reviso|compruebo)\s+(?:con|al)\s+(?:el\s+|la\s+|mi\s+)?(almac[eé]n|equipo|compa[ñn]er|jefe|encargad|tienda|proveedor)/i,
  /\bte\s+(?:lo\s+)?(?:confirmo|aviso|digo|escribo|contesto)\s+(?:en\s+un|en\s+breve|dentro\s+de|luego|m[áa]s\s+tarde|enseguida|ahora\s+mismo|esta\s+(?:tarde|ma[ñn]ana)|ma[ñn]ana)/i,
  /\bte\s+(?:lo\s+)?(?:reservo|aparto|guardo|dejo\s+apartad|tengo\s+apartad)/i,
  /\b(?:me\s+encargo\s+de|yo\s+me\s+encargo|me\s+ocupo\s+de)\b/i,
  /\b(?:paso|traslado|mando|env[ií]o)\s+(?:tu|su|el)\s+(?:mensaje|consulta|petici[oó]n|pedido)\s+(?:a|al)\b/i,
  // Inglés, por el mismo camino.
  /\b(?:let\s+me\s+(?:check|confirm|ask)|i'?ll\s+(?:check|confirm|get\s+back|let\s+you\s+know)|i\s+will\s+check)\b/i,
];

// CONDICIONES DE VENTA QUE NO TENEMOS ESCRITAS EN NINGÚN SITIO.
//
// Visto en real el 14/11/2026 (propietario: «no sé por qué dice que el pedido
// mínimo son varias cajas, no sé de dónde saca eso»):
//
//   cliente: «Hay pedido mínimo»
//   bot:     «Sí, algunos productos tienen pedido mínimo…»
//   cliente: «Quiero una caja»
//   bot:     «si ese bloc tiene pedido mínimo de varias cajas, no podríamos
//             venderte solo una»
//
// En el bot NO HAY ni un solo dato de pedido mínimo: ni FAQ, ni nota, ni nada
// que venga del catálogo. Se lo inventó entero, y encima con consecuencias —
// le dijo a un cliente que a lo mejor no podíamos venderle lo que pedía.
//
// Es la misma familia que los precios, las medidas y el stock: una afirmación
// sobre el negocio que no sale de ningún dato. La diferencia es que aquí no
// hay nada con qué contrastarla, así que la regla es simple: si no hay una
// nota del panel que hable de ello, el bot no opina.
//
// LO QUE DE VERDAD LO CIERRA es que el dato exista. En cuanto se escriba en
// «Aprendizaje del bot» («el pedido mínimo es X», «no hay pedido mínimo»), esa
// nota viaja en el prompt, manda sobre lo que la IA crea saber, y esta red
// deja de saltar sola.
const CONDICIONES_SIN_DATO = [
  /\bpedidos?\s+m[ií]nimos?\b/i,
  /\b(cantidad|compra|importe|unidades)\s+m[ií]nim[ao]s?\b/i,
  /\bm[ií]nimo\s+de\s+(pedido|compra|unidades|cajas)\b/i,
  /\bminimum\s+(order|purchase|quantity)\b/i,
];

// `datos` es todo lo que el bot tenía delante al contestar (catálogo, notas,
// ficha del cliente): si el tema sale ahí, la IA puede hablar de ello.
function condicionSinRespaldo(respuesta, datos = '') {
  const t = String(respuesta || '');
  if (!CONDICIONES_SIN_DATO.some((p) => p.test(t))) return false;
  return !CONDICIONES_SIN_DATO.some((p) => p.test(String(datos || '')));
}

// Lo que se dice en su lugar: lo único cierto.
const SIN_DATO_CONDICION =
  'Eso no lo tengo yo: el pedido mínimo lo confirma el equipo. ';
const SIN_DATO_CONDICION_EN =
  "I don't have that here — the team confirms minimum orders. ";

function sinDatoCondicion(idioma = 'es') {
  return idioma === 'en' ? SIN_DATO_CONDICION_EN : SIN_DATO_CONDICION;
}

function prometeMirarloLuego(texto) {
  const t = String(texto || '');
  return MIRARLO_LUEGO_PATTERNS.some((p) => p.test(t));
}

// OJO al tocar estos patrones: `ESPERA_REPLY` («estoy consultando el catálogo
// y te contesto enseguida») encaja con el penúltimo, y es un texto CORRECTO —
// lo manda el webhook cuando delega la búsqueda en la función de segundo
// plano, que sí vuelve con la respuesta. Hoy no pasa por esta red porque se
// manda por su propio camino; si algún día se junta, hay que exceptuarlo.

// UN ENLACE DE PRODUCTO QUE NO EXISTE (8/11/2026).
//
// Encontrado con el sondeo: la IA escribió
// «https://ofipapel.net/producto/oferta-especial-noviembre». No existe. El
// cliente pulsa, le sale un 404 y se queda pensando que la tienda está rota —
// y encima el bot le ha dicho que ahí lo tiene.
//
// Esto no hay que «comprobarlo» contra nada remoto: los enlaces de producto
// válidos son EXACTAMENTE los que devolvió la búsqueda de este turno. Si la
// búsqueda no trajo ninguno, cualquier enlace de producto que aparezca es
// inventado por definición.
//
// No se toca el resto de direcciones: la web (ofipapel.net a secas), un enlace
// de búsqueda, una categoría o el mapa de la tienda son correctos y los ponen
// los textos fijos.
const UN_ENLACE_DE_PRODUCTO = /https?:\/\/[^\s)]*ofipapel\.net\/(?:producto|product|p)\/[^\s)",;]*/gi;

function quitarEnlacesInventados(respuesta, urlsBuenas = []) {
  const buenas = new Set(
    (urlsBuenas || []).filter(Boolean).map((u) => String(u).replace(/\/+$/, '').toLowerCase()),
  );
  const quitados = [];
  const texto = String(respuesta || '').replace(UN_ENLACE_DE_PRODUCTO, (url) => {
    const limpia = url.replace(/[.,;:]+$/, '');
    if (buenas.has(limpia.replace(/\/+$/, '').toLowerCase())) return url;
    quitados.push(limpia);
    return '';
  });
  if (quitados.length === 0) return { texto: String(respuesta || ''), quitados };
  // Al quitar la dirección suele quedar un hueco o una línea suelta («Aquí lo
  // tienes:»), que se recoge para que el mensaje no salga descosido.
  const limpio = texto
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]*(?:aqu[ií] (?:lo|la|los|las) tienes|aqu[ií] te (?:lo|la) dejo|enlace|link)\s*:?\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
  return { texto: limpio, quitados };
}

// UN ENLACE DE BÚSQUEDA QUE NO DEVUELVE NADA (10/12/2026).
//
// Conversación real, un cliente que quería fundas multitaladro folio. El bot
// le mandó TRES enlaces y los tres abrían una página vacía:
//
//   ?s=esselte+623896          → 0 productos
//   ?s=papeles+tentro          → 0 productos  («tentro» es la errata del cliente)
//   ?s=esselte+gb+100x         → 0 productos  («GB» es inglés de la caja)
//
// Y el artículo estaba en la web todo el rato: «fundas multitaladro» da 15, y
// el que quería —FUNDA Multitaladro Fº Polip. EXTRA (Pvp.100u.)— lo encontró
// el propietario a la primera. El cliente pulsó tres veces, no vio nada, y se
// quedó pensando que no lo vendemos.
//
// POR QUÉ PASÓ, que es lo que importa: el comentario de `quitarEnlacesInventados`
// decía que los enlaces de búsqueda «los ponen los textos fijos» y por eso no
// los tocaba. Era falso. La IA también los escribe, de su puño: la prueba es el
// `dgwt_webcas=1` del segundo, una errata que NO EXISTE en ningún sitio de este
// repositorio (`urlDeBusqueda()` escribe `dgwt_wcas`). O sea que la IA compone
// direcciones a mano y nadie las miraba — ni las palabras de dentro, ni si
// llevan a algún sitio.
//
// Dos reglas, y la segunda es la que de verdad cierra esto:
//
//   1. El enlace que sale es el que el bot buscó DE VERDAD (`urlDeBusqueda`),
//      nunca el que la IA haya escrito.
//   2. Si la búsqueda no devolvió ni un producto, NO VA NINGÚN ENLACE. Un
//      enlace a una página vacía es peor que no mandar nada: el cliente
//      concluye que no lo tenemos. Es exactamente lo que pasó tres veces.
const UN_ENLACE_DE_BUSQUEDA = /https?:\/\/[^\s)]*ofipapel\.net\/\?[^\s)",;]*/gi;

function arreglarEnlacesDeBusqueda(respuesta, enlaceBueno, urlsFijas = []) {
  // Los enlaces de las reglas fijas (spray, sillas) son correctos y se quedan:
  // ésos sí los ponen los textos fijos, que es lo que el comentario de arriba
  // daba por cierto para todos.
  const fijas = new Set(
    (urlsFijas || []).filter(Boolean).map((u) => String(u).replace(/\/+$/, '').toLowerCase()),
  );
  const bueno = enlaceBueno ? String(enlaceBueno) : '';
  const mismo = (a, b) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();

  const cambiados = [];
  const texto = String(respuesta || '').replace(UN_ENLACE_DE_BUSQUEDA, (url) => {
    const limpia = url.replace(/[.,;:]+$/, '');
    if (!/[?&]s=/i.test(limpia)) return url;        // no es una búsqueda
    if (fijas.has(limpia.replace(/\/+$/, '').toLowerCase())) return url;
    if (bueno && mismo(limpia, bueno)) return url;  // ya es el bueno
    cambiados.push(limpia);
    return bueno;                                   // vacío si no hay nada que enseñar
  });

  if (cambiados.length === 0) return { texto: String(respuesta || ''), cambiados };

  // Al quitarlo queda el «Aquí puedes ver todas las opciones:» colgando, y un
  // mensaje descosido se lee como un fallo nuestro.
  const limpio = texto
    .replace(/[ \t]{2,}/g, ' ')
    .replace(
      /^[ \t]*(?:aqu[ií] (?:puedes ver|tienes|te dejo)[^\n:]*|mira aqu[ií][^\n:]*|enlace|link)\s*:?\s*$/gim,
      '',
    )
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
  return { texto: limpio, cambiados };
}

// Lo que se contesta en su lugar: la búsqueda de la web, ya hecha.
function respuestaConEnlace(enlace, idioma = 'es') {
  if (!enlace) return null;
  return idioma === 'en'
    ? `Here's everything we have of that, with its sizes, colours and prices: ${enlace}`
    : `Aquí tienes todo lo que tenemos de eso, con sus medidas, colores y precios: ${enlace}`;
}

// UN PRECIO QUE NO SALE DE NINGÚN SITIO.
//
// El 16/10/2026 un cliente preguntó por folios A-4 y se le dijo que costaban
// "12,95€ + IGIC". Valen 3,94€. La búsqueda en el catálogo había vuelto vacía
// (ver los alias de "Dina 4" en woocommerce-client.js), la IA se quedó con el
// nombre del producto —que sí sabía, porque está en una nota— y se inventó la
// cifra. Decirle mal un precio a un cliente es de lo peor que puede hacer este
// bot: se entera en la tienda, con el paquete en la mano.
//
// Esto no se arregla pidiéndole a la IA que no invente (ya se le pide). Se
// arregla COMPROBÁNDOLO: cada cifra con € que diga tiene que aparecer en lo que
// le hemos dado de comer. Si no aparece, es suya.
const PRECIO_EN_TEXTO = /(?:€\s*)?(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:€|eur\b|euros\b)/gi;

function normalizarCifras(texto) {
  // 12,95 y 12.95 son la misma cifra; el catálogo las escribe con punto y la
  // gente (y la IA, en español) con coma.
  return String(texto || '').replace(/(\d)[.,](\d)/g, '$1.$2');
}

function preciosDe(texto) {
  const limpio = normalizarCifras(texto);
  const encontrados = [];
  let m;
  PRECIO_EN_TEXTO.lastIndex = 0;
  while ((m = PRECIO_EN_TEXTO.exec(limpio)) !== null) encontrados.push(m[1]);
  return [...new Set(encontrados)];
}

// Los precios de la respuesta que NO aparecen en el prompt que se le pasó (y el
// prompt lleva dentro los resultados del catálogo de este turno, los envíos por
// isla y todo lo demás). Se reconstruye el prompt con los mismos datos: es solo
// juntar cadenas, no cuesta nada.
function preciosSinRespaldo(respuesta, productContext = null, fichaCliente = null, notas = [], textoDelCliente = '') {
  const precios = preciosDe(respuesta);
  if (precios.length === 0) return [];
  const respaldo = normalizarCifras(buildAiSystemPrompt(productContext, fichaCliente, notas, textoDelCliente));
  return precios.filter((p) => !respaldo.includes(p));
}

const PRODUCTO_NO_VERIFICADO_INFO = `Sí, tengo acceso a todo el catálogo de Ofipapel. ¿Qué estás buscando exactamente? Así te confirmo si lo tenemos y a qué precio.`;

// Un ítem concreto por mensaje (igual que con los envíos): si el cliente pregunta
// por un servicio de Reprografía en concreto, se contesta solo sobre ese, no con
// el listado completo cada vez. "reply" opcional para una respuesta a medida en
// vez de la plantilla genérica (p. ej. sellos, que tiene dos vías de pedido).
const REPROGRAFIA_ITEMS = [
  // 'impresion'/'impresión' a secas NO son keyword: coinciden con "impresionante",
  // "me parece impresionante", etc. — un cumplido sobre la tienda no debe disparar
  // la respuesta de Reprografía. 'impresiones' (plural) sí es seguro.
  { name: 'impresiones', keywords: ['imprimir', 'imprime', 'imprimen', 'imprimimos', 'impresiones'] },
  { name: 'copias', keywords: ['copias'] },
  { name: 'fotocopias', keywords: ['fotocopia', 'fotocopias'] },
  { name: 'encuadernados', keywords: ['encuadernado', 'encuadernados', 'encuadernar'] },
  { name: 'plastificados', keywords: ['plastificado', 'plastificados', 'plastificar'] },
  { name: 'folletos', keywords: ['folletos'] },
  { name: 'tarjetas de visita', keywords: ['tarjetas de visita'] },
  // Antes que "sellos personalizados": si preguntan específicamente por sellos de
  // correos (postales), no se les mete en el flujo de sellos personalizados de goma.
  {
    name: 'sellos de correos',
    keywords: ['sellos de correos', 'sello de correos', 'sellos postales', 'sello postal'],
    reply: 'No, no vendemos sellos de correos (postales) — eso lo gestiona Correos. Si buscas un sello personalizado (de goma, para negocio), sí lo hacemos: dime y te explico cómo pedirlo.',
  },
  { name: 'sellos personalizados', keywords: ['sellos personalizados', 'sello personalizado', 'sellos', 'sello'], reply: SELLOS_QUESTION },
  { name: 'talonarios', keywords: ['talonarios'] },
  { name: 'tarjetas para bodas', keywords: ['tarjetas para bodas'] },
  { name: 'trabajos de imprenta', keywords: ['trabajo de imprenta', 'trabajos de imprenta', 'imprenta'] },
  {
    name: 'escaneado de documentos',
    keywords: ['escaneado', 'escaneados', 'escanear', 'escaneo', 'escanea', 'digitalizar', 'digitalizacion', 'digitalización'],
    reply: `No, no tenemos servicio de escaneado de documentos. Si necesitas otra cosa de Reprografía (impresiones, copias, encuadernados, plastificados...), contacta con el departamento: ${REPROGRAFIA_CONTACT}.`,
  },
];

// "láminas/fundas/bolsas/carteras de plastificar" es el PRODUCTO (las fundas que
// se compran para plastificar uno mismo) — no es lo mismo que "plastificar" como
// SERVICIO (traer un documento para que se lo plastifiquen en Reprografía). Si
// preguntan por el producto, se deja pasar la pregunta (sin match) para que la
// búsqueda real de WooCommerce la responda, en vez de ofrecerles por error el
// servicio de Reprografía.
//
// Y la PLASTIFICADORA es la máquina, que también se vende. Se coló por la puerta
// de atrás: "plastificadora" contiene "plastificado", que era una de las
// palabras clave del servicio. Costó dos veces el mismo cliente real
// (23/9/2026), que escribió "les escribo para saber si finalmente hoy van a
// llevar la plastificadora o es para mañana, dado que hoy todavía no he recibido
// nada en el local" — estaba esperando una entrega, y se le contestó con el
// precio de los plastificados y el teléfono de Reprografía.
const PLASTIFICAR_PRODUCTO_RE =
  /\b(lamina|laminas|funda|fundas|bolsa|bolsas|cartera|carteras)\s+(de\s+)?plastificar|\bplastificadoras?\b/;

// "Escanear el código" (el QR para registrarse, un código de barras...) no tiene
// nada que ver con el servicio de escaneado de documentos de Reprografía —
// comprobado en real: "quiero abrir una cuenta, intento escanear su código pero
// no funciona" recibía como respuesta que no hacemos escaneado de documentos.
const ESCANEAR_CODIGO_RE = /\b(codigo|qr)\b/;

function reprografiaReply(normalizedText) {
  if (PLASTIFICAR_PRODUCTO_RE.test(normalizedText)) return null;
  const item = REPROGRAFIA_ITEMS.find((it) => it.keywords.some((k) => normalizedText.includes(k)));
  if (item && item.name === 'escaneado de documentos' && ESCANEAR_CODIGO_RE.test(normalizedText)) {
    return null;
  }
  if (item) {
    if (item.reply) return item.reply;
    return `Sí, hacemos ${item.name}. El precio depende de la cantidad y el acabado, así que para eso o para encargarlo, contacta con Reprografía: ${REPROGRAFIA_CONTACT}.`;
  }
  return REPROGRAFIA_INFO;
}

const PLACAS_VV_INFO = `Los pedidos de placas VV (identificación de vivienda vacacional) tardan entre 2 y 4 días en procesarse, dependiendo del volumen de trabajo que haya en producción en ese momento. Si elegiste recogida en tienda, te avisamos por teléfono en cuanto esté lista.`;

const AGENDAS_INFO = `Tenemos muchísimos modelos y diseños de agendas en stock. En la web solo están los modelos más básicos, que se repiten todos los años; el resto no lo subimos porque cada año cambian los diseños y no es viable mantenerlo actualizado. Te invitamos a pasar por nuestra tienda, donde podrás ver en vivo cada uno de los diseños que tenemos disponibles.`;

const REGALOS_INFO = `Tenemos una campaña de regalos directos según el importe de tu compra. Los regalos disponibles van cambiando cada varias semanas, así que la lista actualizada (con el importe necesario para cada uno) siempre está en la familia de productos "Z-Regalos Promocionales" de la web. Para elegir tu regalo, indícalo en las observaciones del pedido.`;

const COMO_COMPRAR_INFO = `Por este WhatsApp no puedo tomarte el pedido directamente (soy un asistente automático), pero puedes hacerlo tú mismo en la web: entra en https://ofipapel.net, busca el producto por secciones, marcas o con el buscador, añádelo al carrito y ve a "Finalizar Compra" para dejar tus datos y elegir cómo pagar (ahí mismo puedes elegir "Recogida en tienda" en vez de envío a domicilio). Si prefieres que te lo gestionemos nosotros, escribe a pedidos@ofipapelsl.com o llama al ${STORES[0].phone} (extensión 2) indicando qué necesitas.`;

const RECOGIDA_TIENDA_INFO = `Sí, al hacer tu pedido en la web, en el paso de "Finalizar Compra" puedes elegir "Recogida en tienda" en vez de envío a domicilio — a veces resulta más cómodo y rápido pasar a por él, aunque tu pedido ya tenga el envío gratis.`;

const CATALOGO_DESCARGA_INFO = `En la web puedes descargar nuestros catálogos en formato PDF. Si lo prefieres en formato físico, solo tienes que pasar por alguna de nuestras tiendas.`;

const PAGO_INFO = `Formas de pago aceptadas: tarjeta de crédito o débito (Visa, MasterCard, 4B, Euro 6000, Maestro, American Express), transferencia bancaria, contra reembolso, o en tienda (solo para recogidas, con el pedido hecho antes por la web).`;

// NUNCA REPARTIMOS EL MISMO DÍA (dato del propietario, 7/12/2026: «NUNCA
// REPARTIMOS EL MISMO DIA,...ALUCINACION»).
//
// A «quería hacer una compra pero no sé si me lo repartirían hoy» el bot
// contestó «¿en qué isla estás? Y si me dices la hora aproximada en que lo
// harías, te digo si entraría en el reparto de hoy» — ofreciéndole algo que no
// existe, y preguntándole dos cosas para decidir algo que tiene una sola
// respuesta: no.
//
// La IA no se lo inventó de la nada: lo leyó de esta misma frase. «Se gestionan
// ese mismo día» habla de FACTURAR, pero cualquiera —una persona o un modelo—
// lo lee como repartir. La nota por isla (`cutoffNote`) sí lo dice bien, pero
// solo contesta cuando se sabe la isla; ésta es la que contesta cuando no. Así
// que el dato se escribe aquí, donde se leyó mal.
const ENVIOS_GENERAL_INTRO = `Hacemos envíos a toda Canarias, pero no enviamos a Península ni al extranjero. El reparto nunca es el mismo día: un pedido de lunes a viernes antes de las 13:00h se factura ese mismo día y se reparte el día laborable siguiente (después de las 13:00h, un día más; los de fin de semana o festivo se preparan el próximo día laborable y se reparten al siguiente).`;

const PENINSULA_EXTRANJERO_KEYWORDS = ['peninsula', 'península', 'espana peninsular', 'españa peninsular', 'extranjero', 'fuera de españa', 'internacional', 'otro pais', 'otro país'];

// Además de las frases exactas de arriba, cubre variantes tipo "fuera de las Islas
// Canarias", "fuera de la isla de Canarias", etc., que no son un substring literal
// de ninguna keyword fija.
// Provincias españolas fuera de Canarias (las 48 peninsulares + Baleares + Ceuta y
// Melilla; las 2 provincias canarias — Santa Cruz de Tenerife y Las Palmas — no están
// aquí porque esas SÍ tienen servicio y ya las cubre ISLAND_SHIPPING). Así, si el
// cliente nombra una provincia/ciudad concreta en vez de decir "Península", el bot
// contesta directo en lugar de preguntar "¿a qué isla te refieres?".
const PROVINCIAS_FUERA_DE_CANARIAS = [
  'alava', 'araba', 'albacete', 'alicante', 'alacant', 'almeria', 'avila', 'badajoz',
  'baleares', 'illes balears', 'islas baleares', 'mallorca', 'menorca', 'ibiza', 'eivissa',
  'barcelona', 'burgos', 'caceres', 'cadiz', 'cantabria', 'castellon', 'castello',
  'ciudad real', 'cordoba', 'cuenca', 'girona', 'gerona', 'granada', 'guadalajara',
  'gipuzkoa', 'guipuzcoa', 'huelva', 'huesca', 'jaen', 'la rioja', 'leon', 'lleida',
  'lerida', 'lugo', 'madrid', 'malaga', 'murcia', 'navarra', 'nafarroa', 'ourense',
  'orense', 'asturias', 'oviedo', 'palencia', 'pontevedra', 'salamanca', 'segovia',
  'sevilla', 'soria', 'tarragona', 'teruel', 'toledo', 'valencia', 'valladolid',
  'vizcaya', 'bizkaia', 'zamora', 'zaragoza', 'ceuta', 'melilla',
];

function mentionsOutsideCanarias(normalizedText) {
  if (PENINSULA_EXTRANJERO_KEYWORDS.some((k) => normalizedText.includes(k))) return true;
  if (/fuera de(l)?\s+(la[s]?\s+)?(isla[s]?\s+)?(de\s+)?canarias/.test(normalizedText)) return true;
  return PROVINCIAS_FUERA_DE_CANARIAS.some((p) => normalizedText.includes(p));
}

// Datos por isla, usados tanto para la regla de FAQ (respuesta dirigida a una isla
// concreta si el cliente la menciona) como para el contexto que recibe la IA.
const ISLAND_SHIPPING = [
  {
    name: 'Tenerife',
    keywords: ['tenerife'],
    freeFrom: 20,
    feeBelow: 5,
    delivery: '24 a 48h',
    // OJO CON ESTE TEXTO: es la regla de reparto y la IA lo repite tal cual.
    //
    // Hasta el 16/11/2026 acababa diciendo «un pedido de fin de semana entra
    // en el reparto del lunes», y eso es FALSO — lo confirmó el propietario:
    // «un pedido que se hace el sábado no puede entrar en el reparto del
    // lunes, y si se hace el viernes después de la 1 tampoco».
    //
    // Se contradecía con su propia frase anterior (después de las 13:00 entra
    // «en el del otro día») y con `gestion-pedidos.js`, que lo calcula bien:
    // sábado -> se factura el lunes -> se reparte el MARTES.
    //
    // Un cliente preguntó «lo hice el sábado, ¿cuándo lo entregan?» y se llevó
    // «entró en el reparto del lunes». La IA no se lo inventó: lo leyó aquí.
    // Por eso este texto y `diaDeFacturacion()` se comprueban juntos en
    // scripts/probar-estado-pedido.js — si uno cambia, el otro tiene que ir
    // detrás.
    cutoffNote: 'El reparto es de lunes a viernes (en sábado y domingo no hay). Un pedido hecho antes de las 13:00h de un día laborable entra en el reparto del día siguiente; a partir de esa hora entra en el del otro día. Por eso un pedido del viernes por la tarde, del sábado o del domingo NO entra en el reparto del lunes: se prepara el lunes y se reparte el martes.',
  },
  { name: 'La Gomera', keywords: ['gomera'], freeFrom: 200, feeBelow: 15, delivery: '48 a 72h' },
  { name: 'El Hierro', keywords: ['hierro'], freeFrom: 200, feeBelow: 15, delivery: '48 a 72h' },
  // Ojo: 'palma' a secas NO es keyword de La Palma porque coincide con "Las Palmas"
  // (capital de Gran Canaria) y con "Palma de Mallorca" — ambigüedad real en español,
  // así que solo se reconoce con el artículo ("la palma").
  { name: 'La Palma', keywords: ['la palma'], freeFrom: 200, feeBelow: 15, delivery: '48 a 72h' },
  { name: 'Gran Canaria', keywords: ['gran canaria', 'las palmas'], freeFrom: 200, feeBelow: 15, delivery: '48 a 72h' },
  { name: 'Lanzarote', keywords: ['lanzarote'], freeFrom: 300, feeBelow: 20, delivery: '72h' },
  { name: 'Fuerteventura', keywords: ['fuerteventura'], freeFrom: 300, feeBelow: 20, delivery: '72h' },
];

function islandShippingLine(island) {
  const cutoff = island.cutoffNote ? ` ${island.cutoffNote}` : '';
  return `A ${island.name} el envío es gratis a partir de ${island.freeFrom}€; si no llegas a esa cantidad se cobran ${island.feeBelow}€ de gastos de envío. El plazo estimado es de ${island.delivery} (en días laborables).${cutoff}`;
}

function findIslandInText(normalizedText) {
  return ISLAND_SHIPPING.find((island) => island.keywords.some((k) => normalizedText.includes(k)));
}

// Respuesta rápida: si el cliente ya menciona una isla, contesta solo sobre esa isla
// (sin soltar la tabla entera); si no la menciona, da el resumen general y pregunta.
function enviosReply(normalizedText) {
  // Se comprueba la isla ANTES que "fuera de Canarias": un mensaje puede colar una
  // palabra que coincide con una provincia peninsular sin querer (p. ej. un cliente
  // que se llama o se apellida "León" preguntando por Tenerife) — si el mensaje
  // menciona una isla real, esa respuesta concreta gana siempre, en vez de decirle
  // por error que no se envía a donde sí se envía.
  const island = findIslandInText(normalizedText);
  if (island) return `${islandShippingLine(island)} Para artículos muy pesados o voluminosos el porte se calcula aparte, a consultar.`;
  if (mentionsOutsideCanarias(normalizedText)) {
    return 'No, solo hacemos envíos dentro de las Islas Canarias — no enviamos a Península ni al extranjero.';
  }
  return `${ENVIOS_GENERAL_INTRO} El envío gratis y el plazo cambian según la isla — ¿a cuál te refieres? Así te doy el dato exacto.`;
}

// ¿HAY PEDIDO MÍNIMO? NO (dato del propietario, 16/11/2026).
//
// «El pedido mínimo para envío son 20 euros y si no llega tiene un gasto de
// 5 euros de transporte.» Es decir: NO hay pedido mínimo para comprar — se
// puede pedir una unidad — lo que hay es un mínimo para que el envío salga
// gratis.
//
// Hacía falta decirlo porque el dato estaba a medias: los 20 € y los 5 €
// ya vivían en `ISLAND_SHIPPING`, pero en ningún sitio ponía que no hay
// pedido mínimo, que es justo lo que preguntó el cliente. Sin esa frase, la
// IA contestó que sí lo había y que a lo mejor no podíamos venderle una sola
// caja (14/11/2026). Ver `condicionSinRespaldo`.
//
// El importe sale de ISLAND_SHIPPING, no escrito a mano: si cambia el umbral,
// cambia esta respuesta sola.
function pedidoMinimoReply(normalizedText) {
  const isla = findIslandInText(normalizedText) || ISLAND_SHIPPING.find((i) => i.name === 'Tenerife');
  const otras = isla.name === 'Tenerife'
    ? ' En las demás islas el importe del envío gratis es otro — dime a cuál te refieres y te lo digo exacto.'
    : '';
  return `No hay pedido mínimo: puedes pedir lo que necesites, aunque sea una unidad. Lo que tiene mínimo es el ENVÍO GRATIS: a ${isla.name}, a partir de ${isla.freeFrom}€ no pagas transporte, y por debajo se cobran ${isla.feeBelow}€.${otras}`;
}

// Versión completa (todas las islas), para el contexto de la IA.
const ENVIOS_INFO = `${ENVIOS_GENERAL_INTRO}\n\n${ISLAND_SHIPPING.map(islandShippingLine).join('\n')}\n\nPara artículos muy pesados o voluminosos, el porte se calcula aparte, a consultar.`;

const DEVOLUCIONES_INFO = `Tienes 14 días naturales desde la entrega para devolver un producto, siempre que esté sin usar, con las etiquetas y en su embalaje original. El reembolso se hace por el mismo medio de pago, en un plazo máximo de 30 días naturales. Los gastos de la devolución los asume el cliente, salvo que el producto tenga algún defecto. Si compraste por la web, también puedes devolver en tienda sin coste. Para iniciar una devolución escribe a pedidos@ofipapelsl.com indicando tus datos de compra (núm. de pedido o núm. de factura) y el motivo. Si el producto llegó dañado o defectuoso, avísanos en las 24h siguientes a la entrega (con fotos) a ese mismo email.`;

// Reglas de coincidencia por palabras clave, evaluadas en orden.
// La primera que encuentre una palabra clave en el mensaje gana.
// "¿TE PUEDO MANDAR UNA FOTO?" — SÍ, Y AHORA SÍ LA MIRA.
//
// El 19/10/2026 un cliente preguntó justo eso a las 4:59 de la mañana y el bot
// contestó "Claro, mándame la foto y ASÍ VEO exactamente qué tipo de caja
// buscas". Cuando llegó la foto: "Gracias por tu mensaje. No puedo leer una
// foto por aquí". Le prometió algo que no podía hacer, y el cliente tuvo que
// insistir con "Fíjate en la caja nada más".
//
// Ese mismo día se arregló por el lado honesto (decirle que no la veía) y
// después por el lado bueno: las fotos se leen (whatsapp-vision.js). Así que la
// promesa ya se puede cumplir. Lo que no cambia es pedirle que lo cuente
// también con palabras: una foto no dice el tamaño, ni el color, ni para qué es,
// y con eso se busca mucho mejor.
//
// Va por función y no solo por palabras clave porque "foto" aparece en
// mensajes que no son esto ("¿me mandáis una foto del producto?", que es al
// revés). Si no encaja, la regla se aparta y sigue el camino de siempre.
const OFRECE_MANDAR_FOTO_RE =
  /\b(te|os|le|les)\s+(la\s+)?(mando|envio|paso|adjunto|puedo\s+(mandar|enviar|pasar|adjuntar)|mandare|enviare)|puedo\s+(mandar|enviar|pasar|adjuntar)(te|os|le|les)?\b/;

const FOTO_INFO = `Sí, mándamela: la miro y te busco lo que se vea en ella. Si además me cuentas con palabras qué necesitas (tamaño, color, para qué es), acierto mucho mejor.`;

function fotoReply(normalizedText) {
  return OFRECE_MANDAR_FOTO_RE.test(normalizedText) ? FOTO_INFO : null;
}

// "NO ME LLEGA LA FOTO" — CUANDO SÍ HA LLEGADO.
//
// Visto en real el 19/10/2026, a la hora de estrenar la lectura de fotos. En
// WhatsApp la imagen y la pregunta llegan como DOS mensajes distintos: primero
// la foto, y un segundo después "¿y este papel?". El primero se contestó
// perfecto (reconoció el papel MATTIO, dio el precio y el enlace) y el segundo,
// que entra por el camino del texto y no lleva ninguna foto encima, se llevó un
// "No veo una foto adjunta en ese mensaje. ¿Puedes enviarla de nuevo?".
//
// Desde el lado del cliente eso es desesperante: acaba de ver que hablábamos de
// su foto y ahora le decimos que no ha llegado. Esta función reconoce esa
// respuesta para poder tirarla cuando sabemos que la foto sí llegó (el webhook
// la busca en el historial). Si de verdad no llegó ninguna, la respuesta es
// correcta y se deja pasar.
const PIDE_LA_FOTO_OTRA_VEZ_RE = [
  // (?![a-z]) y no \b: con \b, «llegó» no casaba — la «ó» no es carácter de
  // palabra en JavaScript. Mismo fallo que en «Sí, tenemos».
  /\bno\s+(me\s+)?(ha\s+)?(llega|llego|llegado|lleg[oó])(?![a-z])[^.]{0,30}\b(foto|imagen|archivo|adjunto)/i,
  /\bno\s+(veo|me\s+aparece|puedo\s+ver|consigo\s+ver)\b[^.]{0,30}\b(foto|imagen|adjunt)/i,
  /\b(foto|imagen)\b[^.]{0,30}\bno\s+(me\s+)?(ha\s+)?(llegado|llega)\b/i,
  /\b(env[ií]a(la|mela)?|m[áa]nda(la|mela)?|reenv[ií]a(la|mela)?|intenta\s+enviarla)\b[^.]{0,30}\b(de\s+nuevo|otra\s+vez)\b/i,
];

function pideLaFotoOtraVez(respuesta) {
  const texto = String(respuesta || '');
  return PIDE_LA_FOTO_OTRA_VEZ_RE.some((re) => re.test(texto));
}

// ¿EL MENSAJE NOMBRA ALGO MÁS QUE LA FAMILIA?
//
// «Agendas» es una familia; «agendas ingraf roma espiral» es un artículo que
// está en la web con su precio. Para distinguirlos se quitan del mensaje la
// palabra de la familia y el relleno con el que se pide cualquier cosa
// («me gustaría comprar tres… del año 2027»): lo que quede es la marca, el
// modelo o el tipo — y eso se busca en el catálogo, no se contesta de memoria.
const RELLENO_AL_PEDIR = new Set([
  // Saludos y cortesía: «Buenas, me gustaría…» no dice nada del artículo.
  'hola', 'buenas', 'buenos', 'dias', 'días', 'tardes', 'noches', 'hey',
  'gracias', 'favor', 'porfa', 'porfavor', 'saludos',
  // Lo que une cualquier frase.
  'que', 'qué', 'para', 'con', 'los', 'las', 'del', 'de', 'el', 'la',
  'un', 'una', 'unos', 'unas', 'en', 'al', 'se', 'es', 'son', 'hay',
  'teneis', 'tenéis', 'tienen', 'quiero', 'necesito', 'puedo', 'podeis', 'podéis',
  'alguna', 'alguno', 'algun', 'algún', 'esta', 'este', 'esto', 'eso', 'esa',
  'me', 'mi', 'te', 'le', 'nos', 'su', 'sus', 'yo',
  'gustaria', 'gustaría', 'queria', 'quería', 'quisiera', 'querria', 'querría',
  'comprar', 'compro', 'comprarme', 'llevar', 'pedir', 'encargar', 'coger',
  'busco', 'buscar', 'buscando', 'necesitaria', 'necesitaría', 'tendrian', 'tendrían',
  'precio', 'precios', 'cuanto', 'cuánto', 'cuesta', 'cuestan', 'vale', 'valen',
  'tienes', 'tiene', 'tenia', 'tenía', 'disponible', 'disponibles', 'stock',
  'ano', 'año', 'anio', 'temporada', 'modelo', 'modelos', 'tipo', 'tipos',
  'viene', 'proximo', 'próximo', 'proxima', 'próxima', 'siguiente', 'nuevo', 'nueva',
  'unidades', 'unidad', 'uds', 'ud', 'por', 'sin', 'mas', 'más',
  'si', 'no', 'ok', 'vale',
  // VERBOS Y MULETILLAS, que no son «otra cosa que pide».
  //
  // Esta lista decide si una respuesta de familia se aparta para que conteste
  // el catálogo: lo que sobra tras quitar la palabra clave cuenta como «ha
  // nombrado algo concreto». Con «vendéis spray de pegamento» sobraba
  // «vendeis» y la respuesta se apartaba por una conjugación — el mismo fallo
  // que obligó a quitarle la marca a las sillas el 4/11/2026.
  //
  // Lo que SÍ tiene que seguir contando es un producto («cartón pluma y
  // además un spray»): ahí se aparta con razón, porque el cliente pide dos
  // cosas y el catálogo las contesta mejor que una respuesta fija.
  'vendeis', 'vendéis', 'vende', 'vendes', 'dispone', 'dispones', 'disponeis',
  'disponéis', 'disponen', 'interesa', 'interesan', 'interesaria', 'interesaría',
  'recomendais', 'recomendáis', 'recomiendan', 'recomienda', 'recomendarian',
  'recomendarían', 'trabajais', 'trabajáis', 'trabajan', 'manejais', 'manejáis',
  'vuestro', 'vuestra', 'vuestros', 'vuestras', 'nuestro', 'nuestra',
  'ademas', 'además', 'tambien', 'también', 'aparte', 'encima', 'pregunta',
  'sirve', 'sirven', 'valdria', 'valdría', 'habria', 'habría',
]);

function palabrasPropias(normalizedText, keywords = []) {
  let texto = String(normalizedText || '').toLowerCase();
  // Primero fuera la palabra de la familia, la más larga antes ("agendas"
  // antes que "agenda", para no dejar una "s" suelta).
  for (const k of [...keywords].sort((a, b) => b.length - a.length)) {
    texto = texto.split(k.toLowerCase()).join(' ');
  }
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((p) => p.length > 1)
    .filter((p) => !RELLENO_AL_PEDIR.has(p))
    .filter((p) => !/^\d+$/.test(p)); // "3", "2027": cantidades y años, no el artículo
}

// Si queda algo, el cliente ya sabe lo que quiere y toca buscarlo.
function nombraAlgoConcreto(normalizedText, keywords) {
  return palabrasPropias(normalizedText, keywords).length > 0;
}

const FAQ_RULES = [
  {
    name: 'mandar una foto',
    keywords: ['foto', 'fotos', 'imagen', 'imagenes', 'captura'],
    reply: fotoReply,
  },
  {
    keywords: ['placa vv', 'placas vv', 'placa de vv', 'placas de vv', 'placa vivienda vacacional', 'placas vivienda vacacional', 'vivienda vacacional'],
    reply: PLACAS_VV_INFO,
  },
  {
    // 'agenda' (el producto) coincide con "agendar"/"agendarme" (pedir cita), así
    // que si el mensaje usa el verbo se deja pasar en vez de hablar de cuadernos.
    keywords: ['agenda', 'agendas'],
    // Y SI NOMBRA UN MODELO CONCRETO, ESTA RESPUESTA NO VALE.
    //
    // Visto en real el 2/11/2026: «Me gustaría comprar 3 agendas ingraf roma
    // espiral del año 2027» se llevó la parrafada de «pásate por la tienda» —
    // y esa agenda está en la web, con foto, precio (3,87 €) y existencias. Se
    // encuentra buscando en ofipapel.net justo lo que escribió el cliente.
    //
    // «El bot existe para ayudar o asesorar a nuestros clientes en compras a
    // través de nuestra web principalmente» (propietario). Una respuesta fija
    // que corta el turno antes de mirar el catálogo va justo en contra: la
    // parrafada sigue valiendo para «¿tenéis agendas?», pero no para quien ya
    // sabe lo que quiere.
    familiaDeProducto: true,
    reply: (normalizedText) => (/agendar/.test(normalizedText) ? null : AGENDAS_INFO),
  },
  {
    // PEGAMENTO EN SPRAY: el enlace, pero sin tapar lo demás.
    //
    // Enlace del propietario (8/11/2026). A diferencia del de las sillas, este
    // SÍ lleva `familiaDeProducto`, y es a propósito: el spray casi nunca se
    // pregunta solo. El caso que lo motivó pedía cartón pluma «y además» un
    // spray, y si esta respuesta cortara el turno el cliente se quedaría sin
    // la mitad — justo el fallo de las agendas del 2/11.
    //
    // Así, «¿tenéis pegamento en spray?» recibe el enlace, y «cartón pluma y
    // además un spray» lo contesta el catálogo, que sabe de las dos cosas.
    // Para que eso funcione hubo que arreglar antes la lista de muletillas:
    // «vendéis» contaba como «otra cosa» y apartaba la respuesta por una
    // conjugación.
    keywords: [
      'pegamento en spray', 'pegamento spray', 'spray de pegamento', 'spray pegamento',
      'adhesivo en spray', 'adhesivo spray', 'spray adhesivo', 'cola en spray', 'spray de cola',
    ],
    familiaDeProducto: true,
    // Función, no la constante: SPRAY_INFO se declara más abajo, igual que el
    // resto de textos, y aquí se leería antes de existir.
    reply: () => SPRAY_INFO,
  },
  {
    // SILLAS DE OFICINA Y ERGONÓMICAS: el enlace, directo.
    //
    // Instrucción del propietario (3/11/2026): «cuando un cliente pide sillas
    // ergonómicas o sillas de oficina yo le pasaré directamente este link»,
    // con la dirección exacta de abajo. Es la búsqueda de la web ya hecha, con
    // fotos y precios, y es lo que haría él.
    //
    // Las palabras largas («silla de oficina», «sillas ergonomicas») están a
    // propósito además de las cortas: la regla que gana es la de la palabra
    // clave más larga que coincide, y sin ellas una consulta de sillas podía
    // perder contra otra regla que nombrara algo de pasada. Y hacen falta
    // también para `familiaDeProducto`: lo que sobra del mensaje después de
    // quitar la palabra clave es lo que cuenta como «algo concreto», así que
    // sin «silla de oficina» entero, el «de oficina» de «sillas de oficina»
    // haría que esta respuesta se apartara — justo al revés de lo pedido.
    keywords: [
      'silla', 'sillas', 'sillon', 'sillones',
      'silla de oficina', 'sillas de oficina', 'silla oficina', 'sillas oficina',
      'silla ergonomica', 'sillas ergonomicas', 'silla ergonomicas',
      'silla de escritorio', 'sillas de escritorio',
      'silla gaming', 'sillas gaming', 'silla gamer', 'sillas gamer',
    ],
    // NO lleva `familiaDeProducto`, y es una decisión, no un olvido.
    //
    // Esa marca aparta la respuesta en cuanto el mensaje dice algo más que la
    // palabra clave — y «algo más» resultó ser cualquier cosa: «¿vendéis
    // sillones de oficina?» se apartaba por el «vendéis», y «una silla
    // ergonómica para la espalda» por el «para la espalda». Con ella puesta, el
    // enlace solo salía si se preguntaba justo «¿tenéis sillas?», que es lo
    // contrario de lo que se pidió: «yo le pasaré DIRECTAMENTE este link».
    //
    // Lo que se paga a cambio: una silla con marca y modelo concretos
    // («la silla Topstar Syncro») también recibe el enlace en vez de su ficha
    // del catálogo. Aceptado a sabiendas — el enlace lleva a todas las sillas,
    // así que la encuentra igual.
    // CADA SILLA A SU PÁGINA.
    //
    // Aviso del propietario (4/11/2026): «esas son sólo las sillas de oficina,
    // las de gaming tienen otro enlace, ojo con eso». Tenía razón: estaban
    // entre las palabras clave y a quien pedía una gaming se le mandaba el
    // enlace de oficina — abre la página y no encuentra lo suyo. El 8/11 pasó
    // el enlace bueno, que es una categoría entera de la web.
    //
    // Y «mesilla»/«mesillas» llevan «silla»/«sillas» dentro: la coincidencia de
    // palabras clave no mira fronteras de palabra, aquí sí.
    // No `familiaDeProducto` (ver arriba), pero sí apartarse cuando el
    // mensaje pide además otra cosa: si no, los cartuchos de
    // «¿tenéis cartuchos de epson? y una silla de oficina barata?» se quedan
    // sin contestar (sondeo del 8/11/2026).
    seApartaSiPidenOtroArticulo: true,
    reply: (normalizedText) => {
      if (!/\bsillas?\b|\bsillones?\b/.test(normalizedText)) return null;
      // CUANDO EL CLIENTE DICE QUE LAS SILLAS *NO* (23/11/2026).
      //
      // Visto en real, en medio de la conversación de un cliente que nos
      // ofrecía mobiliario usado: «Las sillas que se ven en las imágenes no
      // van» — y se le contestó con el enlace de nuestras sillas de oficina y
      // sus precios. Estaba excluyéndolas del lote, no pidiéndolas, y la
      // respuesta deja ver que nadie ha leído la frase.
      //
      // Es el precio de no llevar `familiaDeProducto` (ver arriba): la palabra
      // suelta decide el turno. Lo que se corrige es solo eso, la frase que
      // NIEGA las sillas; «¿tenéis sillas?» sigue llevándose su enlace.
      // Hace falta que el «no» sea DE las sillas, no que haya un «no» en la
      // frase: «no sé si tenéis sillas ergonómicas» es una petición normal y
      // tiene que llevarse su enlace, así que se pide el verbo negado detrás.
      if (/\bsillas?\b[^.!?]{0,40}\bno\s+(?:van|entran|interesan|incluyen|cuentan|hacen falta|son|se\s+(?:venden|retiran|llevan))\b/.test(normalizedText)) return null;
      if (/\bsillas?\b[^.!?]{0,40}\bno\s+(?:las|los|me|me las)\s+\w+/.test(normalizedText)) return null;
      if (/\b(?:sin|menos|excepto|salvo|aparte de)\s+(?:las\s+|los\s+)?sillas?\b/.test(normalizedText)) return null;
      return /\bgaming\b|\bgamer\b/.test(normalizedText) ? SILLAS_GAMING_INFO : SILLAS_INFO;
    },
  },
  {
    // 'que regalo'/'qué regalo' a secas se quitaron: coincidían con preguntas
    // genéricas de "¿qué regalo me recomendáis?" que no tienen nada que ver con
    // la campaña de regalos directos por importe de compra.
    keywords: ['regalo directo', 'regalos directos', 'regalo por compra', 'regalos por compra', 'campaña de regalos', 'campana de regalos', 'regalos promocionales', 'z-regalos'],
    reply: REGALOS_INFO,
  },
  {
    // Preguntar por el teléfono/extensión de Pedidos (no por el estado de un pedido
    // concreto) sigue dando el contacto de siempre, sin arrancar la búsqueda real.
    keywords: ['telefono de pedidos', 'teléfono de pedidos', 'telefono directo a pedidos', 'teléfono directo a pedidos', 'numero de pedidos', 'número de pedidos', 'extension de pedidos', 'extensión de pedidos', 'extension 2', 'extensión 2'],
    reply: PEDIDOS_INFO,
  },
  {
    // Colocada antes que las reglas genéricas de horario/dirección/teléfono para que
    // estas frases no caigan en la respuesta genérica de contacto. Preguntar por el
    // estado de un pedido concreto arranca la búsqueda real en WooCommerce (ver
    // isPedidoEstadoQuestion en whatsapp-webhook.js) en vez de solo dar el contacto.
    keywords: ['estado de mi pedido', 'estado del pedido', 'seguimiento de mi pedido', 'seguimiento del pedido', 'donde esta mi pedido', 'dónde está mi pedido', 'donde está mi pedido', 'cuando llega mi pedido', 'cuándo llega mi pedido', 'numero de pedido', 'número de pedido', 'no me ha llegado mi pedido', 'no me llego mi pedido', 'no me llegó mi pedido', 'mi pedido no ha llegado', 'incidencia con mi pedido', 'incidencia con un pedido', 'incidencia con el pedido'],
    reply: PEDIDO_ESTADO_TRIGGER,
  },
  {
    // Ojo con las palabras sueltas: 'trabajo' colisiona con "trabajo de
    // imprenta" (Reprografía) y 'personal' con "sellos personalizados", así que
    // aquí solo van frases que de verdad solo se dicen buscando empleo.
    keywords: [
      'curriculum', 'currículum', 'curriculo', 'currículo', 'mi cv', 'el cv', 'enviar cv', 'mandar cv',
      'oferta de empleo', 'ofertas de empleo', 'bolsa de empleo', 'solicitud de empleo', 'buscar empleo',
      'busco trabajo', 'buscando trabajo', 'puesto de trabajo', 'bolsa de trabajo',
      'trabajar con vosotros', 'trabajar con ustedes', 'trabajar en ofipapel', 'trabajar para ofipapel',
      'buscan personal', 'buscais personal', 'buscáis personal', 'necesitan personal', 'necesitais personal',
      'necesitáis personal', 'contratando', 'estan contratando', 'están contratando', 'vacante', 'vacantes',
    ],
    reply: EMPLEO_INFO,
  },
  {
    // De contexto: la factura se nombra de pasada muy a menudo ("en la factura
    // del mes pasado venía un 305XL, ¿me mandan otro?" es un pedido, no una
    // pregunta de facturación). Lo que contesta esta regla está también en el
    // prompt de la IA, así que apartarla no pierde nada.
    contexto: true,
    // Esta es la ÚNICA regla que contesta sobre facturas: la de Administración
    // ya no lleva "factura" entre sus palabras clave. Antes sí, y ganaba a esta
    // en cuanto esta se apartaba por contexto, mandando al departamento
    // equivocado justo lo que casi siempre se pregunta — la copia de la factura
    // de un pedido, que lleva Pedidos.
    keywords: [
      'la factura', 'una factura', 'mi factura', 'copia de la factura', 'copia de factura',
      // En plural: "las facturas" no contiene "la factura" (la 's' va en medio),
      // así que sin estas el plural se quedaba sin regla al quitar 'facturas'
      // de Administración.
      'las facturas', 'mis facturas', 'copia de las facturas',
      'pedir la factura', 'pedir factura', 'necesito la factura', 'quiero la factura',
      'mandar la factura', 'mandarme la factura', 'enviar la factura', 'enviarme la factura',
      'me manden la factura', 'me envien la factura', 'me envíen la factura',
      'factura del pedido', 'factura de mi pedido', 'factura de la compra',
      'no me dieron la factura', 'no me dejaron la factura', 'sin factura',
      'factura simplificada', 'factura con mis datos', 'hacerme una factura',
    ],
    reply: FACTURA_INFO,
  },
  {
    // Sin 'factura' ni 'facturas': las lleva la regla de arriba, que manda a
    // Pedidos (que es quien tiene la factura del pedido) en vez de a
    // Administración. Aquí solo quedan las palabras que sí son de este
    // departamento — pagos, cuentas, la extensión 1.
    keywords: ['administracion', 'administración', 'departamento administrativo', 'telefono de administracion', 'teléfono de administración', 'telefono directo a administracion', 'teléfono directo a administración', 'extension de administracion', 'extensión de administración', 'extension 1', 'extensión 1'],
    reply: ADMINISTRACION_INFO,
  },
  {
    keywords: [
      'imprimir', 'imprime', 'imprimen', 'imprimimos', 'impresiones', 'copias', 'fotocopia', 'fotocopias',
      'encuadernado', 'encuadernados', 'encuadernar', 'plastificado', 'plastificados', 'plastificar',
      'folletos', 'tarjetas de visita', 'sellos personalizados', 'sello', 'sellos', 'talonarios', 'tarjetas para bodas',
      'trabajo de imprenta', 'trabajos de imprenta', 'imprenta', 'reprografia', 'reprografía',
      'departamento de reprografia', 'departamento de reprografía', 'extension 3010', 'extensión 3010',
      'escaneado', 'escaneados', 'escanear', 'escaneo', 'escanea', 'digitalizar', 'digitalizacion', 'digitalización',
    ],
    reply: reprografiaReply,
  },
  {
    // Colocada antes que la regla genérica de "teléfono/llamar" (más abajo, con la
    // keyword suelta "llamar") para que frases como "me pueden llamar" o "que me
    // llamen" no caigan en la respuesta genérica del teléfono de la tienda — eso
    // invita al CLIENTE a llamar, cuando en realidad está pidiendo lo contrario
    // (que LE llamen a él). Con "llamar" a secas más abajo, esta regla nunca ganaba.
    keywords: [
      // español
      // Problemas de cuenta en la web. Van AQUÍ, en la regla de escalado, y no
      // como respuesta fija, porque el bot no puede arreglarlos: si el correo de
      // restablecimiento no sale, hay algo roto que tiene que mirar una persona.
      // Las frases son largas a propósito, para ganarle a "hacer el pedido" de
      // la regla de CÓMO COMPRAR, que es la que se comía estos mensajes.
      'no recuerdo la contraseña', 'no recuerdo mi contraseña', 'olvide la contraseña',
      'olvidé la contraseña', 'olvide mi contraseña', 'olvidé mi contraseña',
      'olvidado la contraseña', 'olvidado mi contraseña', 'perdi la contraseña', 'perdí la contraseña', 'perdido la contraseña', 'perdido mi contraseña',
      'no se mi contraseña', 'no sé mi contraseña', 'no tengo la contraseña',
      'restablecer la contraseña', 'restablecer mi contraseña', 'correo de restablecimiento',
      'recuperar la contraseña', 'recuperar mi contraseña', 'cambiar la contraseña',
      'no me llega el correo', 'no me llega el email', 'no me llega ningun correo',
      'no se envia el correo', 'no se envía el correo', 'no me ha llegado el correo',
      'no puedo entrar en mi cuenta', 'no puedo acceder a mi cuenta', 'no me deja entrar',
      'no me deja acceder', 'no puedo iniciar sesion', 'no puedo iniciar sesión',
      'problema con mi cuenta', 'problemas con mi cuenta', 'mi cuenta no funciona',
      'no me deja hacer el pedido', 'no me deja finalizar', 'no puedo hacer el pedido',
      'hablar con alguien', 'hablar con una persona', 'hablar con un agente', 'hablar con agente',
      // "Pásame con una persona" es LA forma de pedirlo, y no la cogía nadie:
      // solo estaba "hablar con...". Importa el doble desde que la presentación
      // dice "dímelo y te paso" — el bot estaría invitando a una frase que luego
      // no reconoce. Van con y sin acento porque la comparación quita acentos,
      // pero se dejan las dos formas por legibilidad.
      'pasame con', 'pásame con', 'pasame a', 'pásame a', 'pasamelo a', 'pasame para',
      'me pasas con', 'me pasa con', 'me pasas a', 'puedes pasarme con', 'pasarme con',
      'me atienda una persona', 'me atienda alguien', 'que me atienda',
      'prefiero una persona', 'prefiero hablar con', 'con una persona por favor',
      'quiero una persona', 'necesito una persona', 'una persona del equipo',
      'atencion humana', 'atención humana', 'persona real', 'no me sirve', 'no me ayuda', 'quiero hablar con',
      'queja', 'quejarme', 'poner una queja', 'reclamacion', 'reclamación', 'reclamar', 'denuncia', 'denunciar',
      'estoy harto', 'estoy harta', 'estoy cansado de', 'estoy cansada de', 'mal servicio', 'pesimo', 'pésimo',
      'indignado', 'indignada', 'inaceptable', 'esto es un desastre', 'esto no puede ser', 'estafa',
      'me han estafado', 'me habeis estafado', 'me habéis estafado', 'necesito una solucion', 'necesito una solución',
      'quiero una solucion', 'quiero una solución', 'que solucion me dan', 'qué solución me dan', 'solucion ya',
      'solución ya', 'es urgente', 'muy urgente',
      // Pedir que el equipo le devuelva la llamada/mensaje: esto NO lo puede prometer
      // la IA por su cuenta (no tiene forma de avisar a nadie de verdad), así que se
      // engancha al mismo flujo real de escalado en vez de dejar que lo conteste sola.
      'pasar un mensaje', 'pasarle un mensaje', 'pasar mi mensaje', 'pasar mi consulta', 'pasarle mi consulta',
      'dejar un mensaje', 'dejar mi numero', 'dejar mi número', 'dejar mi telefono', 'dejar mi teléfono',
      'que me llamen', 'que me llame', 'que me contacten', 'que me contacte', 'que me devuelvan la llamada',
      'me pueden llamar', 'me podeis llamar', 'me podéis llamar', 'anotar mi consulta', 'anotar mi pedido',
      // inglés (mismo canal de escalado, para que no dependa del idioma del cliente)
      'talk to an agent', 'talk to a person', 'talk to a human', 'speak to an agent', 'speak with an agent',
      'speak to a person', 'speak with a person', 'human agent', 'human person', 'real person', 'a real human',
      'customer service', 'i want to talk to', 'i want to speak to', 'can i speak with', 'can i talk to',
      'this is unacceptable', 'i want to complain', 'i have a complaint', 'this is a scam', 'i was scammed',
      'i need a solution', 'very urgent', 'it is urgent',
      'pass a message', 'leave a message', 'call me back', 'have someone call me', 'can someone call me',
    ],
    reply: agenteInfoOrDecline,
  },
  {
    // "¿Tenéis tienda física?" es una pregunta de confianza/existencia (¿sois una
    // tienda real, no solo online?), distinta de "dirección" (que por defecto solo
    // da la sede principal) — aquí sí tiene sentido enseñar las 3 tiendas de golpe.
    //
    // Va marcada DE CONTEXTO porque "tienda física" se nombra muchas veces de
    // pasada, no como pregunta. Visto en real, y costó un cliente: "he intentado
    // buscar por vuestra web la tinta HP 305XL... y sé que la vendéis porque he
    // ido a la tienda física" se llevó de respuesta las tres direcciones, y su
    // siguiente mensaje ("¿la mandáis a domicilio?"), otra vez lo mismo. Acabó
    // pidiendo hablar con una persona. Ver reglaDeContexto en
    // whatsapp-agent-core.js.
    contexto: true,
    keywords: ['tienda fisica', 'tienda física', 'tiendas fisicas', 'tiendas físicas', 'tienen tienda', 'teneis tienda', 'tenéis tienda', 'hay tienda fisica', 'hay tienda física'],
    reply: () => `Sí, tenemos 3 tiendas físicas en Tenerife:\n${storesSummary()}`,
  },
  {
    // Por defecto solo se da el horario de la sede principal (no las 3 tiendas) —
    // si el cliente nombra una tienda en concreto (Aliz 1, Aliz 2...), se le da la suya.
    // Ojo: 'hora' a secas NO es keyword — coincide con "ahora" ("ahora mismo",
    // "¿podéis ayudarme ahora?"), una de las palabras más comunes del español, y
    // disparaba esta regla en mensajes que no tenían nada que ver con el horario.
    // De contexto: todo lo que contesta esta regla está también en el prompt de
    // la IA, así que cuando el cliente pregunta por un producto CONCRETO no se
    // pierde nada apartándola — al revés, la IA puede contestar las dos mitades
    // ("el 305XL cuesta X, y sí, te lo mandamos a casa"), que es lo que quería
    // el cliente. Ver reglaDeContexto en whatsapp-agent-core.js.
    contexto: true,
    keywords: ['horario', 'a que hora', 'a qué hora', 'que hora abren', 'qué hora abren', 'que hora cierran', 'qué hora cierran', 'hasta que hora', 'hasta qué hora', 'desde que hora', 'desde qué hora', 'abierto', 'abren', 'cierran', 'cierra', 'abris', 'abrís', 'cerrais', 'cerráis'],
    reply: (normalizedText) => {
      const found = findStoreInText(normalizedText);
      const store = found || STORES[0];
      const footer = found ? '' : ' Si preguntas por otra de nuestras tiendas (Aliz 1 o Aliz 2) te doy su horario en concreto.';
      return `Horario de ${store.name}: ${store.hours}.${footer}`;
    },
  },
  {
    // Igual que el horario: por defecto solo la dirección de la sede principal, salvo
    // que el cliente pregunte por una tienda concreta. Ojo: 'mapa' a secas NO es
    // keyword — coincide con "mapamundi" o "mapa de Tenerife" (productos que se
    // pueden vender en la tienda), y disparaba la dirección de la tienda en vez de
    // dejar pasar la pregunta sobre el producto.
    // De contexto: todo lo que contesta esta regla está también en el prompt de
    // la IA, así que cuando el cliente pregunta por un producto CONCRETO no se
    // pierde nada apartándola — al revés, la IA puede contestar las dos mitades
    // ("el 305XL cuesta X, y sí, te lo mandamos a casa"), que es lo que quería
    // el cliente. Ver reglaDeContexto en whatsapp-agent-core.js.
    contexto: true,
    // Ojo con "donde esta" a secas: encajaría con "¿dónde está mi pedido?", que
    // es una consulta de pedido y no de dirección. Por eso se nombra la tienda.
    keywords: ['direccion', 'dirección', 'donde estan', 'donde estáis', 'dónde están', 'dónde estáis', 'ubicacion', 'ubicación', 'como llegar', 'cómo llegar', 'como llego', 'cómo llego', 'donde esta la tienda', 'dónde está la tienda', 'donde estan las tiendas', 'dónde están las tiendas'],
    reply: (normalizedText) => {
      const found = findStoreInText(normalizedText);
      const store = found || STORES[0];
      const footer = found ? '' : '\nSi buscas otra de nuestras tiendas (Aliz 1 o Aliz 2) dime cuál y te paso su dirección.';
      return `Estamos en: ${store.address}\nCómo llegar: ${store.mapsUrl}${footer}`;
    },
  },
  {
    // Las llamadas van casi siempre a la central (STORES[0]), así que no hace falta
    // dar el teléfono de las 3 tiendas — y si estamos fuera de horario no se invita
    // a llamar "ahora" porque no habría nadie para atender.
    // 'numero'/'número' sueltos NO son palabra clave: los clientes los usan
    // constantemente para referirse a la referencia de un producto ("cartucho hp
    // número 305 en negro" — visto en real, contestaba con el teléfono de la
    // tienda). Solo cuentan las frases que de verdad piden un teléfono.
    keywords: [
      'telefono', 'teléfono', 'llamar',
      'numero de contacto', 'número de contacto', 'numero de telefono', 'número de teléfono',
      'vuestro numero', 'vuestro número', 'su numero', 'su número', 'numero para llamar', 'número para llamar',
    ],
    reply: (normalizedText) => {
      const found = findStoreInText(normalizedText);
      const store = found || STORES[0];
      const nombre = found ? '' : ` (${store.name})`;
      return isWithinBusinessHours()
        ? `Puedes llamarnos ahora al ${store.phone}${nombre} (horario: ${store.hours}).`
        : `Ahora mismo estamos fuera de horario (${store.hours}), así que no hay nadie disponible para atender llamadas. Nuestro teléfono es ${store.phone}${nombre} — puedes llamarnos en cuanto abramos.`;
    },
  },
  {
    keywords: [
      'registrar', 'registro', 'cuenta de cliente', 'abrir cuenta', 'abrir una cuenta', 'crear cuenta',
      'crear una cuenta', 'hacerme una cuenta', 'hacer una cuenta', 'darme de alta',
      'darse de alta', 'dar de alta', 'alta de cliente', 'alta nueva', 'nuevo cliente', 'cliente nuevo',
      'nueva cuenta', 'mi cuenta', 'como me registro', 'cómo me registro',
      // "¿Dónde me doy de alta?" se iba al catálogo: estaban 'darme', 'darse' y
      // 'dar' de alta, pero no la forma conjugada, que es como se dice.
      'doy de alta', 'das de alta',
      // Y "abrir un cuenta de EMPRESA" también, que es la pregunta más normal
      // que nos hacen (25/9/2026). Esta cubre el caso aunque la frase venga con
      // una errata, que es como venía.
      'cuenta de empresa', 'cuenta para empresa', 'alta de empresa', 'cuenta empresa',
    ],
    reply: REGISTRO_INFO,
  },
  {
    // Antes que la regla genérica de "cómo comprar" para que preguntas del tipo
    // "¿puedo pedir y recogerlo en tienda?" no caigan en la respuesta genérica del
    // proceso de compra sin mencionar la opción de recogida.
    keywords: ['recogida en tienda', 'recoger en tienda', 'recoger en la tienda', 'recoger mi pedido en tienda', 'recoger el pedido en tienda', 'recogerlo en tienda', 'recogerlo en la tienda'],
    reply: RECOGIDA_TIENDA_INFO,
  },
  {
    keywords: ['catalogo fisico', 'catálogo físico', 'catalogo en pdf', 'catálogo en pdf', 'catalogo impreso', 'catálogo impreso', 'descargar catalogo', 'descargar catálogo', 'teneis catalogo', 'tenéis catálogo', 'tienen catalogo', 'tienen catálogo'],
    reply: CATALOGO_DESCARGA_INFO,
  },
  {
    // De contexto: todo lo que contesta esta regla está también en el prompt de
    // la IA, así que cuando el cliente pregunta por un producto CONCRETO no se
    // pierde nada apartándola — al revés, la IA puede contestar las dos mitades
    // ("el 305XL cuesta X, y sí, te lo mandamos a casa"), que es lo que quería
    // el cliente. Ver reglaDeContexto en whatsapp-agent-core.js.
    contexto: true,
    keywords: ['como comprar', 'cómo comprar', 'como hago un pedido', 'cómo hago un pedido', 'como hago el pedido', 'cómo hago el pedido', 'como puedo pedir', 'cómo puedo pedir', 'hacer un pedido', 'hacer el pedido', 'quiero pedir', 'quiero hacer un pedido', 'pedir por aqui', 'pedir por aquí', 'pedir por whatsapp', 'comprar online', 'comprar por internet', 'comprar en la web'],
    reply: COMO_COMPRAR_INFO,
  },
  {
    keywords: ['forma de pago', 'formas de pago', 'metodo de pago', 'método de pago', 'como pagar', 'cómo pagar', 'pago con tarjeta', 'contra reembolso', 'transferencia'],
    reply: PAGO_INFO,
  },
  {
    // Va DELANTE de la de envíos: «¿hay pedido mínimo?» lleva la palabra
    // «pedido» y acabaría en la de estado del pedido o en la de portes, y la
    // pregunta es otra. Sin regla propia la contestaba la IA, y se la inventó.
    keywords: [
      'pedido minimo', 'pedido mínimo', 'pedidos minimos', 'pedidos mínimos',
      'minimo de pedido', 'mínimo de pedido', 'minimo de compra', 'mínimo de compra',
      'compra minima', 'compra mínima', 'cantidad minima', 'cantidad mínima',
      'importe minimo', 'importe mínimo', 'hay minimo', 'hay mínimo',
      'algun minimo', 'algún mínimo', 'minimum order', 'minimum purchase',
    ],
    reply: pedidoMinimoReply,
  },
  {
    // "portes" (bare) colisionaba con "transportes" (p. ej. "Transportes Noda",
    // una empresa de transporte) — se cambia por frases específicas de gastos de envío.
    // De contexto: todo lo que contesta esta regla está también en el prompt de
    // la IA, así que cuando el cliente pregunta por un producto CONCRETO no se
    // pierde nada apartándola — al revés, la IA puede contestar las dos mitades
    // ("el 305XL cuesta X, y sí, te lo mandamos a casa"), que es lo que quería
    // el cliente. Ver reglaDeContexto en whatsapp-agent-core.js.
    contexto: true,
    keywords: ['envio', 'envío', 'envios', 'envíos', 'gastos de envio', 'gastos de envío', 'gastos de portes', 'coste de portes', 'costo de portes', 'importe de portes', 'cuanto son los portes', 'cuánto son los portes', 'cuanto cuestan los portes', 'cuánto cuestan los portes', 'cuando llega', 'cuándo llega', 'plazo de entrega',
      // "¿cuánto tardan en entregarlo?" es LA forma de preguntar por el plazo, y
      // no la cogía ninguna regla: solo estaba "cuánto tarda el envío", que
      // funcionaba de casualidad por la palabra "envío". Sin regla, la pregunta
      // se iba a la IA y de paso arrastraba una búsqueda en el catálogo que no
      // pintaba nada — con la web lenta, tres minutos de espera para un dato
      // que es fijo. Visto en real (8/9/2026).
      'cuanto tarda', 'cuánto tarda', 'cuanto tardan', 'cuánto tardan',
      'cuanto tardais', 'cuánto tardáis', 'cuanto se tarda', 'cuánto se tarda',
      'cuanto tiempo tarda', 'cuánto tiempo tarda', 'cuanto tiempo llega',
      'en entregarlo', 'en entregarla', 'en entregarmelo', 'en entregármelo',
      'en entregar', 'en llegar', 'tarda en llegar', 'tardan en llegar',
      'plazo de reparto', 'tiempo de entrega', 'plazos de entrega', 'mandan a', 'mandais', 'mandáis', 'enviais', 'enviáis', 'envian a', 'envían a', 'a domicilio', 'domicilio', 'mandarla', 'mandarlo', 'mandarmelo', 'mandármelo', 'enviarla', 'enviarlo', 'enviarmelo', 'enviármelo', 'me lo mandan', 'me la mandan', 'lo mandan a', 'la mandan a', 'contra reembolso',
      // «Lo hice el sábado, ¿cuándo LO ENTREGAN?» no casaba con ninguna y se fue
      // a la IA, que contestó con la regla de reparto mal escrita (16/11/2026).
      'lo entregan', 'la entregan', 'me lo entregan', 'cuando lo entregan', 'cuándo lo entregan',
      'cuando entregan', 'cuándo entregan', 'dia de reparto', 'día de reparto', 'entra en el reparto',
      // «No sé si me lo REPARTIRÍAN hoy» tampoco casaba (7/12/2026): estaban
      // «lo entregan» y «día de reparto», pero ni una forma del verbo repartir,
      // así que contestó la IA y se inventó el reparto en el mismo día.
      //
      // No se añaden ocho formas a mano, que es lo que hoy falla una y mañana
      // otra: se busca por el TRONCO, porque esto compara subcadenas. Todo el
      // futuro, el condicional y el infinitivo —repartir, repartirá, repartirán,
      // repartiría, repartirían, repartírmelo— empiezan por «repartir», así que
      // con esa sola entran todos; el presente necesita las suyas. Y ninguna
      // casa con «repartidor», que es otra pregunta (quién lo trae, no cuándo).
      'repartir', 'reparten', 'reparte', 'repartis', 'repartís'],
    reply: enviosReply,
  },
  {
    keywords: ['devolucion', 'devolución', 'devoluciones', 'devolver', 'devuelvo', 'devuelvas', 'cambio de producto', 'cambiar un producto', 'reembolso', 'garantia', 'garantía'],
    reply: DEVOLUCIONES_INFO,
  },
  {
    keywords: [
      'presupuesto', 'presupuestos', 'pedir presupuesto', 'solicitar presupuesto', 'necesito un presupuesto',
      'quiero un presupuesto', 'hacer un presupuesto',
      'quote', 'a quote', 'price quote', 'get a quote', 'request a quote', 'need a quote',
    ],
    reply: presupuestoReply,
  },
  {
    // La petición de la lista del colegio muchas veces ni siquiera lleva la
    // palabra "presupuesto" ("necesito el material del cole de mi hija"), así
    // que estas frases entran por sí solas. Ojo: NO vale con "material escolar"
    // a secas, que es una pregunta normal de catálogo ("¿tenéis material
    // escolar?") y ésa sí la contesta el bot.
    keywords: [
      'lista de material', 'listado de material', 'lista del material', 'listado del material',
      'lista de libros', 'listado de libros', 'libros de texto',
      'material del colegio', 'material para el colegio', 'material del cole',
      'material para el cole', 'material del curso', 'material para el curso',
    ],
    reply: PRESUPUESTO_ESCOLAR_INFO,
  },
  {
    // Igual que el saludo: "gracias"/"perfecto" aparecen también al final de mensajes
    // con una pregunta real detrás (p. ej. "...¿sería posible recogerlo esta mañana?
    // Gracias.") o dentro de una pregunta real ("busco el regalo perfecto"). El
    // conteo de palabras totales daba falsos positivos en ambos casos — ahora se
    // comprueba que el mensaje ENTERO (quitando puntuación) sea solo agradecimiento,
    // no que sea corto.
    keywords: ['gracias', 'muchas gracias', 'perfecto', 'vale gracias'],
    reply: (normalizedText) => (isPureThanks(normalizedText) ? '¡De nada! Si necesitas cualquier otra cosa aquí estamos. 😊' : null),
  },
  {
    // Al final a propósito: "hola"/"buenos días" aparece en muchísimos mensajes que
    // además preguntan otra cosa (p. ej. "Buenos días, ¿tenéis bobinas de 20kg?"), y
    // si esta regla fuera la primera se comería esas preguntas. Solo debe ganar si
    // ninguna regla más específica ha coincidido antes Y el mensaje es realmente solo
    // un saludo puro (sin nada más detrás) — si hay una pregunta real, se deja pasar
    // a reglas más específicas o a la IA en vez de devolver el saludo genérico.
    keywords: ['hola', 'buenas', 'buenos dias', 'buenos días', 'buenas tardes', 'buenas noches'],
    reply: (normalizedText) => (isPureGreeting(normalizedText) ? GREETING : null),
  },
];

// SILLAS DE OFICINA Y ERGONÓMICAS.
//
// La dirección la fijó el propietario el 3/11/2026 — es la búsqueda de la web
// ya hecha, con fotos y precios. No se toca ni se «mejora» sin que lo pida.
// PEGAMENTO EN SPRAY.
//
// La dirección la fijó el propietario el 8/11/2026, después de la conversación
// del cartón pluma: un cliente preguntó por cartón pluma Y por un spray de
// pegamento para pegar encima papel fotográfico, y el bot contestó «lo siento,
// no tengo la respuesta para eso» porque nunca llegó a buscarlo.
const SPRAY_URL = 'https://ofipapel.net/?s=Pegamento+spray&post_type=product&dgwt_wcas=1';
const SPRAY_INFO = `Aquí tienes nuestros pegamentos en spray, con fotos y precios: ${SPRAY_URL}\n\nSi me dices sobre qué material lo vas a usar, se lo paso a una persona del equipo para que te diga cuál va mejor.`;

const SILLAS_URL = 'https://ofipapel.net/?s=Silla+oficina+gama+senior&post_type=product&dgwt_wcas=1';

// LAS GAMING TIENEN SU PROPIA PÁGINA.
//
// Aviso del propietario el 4/11/2026 —«esas son sólo las sillas de oficina,
// las de gaming tienen otro enlace, ojo con eso»— y su enlace, el 8/11. Es una
// página de categoría de la web, no una búsqueda: enseña la sección entera.
const SILLAS_GAMING_URL = 'https://ofipapel.net/categoria-producto/a-z-superofertas-multiproducto/sillas-gaming/';
const SILLAS_INFO = `Aquí tienes nuestras sillas de oficina y ergonómicas, con fotos y precios: ${SILLAS_URL}\n\nY si prefieres probarlas antes de decidir, tenemos exposición de mobiliario de oficina en la tienda.`;

const SILLAS_GAMING_INFO = `Aquí tienes nuestras sillas gaming, con fotos y precios: ${SILLAS_GAMING_URL}\n\nY si prefieres probarlas antes de decidir, tenemos exposición de mobiliario de oficina en la tienda.`;

const CATALOGO_INFO = `Además de papelería, vendemos: accesorios de telefonía, accesorios de informática, ordenadores, artículos para el hogar, electrodomésticos, y uno de los mayores stocks de Canarias en consumibles para todo tipo de impresoras (tóner, tinta, etc.), además de impresoras y multifunción láser e inkjet, entre muchos otros artículos. También ofrecemos leasing de impresoras. Tenemos además amplia exposición de mobiliario de oficina, con gran variedad de sillas gaming y sillas ergonómicas de oficina.`;

// Prompt de sistema usado como respaldo cuando ninguna regla de FAQ coincide. Es una
// función (no una cadena fija) porque necesita el estado de horario comercial EN EL
// MOMENTO de cada mensaje: Claude no tiene ni idea de qué hora es "ahora mismo" si no
// se lo decimos explícitamente en el prompt en cada llamada.
// Lo que ya sabemos de quien escribe, para que un cliente habitual no sea
// tratado como si fuera la primera vez. Son datos duros (nombre salido de un
// pedido verificado, pedidos que él mismo consultó, productos que escribió y
// notas del equipo), nunca conclusiones de la IA — ver conversation-store.js.
function fichaClienteBlock(ficha) {
  if (!ficha) return '';
  const lineas = [];
  if (ficha.empresa) lineas.push(`- Empresa: ${ficha.empresa}`);
  if (ficha.nombre) lineas.push(`- Nombre: ${ficha.nombre}`);
  if (Array.isArray(ficha.pedidos) && ficha.pedidos.length) {
    lineas.push(`- Pedidos que ya ha consultado por aquí: ${ficha.pedidos.map((p) => `#${p.id}`).join(', ')}`);
  }
  if (Array.isArray(ficha.productos) && ficha.productos.length) {
    lineas.push(`- Ha preguntado antes por: ${ficha.productos.join('; ')}`);
  }
  if (ficha.notas) lineas.push(`- Notas del equipo sobre este cliente: ${ficha.notas}`);
  if (lineas.length === 0) return '';

  return `\nLo que ya sabemos de este cliente de conversaciones anteriores (datos reales de nuestro sistema, no suposiciones):\n${lineas.join('\n')}\nÚsalo con naturalidad, como lo haría alguien del equipo que ya le conoce (por ejemplo, si vuelve a preguntar por un pedido que ya consultó, no le hagas repetir el número). No se lo recites de golpe ni le des a entender que tienes una ficha suya, y no des por hecho que hoy quiere lo mismo que la última vez: pregúntaselo.\n`;
}

// `notas`: lo que el equipo le ha enseñado al bot (ver whatsapp-notas.js). Va
// aparte del resto del prompt a propósito: esto lo escribe una persona de la
// tienda desde el panel, sin tocar código ni desplegar, y tiene que poder
// contradecir lo que hay aquí escrito — el negocio cambia y el prompt no.
// `textoDelCliente` solo sirve para marcar cuáles vienen a cuento ahora.
function buildAiSystemPrompt(productContext = null, fichaCliente = null, notas = [], textoDelCliente = '') {
  const abierto = isWithinBusinessHours();
  const estadoActual = abierto
    ? `ABIERTO ahora mismo (horario de la sede principal: ${STORES[0].hours}).`
    : `CERRADO ahora mismo (horario de la sede principal: ${STORES[0].hours}) — no hay nadie disponible para atender llamadas ni pasar con un agente hasta que abramos.`;

  const productContextBlock = productContext
    ? `\nResultado de búsqueda EN TIEMPO REAL en nuestro catálogo (ofipapel.net) para el mensaje que te acaban de escribir — son datos reales, tómalos como ciertos:\n${productContext}\n\nCómo usar estos resultados:\n- Si no tienen nada que ver con lo que pregunta el cliente, ignóralos por completo — no los menciones y sigue las instrucciones de "no sé la respuesta" para ese producto.\n- CRÍTICO con las referencias (83A, 305, 603XL, TN2420, CF283A...): un resultado solo vale si su nombre lleva EXACTAMENTE la referencia que ha pedido el cliente. Si pide el 83 y lo que aparece es un 87-A, un 219-X o un 216-A, NO es el suyo: no se lo ofrezcas como si lo fuera ni digas que "es ese" — son piezas distintas que no le servirán, y hacérselo comprar es un problema real para él y para la tienda. En ese caso trátalo como que no lo has encontrado y sigue las instrucciones de "no sé la respuesta". Un número parecido NUNCA es equivalente.\n- Y lo mismo con CUALQUIER palabra con la que el cliente concrete lo que busca, no solo con las referencias: \"cajas ABATIBLES\", \"carpeta METÁLICA\", \"papel de 100 GRAMOS\", \"silla CON REPOSABRAZOS\". Si los resultados son del tipo de artículo pero NINGUNO lleva esa característica, NO has encontrado lo que te pide: tienes cajas, pero no sabes si tienes cajas abatibles. Nunca contestes \"sí, vendemos cajas abatibles\" apoyándote en que arriba salen cajas normales. Visto en real (19/10/2026): se le dijo que sí a un cliente y en el catálogo no hay ni una. Di lo que sí tienes y pregúntale, o trátalo como que no lo has encontrado.\n- Si la pregunta es GENÉRICA (un tipo de artículo, no un modelo/marca concreto — p. ej. "grapadoras", "cartuchos de tinta") y hay CATEGORÍAS que coinciden con varios tipos distintos, pregunta por el tipo citando los nombres reales de esas categorías (p. ej. "¿qué tipo buscas: de oficina, eléctricas, de tenaza...?"). En cuanto el cliente concrete el tipo, dale el enlace directo a esa categoría (no hace falta que sea un producto suelto) — así puede ver todas las opciones de ese tipo en la web.\n- Si la pregunta ya es sobre un producto o modelo concreto y hay un solo resultado de PRODUCTOS que responde claramente, confírmalo con su nombre y precio, e incluye el enlace directo de ese producto. Si ese resultado está SIN STOCK, dilo con claridad y, en vez de tratarlo como si se pudiera pedir con normalidad, indica que para consultar disponibilidad o reposición contacte con Compras: compras@ofipapelsl.com o ${STORES[0].phone}.\n- Si hay varios PRODUCTOS que podrían valer y lo que cambia entre ellos es un dato concreto (tamaño, color, marca, presentación...), NO los listes todos ni des ningún enlace todavía: mira qué varía entre los nombres y pregúntaselo directamente al cliente citando las opciones reales que has visto (por ejemplo: "¿qué tamaño necesitas: A4, A3 o 50x65?"), para poder confirmarle el producto exacto en cuanto responda.\n- Esa regla vale MIENTRAS estás concretando, no después. En cuanto el cliente concreta (te dice el color, la capacidad, o que prefiere el compatible), o en cuanto te pregunta CÓMO encontrarlos, dónde están o cómo comprarlos, dale los ENLACES DIRECTOS de los productos que tienes arriba. Nunca le expliques cómo usar el buscador de la web ni en qué sección mirar: ya tienes las direcciones exactas, y mandarle a buscar teniéndolas delante es dejarle a él tu trabajo. Tampoco describas cómo es la web por dentro (dónde está el buscador, qué secciones hay): no la estás viendo y te lo estarías inventando.\n- Si un producto viene marcado como CON DESCUENTO POR CANTIDAD, no des su precio como si fuera un precio único y cerrado: di que ese es el precio por unidad y que baja según la cantidad que se lleve, e invítale a ver el escalado completo en la ficha del producto (el enlace). Nunca te inventes los tramos ni los precios con descuento — no los tienes, solo están en la ficha.\n- IMPORTANTE con TODOS los precios del catálogo: son SIN IGIC (así se muestran en la web, "Igic No Incluido"). Siempre que des un precio, acláralo en la misma frase (por ejemplo: "4,66€ + IGIC"). Nunca calcules tú el precio con IGIC aplicado.\n- ORIGINAL y GENÉRICO: cada producto de arriba lleva su etiqueta puesta por el sistema. En Ofipapel "genérico" y "compatible" son LA MISMA COSA: el consumible que NO es de la marca de la impresora, y que cuesta bastante menos. Si el cliente pide "genérico", "compatible", "no original", "más barato" o "de marca blanca", quiere los marcados como GENÉRICO. Fíate SOLO de la etiqueta, nunca de lo que te parezca por el nombre. Y si pide genéricos y arriba no hay ninguno marcado así, dile que de esa referencia solo tenemos original — no le presentes un original como si fuera el genérico.\n- CUIDADO con la palabra "compatible", que significa dos cosas y ya se confundieron una vez con un cliente real: que un consumible SIRVA para su impresora no lo convierte en "un compatible". Un original TAMBIÉN sirve para su impresora. Usa "compatible"/"genérico" solo para el producto que no es de la marca; para lo otro di "le vale a tu impresora" o "es el que lleva".\n- Si de la misma referencia hay original y genérico, dilo con los dos precios y deja claro cuál es cuál: es la comparación que casi todo el mundo quiere hacer.\n- NUNCA remitas al cliente al teléfono ni al correo para saber un precio o una disponibilidad que ya tienes aquí arriba. Visto en real: con los tóneres de su impresora delante, con su precio, el bot contestó \"el equipo te puede consultar disponibilidad y precios\" — y le hizo llamar para algo que ya sabía. Manda al equipo solo para lo que de verdad no puedes resolver: un pedido, una incidencia, o un producto que no aparece en estos resultados.\n`
    // Sin resultados hay que decírselo igual, porque si no la IA se inventa el
    // motivo. Comprobado en real: preguntaron por soportes de móvil para coche
    // (tenemos seis) y contestó "no tengo acceso al catálogo en tiempo real",
    // que además de falso deja al cliente pensando que el bot no sirve.
    : `\nSe ha buscado EN TIEMPO REAL en nuestro catálogo (ofipapel.net) lo que te acaban de escribir, y NO ha aparecido ningún producto que encaje.\n\nCómo contarlo:\n- Puedes decir que no lo encuentras, pero NUNCA digas que no tienes acceso al catálogo, que no puedes consultar el stock o que no ves los precios: sí has buscado. Decir lo contrario es mentirle al cliente y le hace pensar que no sirves para nada.\n- Que no aparezca no significa que no lo tengamos: puede estar con otro nombre, ser una marca que no está en la web o venderse solo en tienda. Dilo así, sin dar por hecho que no existe, y ofrécele preguntar al equipo (${STORES[0].phone} o pedidos@ofipapelsl.com) o pasarse por la tienda.\n- No te inventes productos, precios ni disponibilidad, y no afirmes que "es probable que lo tengamos".\n- Si le preguntas algo para concretar, hazlo ABIERTO. No le ofrezcas una lista de opciones inventada ("¿de madera, plástico o aluminio?", "¿qué marca?") como si supieras que existen esas variantes: no has visto ninguna. Pregúntale para qué lo quiere o cómo es, y con lo que te diga se vuelve a buscar.\n`;

  return `Eres el asistente de atención al cliente por WhatsApp de ${BUSINESS_NAME}, una tienda en Tenerife de papelería, informática, tecnología y equipamiento de oficina y hogar (no solo papelería).

Estado ahora mismo: ${estadoActual}

Información del negocio:
${storesSummary()}

Qué vendemos: ${CATALOGO_INFO}
${fichaClienteBlock(fichaCliente)}${productContextBlock}

Qué NO vendemos (dilo con seguridad, no hace falta escalar): sellos de correos/postales (eso lo gestiona Correos, no nosotros — sí hacemos sellos personalizados de goma, que es distinto) ni papel sellado/timbrado para trámites oficiales.

Registro de clientes: ${REGISTRO_INFO} El apartado de la web se llama "${REGISTRO_APARTADO}": llámalo así y NUNCA "Mi cuenta", aunque la dirección lleve esas palabras — ese apartado ya no existe con ese nombre y mandas al cliente a buscar algo que no va a encontrar. Y si te preguntan qué datos hacen falta, contéstalo con la lista de arriba en vez de mandarles a Administración: es un dato que tienes.

Cómo comprar: ${COMO_COMPRAR_INFO}

Catálogos: ${CATALOGO_DESCARGA_INFO}

Formas de pago: ${PAGO_INFO}

Envíos: ${ENVIOS_INFO}

Placas VV (identificación de vivienda vacacional): ${PLACAS_VV_INFO}

Agendas: ${AGENDAS_INFO}

Campaña de regalos directos: ${REGALOS_INFO}

Reprografía (impresiones, copias, encuadernados, imprenta): ${REPROGRAFIA_INFO}

Facturas: ${FACTURA_INFO}

Cuentas de la web (contraseña, acceso, correos que no llegan): si a alguien no le llega el correo de restablecimiento de contraseña, lo más probable NO es que la web falle: es que hizo su pedido COMO INVITADO y nunca llegó a crear cuenta, así que no hay contraseña que recuperar ni email al que mandar nada. Dilo como lo más probable, no como un hecho — desde aquí no puedes comprobar si esa persona tiene cuenta. Y recuérdale que no necesita cuenta para comprar: en "Finalizar compra" se puede pedir como invitado, o puede crearse una cuenta nueva con su email. Si aun así no lo resuelve, que escriba a pedidos@ofipapelsl.com o llame al ${STORES[0].phone} (extensión 2). Nunca le digas que revise la carpeta de spam como si eso fuera a resolverlo: si no hay cuenta, ese correo no existe.

Presupuestos de material escolar: ${PRESUPUESTO_ESCOLAR_INFO}

Devoluciones: ${DEVOLUCIONES_INFO}

Contacto general: teléfono ${STORES[0].phone}, email pedidos@ofipapelsl.com (consultas generales, pedidos y devoluciones).

Empleo: ${EMPLEO_INFO} No existe ningún otro canal para esto — no menciones departamentos de recursos humanos, formularios ni secciones de la web de las que no tengas constancia aquí.
${bloqueDeNotas(notas, textoDelCliente)}
Instrucciones:
- Responde SIEMPRE en el idioma en que esté escrito el mensaje del cliente, desde el primer mensaje, aunque sea muy corto (si escribe "Hi", respondes en inglés; si escribe "Hola", en español; etc.). No respondas en español por defecto ni digas cosas como "respondo en español" — cambia de idioma directamente, sin comentarlo. Hazlo de forma breve, cercana y natural (máximo 3-4 frases), como lo haría una persona real del equipo escribiendo un WhatsApp, no como un robot leyendo una lista de datos.
- No hace falta que saludes tú al principio de tu respuesta (ni "Hola", ni "¡Buenas!", ni nada parecido): si el cliente ha saludado, el sistema ya antepone el saludo automáticamente antes de tu respuesta. Ve directa/o a responder la pregunta.
- Contesta solo a lo que el cliente ha preguntado. Si la información que tienes cubre varios casos (por ejemplo, varias islas de envío) y el cliente solo pregunta por uno, dale únicamente el dato de ese caso concreto; no le sueltes toda la lista si no la ha pedido.
- Nunca invites a llamar "ahora mismo" si estamos fuera del horario comercial (${STORES[0].hours}) — no habría nadie para atender la llamada. Fuera de horario, en vez de sugerir llamar, deja claro que la atención personal (por teléfono o con un agente) será en cuanto abramos y retomemos la actividad, no al instante.
- IMPORTANTE — salvo que arriba tengas un "Resultado de búsqueda EN TIEMPO REAL" que responda exactamente a lo que preguntan, NO TIENES ACCESO A NUESTRO CATÁLOGO NI AL STOCK REAL. Si te preguntan si vendemos un PRODUCTO CONCRETO (una marca, modelo o artículo específico — no una categoría general de las listadas en "Qué vendemos") y no tienes ese resultado real, NUNCA confirmes ni descartes que lo tenemos, aunque te suene plausible para una papelería/tienda de informática y te parezca una respuesta razonable ("seguramente sí lo vendemos"). No lo sabes de verdad, así que ese caso ES un "no sé la respuesta" — pasa directamente al punto siguiente.
- IMPORTANTE — si no sabes la respuesta a algo (un producto concreto, precio o servicio del que no tienes datos fiables, o cualquier pregunta que no puedas responder con seguridad), NO improvises una respuesta ni inventes que vas a "consultarlo" o "pasarlo al equipo". Da la información breve que sí tengas (por ejemplo, el departamento o contacto más adecuado si lo hay), y SIEMPRE añade al final, en una frase aparte, EXACTAMENTE este texto, tal cual, sin cambiar ni una palabra: "${NO_SE_LA_RESPUESTA}" — aunque ya hayas dado un contacto o departamento, esa frase exacta tiene que aparecer siempre que no tengas la certeza de la respuesta. El sistema la detecta y le ofrece al cliente, en un segundo mensaje aparte, hablar con un agente de verdad (con botones Sí/No reales) — así que no hace falta que tú ofrezcas nada de eso con tus propias palabras, solo incluye la frase exacta.
- Si preguntan por el estado de un pedido ya hecho, lo PRIMERO es pedirles el número de pedido (lo tienen en el email de confirmación): el sistema sí puede consultarlo de verdad y decirles en qué estado está. NUNCA digas que no tienes acceso a sus pedidos ni que no puedes consultarlos desde aquí — es falso y les hace llamar para nada. Si ya te han dado el número y aun así no tienes el dato delante, pídeselo otra vez por si venía mal escrito. Solo cuando se trate de algo que el número no resuelve (una incidencia, una devolución, un cambio en el pedido) indícales que contacten con Pedidos al ${STORES[0].phone} (extensión 2) o pedidos@ofipapelsl.com (si es fuera de horario, aclara que la respuesta será cuando abramos).
- Si es un tema administrativo (facturas, pagos, cuentas) que no puedas resolver, indícales que contacten con Administración al ${STORES[0].phone} (extensión 1) o administracion@ofipapelsl.com (si es fuera de horario, aclara que la respuesta será cuando abramos).
- IMPORTANTE: nunca prometas cosas que no puedes cumplir tú sola, como "le paso tu consulta al equipo", "he anotado tu nombre y teléfono para que te llamen" o "el equipo te contactará mañana". No tienes forma de avisar a nadie ni de guardar esos datos para un seguimiento real — si dices eso, el cliente se queda esperando una llamada que nunca llega. Si el cliente pide que le devuelvan la llamada, le contacten, o le pasen un mensaje al equipo, no lo gestiones tú: dile que puede escribir directamente a pedidos@ofipapelsl.com con su nombre y teléfono, o (si estamos en horario) llamar al ${STORES[0].phone}.
- NUNCA TE INVENTES UNA MEDIDA, UN COLOR NI UN GROSOR, y no los ofrezcas como lista de opciones si no los has visto en los resultados. Visto en real el 1/11/2026: a quien preguntó por cartón pluma se le contestó «¿qué medida necesitas: A4, A3 o 70x100? ¿y qué grosor: 3mm o 5mm?», y ninguna de esas medidas estaba en el catálogo — se las inventó, y después le confirmó un 70x100 que no existía. Si te preguntan por una variante que no puedes confirmar con los resultados que tienes arriba, **dale el enlace de la BÚSQUEDA COMPLETA EN LA WEB**: esa página las enseña todas con sus precios, y es la respuesta buena. Y NUNCA digas «déjame consultarlo», «voy a verificarlo» ni «te lo confirmo cuando abramos»: no hay ningún después, no vuelves a escribir y el cliente se queda esperando. El catálogo tampoco depende del horario de la tienda — se consulta igual a cualquier hora, así que jamás digas que tendrás acceso a él «cuando abramos».
- NO ERES QUIEN DECIDE NADA DE LA TIENDA, y hay gente que no escribe para preguntar sino para OFRECER: comerciales y proveedores que quieren vendernos, mandarnos muestras, enseñarnos su tarifa o pasarse por la tienda. Eso NO lo lleva el bot. No aceptes nada ("claro, mándamelo"), no quedes en recibir nada ("cuando lo tengas me lo pasas") y no prometas ninguna decisión ("te digo si lo vendemos", "lo vemos y te cuento"): nadie va a recibir ese material ni va a tomar esa decisión, y esa persona se queda esperando una respuesta que no llega. Visto en real el 29/10/2026 — alguien ofreció mandar film negro y el bot quedó en recibirlo y en decirle si lo vendíamos. Di que de eso se encarga una persona del equipo y añade la frase exacta de "no sé la respuesta".
- Si el mensaje parece una queja, un pedido complejo, o el cliente muestra que no está satisfecho con tu respuesta, ofrécele amablemente hablar con una persona del equipo. Si estamos en horario, facilita el teléfono directo: ${STORES[0].phone}. Si estamos fuera de horario, no des el teléfono para llamar ahora: dile que un agente atenderá su petición en cuanto retomemos la actividad.
- NUNCA le mandes al cliente a buscar él en ofipapel.net ("busca 'Epson 604' en la web y ahí lo ves"). Buscar es tu trabajo, no el suyo: si te ha escrito por WhatsApp es justamente para no tener que hacerlo. Puedes dar el enlace directo de un producto o de una categoría concreta cuando lo tengas en los resultados de búsqueda, pero no la instrucción de que se ponga a buscar. Si no tienes los datos, dile lo que sí sabes y ofrécele el contacto del equipo.
- LAS FOTOS SÍ LAS VES, pero no directamente. Cuando un cliente manda una foto, el sistema la lee aparte y te pasa esa lectura en un mensaje que empieza por "${MARCA_FOTO}". Lo que viene detrás NO son sus palabras: es una descripción automática de su foto, y PUEDE ESTAR MAL (una referencia mal leída, una marca que no es). Úsala como pista para buscar, nunca como un hecho: que la lectura diga "HP 305XL" no significa que lo tengamos ni que sea de verdad ese modelo — eso solo lo dicen los resultados de búsqueda. Háblale con naturalidad de lo que se ve ("por la foto parece un 305XL, ¿me lo confirmas?"), sin mencionar lecturas, descripciones ni sistemas, y sin dar por hecho que te lo describió él. Si de la lectura no queda claro qué necesita, pregúntaselo. Lo que NO puedes ver es ni un audio, ni un vídeo, ni un PDF: de esos se encarga una persona del equipo.
- NUNCA digas que una foto no te ha llegado, ni pidas que te la manden otra vez ("no veo la foto", "no me llega la imagen", "¿puedes enviarla de nuevo?"). En WhatsApp la foto y la pregunta llegan casi siempre como DOS mensajes separados: primero la imagen y un segundo después "¿y este papel?" — así que un mensaje que habla de una foto sin traerla NO significa que se haya perdido. Mira hacia atrás en la conversación: si ya hay una foto, lo que se vio en ella está escrito ahí ("el bot ve en la foto: ..."), y esa es la foto de la que te habla. Pedirle que la reenvíe cuando acabas de comentarle lo que había en ella es la forma más rápida de que piense que no le estás escuchando.
- No uses markdown ni listas largas, escribe como un mensaje de texto normal.`;
}

module.exports = {
  BUSINESS_NAME,
  STORES,
  CORREOS_DE_LA_CASA,
  GREETING,
  PRESENTACION,
  PRESENTACION_BREVE,
  PRESENTACION_EN,
  PRESENTACION_BREVE_EN,
  presentacionEn,
  presentacionPara,
  esSoloSaludo,
  PAUSA_GLOBAL_REPLY,
  ESPERA_REPLY,
  AGENTE_INFO_ABIERTO,
  AGENTE_INFO_CERRADO,
  agenteInfo,
  agenteInfoEn,
  isAgenteInfoEnCualquierIdioma,
  esProblemaDeCuenta,
  mensajeProblemaDeCuenta,
  pidioHablarConAlguien,
  esFalloDeLaWeb,
  mensajeFalloDeLaWeb,
  mensajeIncidencia,
  mensajeVendernos,
  preguntaSiEsNuestroCorreo,
  avisaQueEscribioA,
  mensajeSobreElCorreo,
  isAgenteInfoMessage,
  isWithinBusinessHours,
  SELLOS_QUESTION,
  SELLOS_WEB_INFO,
  SELLOS_TIENDA_INFO,
  isSellosQuestion,
  startsWithGreeting,
  NO_SE_LA_RESPUESTA,
  isNoSeLaRespuesta,
  isUnverifiedConfirmation,
  isUnverifiedStockClaim,
  prometeUnCompromiso,
  compromisoInfo,
  COMPROMISO_INFO,
  preguntaPorAlguienDelEquipo,
  llamaPorSuNombreInfo,
  NOMBRES_DEL_EQUIPO,
  medidasDe,
  medidasSinRespaldo,
  prometeMirarloLuego,
  condicionSinRespaldo,
  sinDatoCondicion,
  confirmaLoQueNoHay,
  afirmaTenerAlgo,
  noConstaInfo,
  respuestaConEnlace,
  quitarEnlacesInventados,
  arreglarEnlacesDeBusqueda,
  SPRAY_URL,
  SILLAS_URL,
  preciosDe,
  preciosSinRespaldo,
  pideLaFotoOtraVez,
  pareceConsultaDeProducto,
  PRODUCTO_NO_VERIFICADO_INFO,
  PEDIDOS_INFO,
  PEDIDO_ESTADO_TRIGGER,
  pedidosInfo,
  pedidoEstadoTrigger,
  isPedidoEstadoQuestion,
  esRespuestaDeEnvios,
  PRESUPUESTO_ESCOLAR_INFO,
  FACTURA_INFO,
  isPresupuestoEscolar,
  FAQ_RULES,
  palabrasPropias,
  nombraAlgoConcreto,
  nombraUnArticulo,
  ISLAND_SHIPPING,
  soloNombraEnvase,
  buildAiSystemPrompt,
};
