// Segundo intento de búsqueda en el catálogo, en SEGUNDO PLANO.
//
// El webhook tiene ~10 segundos para contestarle a Meta. Si se pasa, Meta da la
// respuesta por perdida y reenvía el mensaje — y el cliente recibe respuestas
// duplicadas (pasó en real). Por eso ahí no cabe un reintento: una búsqueda
// lenta ya se come 6 segundos.
//
// Cuando la web de Ofipapel no contesta (va lenta, está caída o su protección
// anti-bots nos bloquea), el webhook manda un "dame un segundo" y delega aquí.
// Las funciones con sufijo -background de Netlify no tienen ese límite: pueden
// tardar minutos. Así que aquí se reintenta con calma y se manda la respuesta
// buena cuando la hay.
//
// Nadie de fuera puede invocarla: el webhook la firma (ver firmaDeReintento) y
// aquí se comprueba esa firma. Sin ella cualquiera que supiera la dirección
// podría hacer que el bot escribiera a cualquier número.

// El mensaje del cliente NO se archiva aquí: ya lo archivó el webhook antes de
// delegar, para no perderlo si este reintento no llegara a ejecutarse.
const { askClaude, getHistory } = require('./whatsapp-agent-core');
const {
  isNoSeLaRespuesta,
  NO_SE_LA_RESPUESTA,
  isUnverifiedConfirmation,
  isUnverifiedStockClaim,
  prometeUnCompromiso,
  compromisoInfo,
  PRODUCTO_NO_VERIFICADO_INFO,
} = require('./whatsapp-agent-config');
const { construirContextoCatalogo, unirContexto } = require('./whatsapp-catalogo');
const { respuestaSinCatalogo } = require('./whatsapp-consumibles');
const { todasLasNotas } = require('./whatsapp-notas');
const { sendWhatsappMessage } = require('./whatsapp-send');
const woocommerce = require('./woocommerce-client');
const conversationStore = require('./conversation-store');
const { firmaDeReintento } = require('./whatsapp-firma');

// Cuántas veces se vuelve a intentar y cuánto se espera entre intentos. Los
// cortes de la web suelen durar segundos, no minutos, así que con tres intentos
// espaciados se recupera la inmensa mayoría; y si no, se contesta igual, nunca
// se deja al cliente sin respuesta.
const INTENTOS = 3;
const ESPERA_ENTRE_INTENTOS_MS = 2500;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function buscarConPaciencia({ from, text, history }) {
  woocommerce.usarTiemposLargos();

  // Lo que sabemos de la impresora del cliente no depende de la web, así que se
  // conserva aunque los tres intentos se queden sin catálogo: con eso solo ya se
  // le puede decir qué referencia necesita.
  let consumibles = null;
  let equipos = [];

  for (let intento = 1; intento <= INTENTOS; intento += 1) {
    // `forzar`: aquí no hay que decidir si la pregunta va de un producto. Si el
    // webhook ha delegado en esta función es porque ya quería buscar y la web no
    // contestó; volver a aplicar el filtro de palabras solo puede hacer que esta
    // función no busque NADA y conteste de memoria, que es lo que se vino a
    // evitar.
    const { productContext, contextoConsumibles, impresoras, fallo } =
      await construirContextoCatalogo({ from, text, history, forzar: true });
    consumibles = contextoConsumibles || consumibles;
    equipos = impresoras && impresoras.length > 0 ? impresoras : equipos;

    // Con datos, o con un "no existe" fiable (la web contestó), ya no hay nada
    // que reintentar.
    if (productContext || !fallo) {
      return { productContext, contextoConsumibles: consumibles, impresoras: equipos, fallo };
    }

    console.warn(`whatsapp-reintento: intento ${intento} de ${INTENTOS} sin respuesta de la web`);
    if (intento < INTENTOS) await dormir(ESPERA_ENTRE_INTENTOS_MS);
  }

  return { productContext: null, contextoConsumibles: consumibles, impresoras: equipos, fallo: true };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const { from, text, firma } = payload;
  if (!from || !text) return { statusCode: 400, body: 'Faltan datos' };
  if (firma !== firmaDeReintento(from, text)) {
    console.error('whatsapp-reintento: firma inválida, se ignora la petición.');
    return { statusCode: 401, body: 'Firma inválida' };
  }

  try {
    const [history, fichaCliente, notasDelPanel] = await Promise.all([
      getHistory(from),
      conversationStore.getFichaCliente(from),
      conversationStore.listarNotasNegocio(),
    ]);
    const notas = todasLasNotas(notasDelPanel);

    const { productContext, contextoConsumibles, impresoras, fallo } = await buscarConPaciencia({
      from,
      text,
      history,
    });

    let reply = await askClaude(
      text,
      history,
      unirContexto(contextoConsumibles, productContext),
      fichaCliente,
      notas
    );

    // Mismas redes de seguridad que en el webhook: sin datos reales de catálogo
    // no nos fiamos de una confirmación de la IA, que puede ser invención.
    if (!productContext && (isUnverifiedConfirmation(reply) || isUnverifiedStockClaim(reply))) {
      reply = respuestaSinCatalogo(impresoras, text) || PRODUCTO_NO_VERIFICADO_INFO;
    }
    if (isNoSeLaRespuesta(reply)) reply = NO_SE_LA_RESPUESTA;

    // Y la del 29/10: el bot no queda en recibir mercancía ni promete decidir
    // si la vendemos (ver prometeUnCompromiso). Aquí no hay botones, así que se
    // deja la frase-sentinela, que el panel ya trata como «esto lo ve alguien».
    if (prometeUnCompromiso(reply)) reply = compromisoInfo() + NO_SE_LA_RESPUESTA;

    // MIENTRAS ESTO TARDABA, PUEDE HABER PASADO ALGO (30/12/2026).
    //
    // Conversación real de esa mañana:
    //
    //   8:04:04  bot  → «no te puedo confirmar… ¿quieres que te ponga en
    //                    contacto con una persona?»
    //   8:04:08  cliente → «Asi»            (el bot se calla 24 h y avisa)
    //   8:04:27  bot  → «Perfecto, para etiquetas de lote en bolsas de pan…»
    //
    // Esa última la mandó ESTA función: se había lanzado antes, con la consulta
    // anterior, y 19 segundos después contestó sin enterarse de que entre medias
    // al cliente ya lo había cogido una persona. Aquí no se miraba la pausa en
    // ninguna línea.
    //
    // Y no es un caso raro: cuanto más tarda ofipapel.net (medido el 29/12:
    // entre 8 y 19 segundos, con 6 de margen), más respuestas acaban en este
    // camino, y más veces se pisa a quien ya está atendiendo.
    //
    // La comprobación se hace JUSTO ANTES de mandar, no al empezar: lo que
    // importa es si sigue haciendo falta ahora, no si hacía falta hace medio
    // minuto. Si falla, se manda igual (como el resto del bot: callar a un
    // cliente es peor que contestarle de más) — pero eso se apunta.
    let enPausa = false;
    try {
      enPausa = await conversationStore.isBotPaused(from);
    } catch (err) {
      console.error(`whatsapp-reintento: no se pudo comprobar la pausa (${from}): ${err.message}`);
    }
    if (enPausa) {
      console.error(`whatsapp-reintento: descartada la respuesta tardía, al cliente ya lo lleva una persona (${from}).`);
      return { statusCode: 200, body: 'OK' };
    }

    await sendWhatsappMessage(from, reply);
    await conversationStore.appendBotReply(from, reply);

    if (fallo) {
      console.error(`whatsapp-reintento: la web siguió sin responder tras ${INTENTOS} intentos (${from}).`);
    }
    return { statusCode: 200, body: 'OK' };
  } catch (err) {
    console.error('whatsapp-reintento: error procesando el reintento:', err);
    return { statusCode: 500, body: 'Error' };
  }
};
