// Búsqueda en el catálogo para un mensaje concreto, y el texto que se le pasa a
// la IA con lo encontrado. Vive aparte porque lo usan DOS sitios: el webhook
// (whatsapp-webhook.js) en el momento, y el reintento en segundo plano
// (whatsapp-reintento-background.js) cuando la web no contestó a la primera.
//
// Devuelve además si hubo un FALLO TÉCNICO, que es lo que permite distinguir
// "la web no contestó" de "ese producto no existe" — dos cosas que antes
// acababan igual y llevaban al bot a decirle al cliente que no encontraba algo
// que ni siquiera había podido mirar.

const woocommerce = require('./woocommerce-client');
const conversationStore = require('./conversation-store');
const consumibles = require('./whatsapp-consumibles');
const { pareceConsultaDeProducto, nombraUnArticulo, soloNombraEnvase } = require('./whatsapp-agent-config');

// Las formas con las que se pregunta por un ARTÍCULO, para no ir al catálogo
// cuando la pregunta va de horarios, plazos o facturas.
//
// La lista tira a generosa a propósito: sobra consultar de más (cuesta tiempo)
// y falta consultar de menos (el bot se queda sin precios y sin stock). Ante la
// duda, se consulta.
//
// Aun así, una lista de palabras SIEMPRE tiene agujeros, y éstos costaron una
// conversación real (5/10/2026): "Queria saber si tenes boligrafos o plumas
// estilograficas" no entraba por ninguna ("tenes" es el voseo, y no estaba), y
// "Pluma estilografica" a secas no lleva verbo ninguno. Por eso el webhook ya
// no depende solo de esto: si la IA intenta confirmar un producto, se busca
// igual (ver `forzar` abajo y la red de seguridad de whatsapp-webhook.js). Esta
// lista es el atajo rápido, no la única puerta.
const PREGUNTA_POR_ARTICULO =
  /\b(ten[eé]is|tienen|tiene|tenes|ten[eé]s|hay|vend[eé]is|venden|vende|dispon(?:ible|éis|eis)|stock|precio|precios|cuesta|cuestan|vale|valen|busco|buscando|necesito|necesitaba|quiero|quisiera|quer[ií]a|me interesa|me interesan|interesa|interesan|necesitamos|buscamos|queremos|quisieramos|nos hace falta|me gustaria|ando buscando|estoy buscando|regalar|regalo|recomend[aá]is|recomiendas|recomiendan|me hace falta|modelo|marca|referencia|cart?ucho|t[oó]ner|tinta|papel|folios)\b/i;

function preguntaPorUnArticulo(texto) {
  return PREGUNTA_POR_ARTICULO.test(String(texto || ''));
}

// Une lo que sabemos del catálogo y lo que sabemos de la impresora del cliente.
// Los dos bloques son independientes: uno puede existir sin el otro.
function unirContexto(contextoConsumibles, productContext) {
  return [contextoConsumibles, productContext].filter(Boolean).join('\n\n') || null;
}

// ORIGINAL o GENÉRICO. Para Ofipapel "genérico" y "compatible" son la misma
// cosa: el consumible que NO es de la marca de la impresora, y que vale bastante
// menos. El catálogo lo marca poniendo "Compatible" en el nombre del producto;
// los originales unas veces llevan "Original" y otras no llevan nada (1.119 de
// 1.623 consumibles no llevan ninguna de las dos palabras, y son originales).
// Así que la regla es: lleva "Compatible" = genérico; no lo lleva = original.
//
// Esto se decide AQUÍ y no se le deja a la IA, porque la palabra "compatible"
// tiene dos sentidos y los confundió en real: con los tóneres ORIGINALES de una
// Brother delante (58-100 €) le dijo al cliente que eran "los compatibles
// (genéricos), la opción más económica" — cuando los genéricos de verdad
// estaban a 30,86 €, la mitad, y ni los mencionó.
function esGenerico(nombre) {
  return /\bcompatibles?\b/i.test(String(nombre || ''));
}

// Si de una misma referencia hay de los dos tipos, los dos tienen que llegar a
// la respuesta. Si no, el cliente que pide "en genérico" se lleva la lista de
// originales sin enterarse — que es justo lo que pasó.
function equilibrarTipos(productos, limite) {
  const genericos = productos.filter((p) => esGenerico(p.nombre));
  const originales = productos.filter((p) => !esGenerico(p.nombre));
  if (genericos.length === 0 || originales.length === 0) return productos.slice(0, limite);

  const porTipo = Math.ceil(limite / 2);
  const elegidos = [...genericos.slice(0, porTipo), ...originales.slice(0, porTipo)];
  // Se respeta el orden en que venían (que es el de relevancia), no el del
  // reparto: no queremos que el tipo mande sobre lo bien que encaja.
  return productos.filter((p) => elegidos.includes(p)).slice(0, limite);
}

// Cuántos mensajes atrás se busca el modelo de impresora.
const MENSAJES_QUE_RECUERDAN_LA_IMPRESORA = 4;

function buscarImpresoraEnConversacion(text, history = []) {
  const enEsteMensaje = consumibles.buscarImpresoras(text);
  if (enEsteMensaje.length > 0) return enEsteMensaje;

  const anteriores = history
    .filter((m) => m.role === 'user')
    .slice(-MENSAJES_QUE_RECUERDAN_LA_IMPRESORA)
    .reverse();

  for (const mensaje of anteriores) {
    const encontradas = consumibles.buscarImpresoras(mensaje.content);
    if (encontradas.length > 0) return encontradas;
  }
  return [];
}

// DE QUÉ ARTÍCULO ESTAMOS HABLANDO, MIRANDO EL HILO.
//
// Mismo razonamiento que `buscarImpresoraEnConversacion` de aquí arriba: el
// artículo se dice UNA vez y después se da por sabido. Lo que cambió el
// 14/11/2026 es que ahora se nota, porque de la consulta salen el enlace que
// se le manda al cliente y lo que se busca en la web.
//
// Caso real (propietario: «si analizas el link que pone no tiene nada que ver
// con lo que el cliente pide»):
//
//   cliente: «Quería pedir una caja de bloc de nota blanca A7 para el bar…»
//   cliente: «No sé cuántas pack viene en una caja»
//   bot:     «la búsqueda completa con todos los blocs A7 que vendemos:
//             ofipapel.net/?s=pack+viene+caja»
//
// Ese enlace no enseña ningún bloc. Cada mensaje de seguimiento se trataba
// como una consulta nueva y armaba su propia búsqueda con sus propias
// palabras; «Hay pedido mínimo» llegó a dar «?s=pedido+minimo».
//
// Ya había dos mecanismos para esto —juntar con el anterior si el mensaje es
// muy corto, y reintentar si la búsqueda vuelve VACÍA—, y los dos se quedaron
// fuera: el mensaje tenía 7 palabras y la búsqueda devolvió cosas (cajas de
// cualquier artículo). Otra vez lo mismo: tener resultados no es tener EL
// resultado.
const MENSAJES_QUE_RECUERDAN_EL_ARTICULO = 6;

function consultaDelHilo(text, history = []) {
  // El mensaje trae un artículo de verdad (no solo el envase): manda él.
  if (nombraUnArticulo(text) && !soloNombraEnvase(text)) return text;

  const anteriores = history
    .filter((m) => m.role === 'user')
    .slice(-MENSAJES_QUE_RECUERDAN_EL_ARTICULO)
    .reverse();

  for (const m of anteriores) {
    const previo = String(m.content || '');
    if (nombraUnArticulo(previo) && !soloNombraEnvase(previo)) {
      // Se juntan los dos: el artículo lo pone el mensaje viejo y los matices
      // («blanca», «A7») pueden estar en cualquiera de los dos.
      return `${previo} ${text}`.trim();
    }
  }
  return text;
}

// EL ENLACE SOLO SE MANDA SI ES DE UN ARTÍCULO.
//
// Un enlace se ve y se pulsa: uno que no devuelve nada es tan malo como un
// precio inventado, y encima la IA lo presenta como «aquí está todo lo que
// tenemos de eso». Si en la consulta no hay ni una palabra de artículo, no
// hay enlace que mandar.
function enlaceSiEsDeProducto(consulta) {
  if (!nombraUnArticulo(consulta) || soloNombraEnvase(consulta)) return null;
  return woocommerce.urlDeBusqueda(consulta);
}

async function construirContextoCatalogo({ from, text, history, forzar = false }) {
  // El índice de consumibles viaja con el bot, así que responde aunque la web
  // esté caída. Se mira siempre, no solo cuando el cliente pregunta "qué
  // cartucho lleva": basta con que nombre su impresora en cualquier frase.
  //
  // Y se mira también en los mensajes anteriores, porque el modelo se dice UNA
  // vez y luego se da por sabido. Visto en real: "tengo una Epson XP-4200,
  // necesito tinta" y después "¿me muestras las opciones? necesito los 4" — en
  // el segundo mensaje ya no hay ni marca ni modelo, y sin esto el bot se
  // quedaba sin saber de qué impresora hablaban justo cuando tenía que dar los
  // precios. Solo los últimos mensajes: si nombró una impresora hace media
  // conversación y ahora pregunta por otra cosa, no viene a cuento.
  const impresoras = buscarImpresoraEnConversacion(text, history);
  const contextoConsumibles = consumibles.bloqueDeConsumibles(impresoras);

  if (!woocommerce.isConfigured()) {
    return { productContext: null, contextoConsumibles, impresoras, fallo: false, consultado: false };
  }

  // ¿De verdad hace falta preguntarle al catálogo?
  //
  // Hasta ahora se consultaba SIEMPRE, incluso para "¿cuánto tardan en
  // entregarlo?". Eso no solo es trabajo en balde: ofipapel.net es lento y a
  // ratos nos bloquea, así que cuando la consulta falla el cliente se lleva un
  // "un segundo, por favor" y la respuesta se va a la función de segundo plano.
  // Visto en real el 8/9/2026: tres minutos de reloj para decir un plazo de
  // entrega que es un dato fijo y que no está en el catálogo.
  //
  // El criterio se equivoca a propósito hacia el lado seguro. Saltarse el
  // catálogo cuando SÍ era una consulta de producto es caro (el bot se queda
  // sin precios); consultarlo de más solo cuesta tiempo, que es justo lo que
  // había antes. Así que solo se salta cuando NO hay ninguna señal de producto:
  //   - ninguna impresora reconocida en la conversación,
  //   - ninguna referencia ("305XL", "TN-248"),
  //   - y ninguna de las formas con las que se pregunta por un artículo.
  // "¿Tenéis grapadoras? ¿Y las mandáis a casa?" lleva "tenéis": se consulta.
  //
  // `forzar` se salta este descarte. Lo usa el webhook cuando la IA ya ha
  // intentado confirmar un producto: si lo ha intentado, era una consulta de
  // producto, por mucho que las palabras no lo parecieran. Ver whatsapp-webhook.js.
  // Se mira el catálogo si el mensaje pregunta por un artículo, trae una
  // referencia, nombra la impresora del cliente o **nombra una cosa de las que
  // vendemos** (`nombraUnArticulo`, 8/11/2026): media clientela no pregunta,
  // enumera («post it amarillos»), y eso no abría la puerta. Ver el comentario
  // largo en `whatsapp-agent-config.js`.
  if (!forzar
      && !impresoras.length
      && !pareceConsultaDeProducto(text)
      && !preguntaPorUnArticulo(text)
      && !nombraUnArticulo(text)) {
    return { productContext: null, contextoConsumibles, impresoras, fallo: false, consultado: false };
  }

  // Si el mensaje es muy corto (p. ej. "A4", "en fucsia", "tenaza"), lo más
  // probable es que sea la respuesta a una pregunta de aclaración de la IA sobre
  // tamaño/color/tipo — se combina con el mensaje anterior del cliente para no
  // perder ese contexto en la búsqueda (si se buscara solo "A4", encontraría
  // cualquier cosa en A4).
  const esRespuestaCorta = text.trim().split(/\s+/).filter(Boolean).length <= 3;
  const mensajeAnterior = [...history].reverse().find((m) => m.role === 'user');
  const searchQuery = esRespuestaCorta && mensajeAnterior
    ? `${mensajeAnterior.content} ${text}`
    : consultaDelHilo(text, history);

  // Si sabemos qué impresora tiene, su referencia es MEJOR consulta que la frase
  // que ha escrito: nadie escribe "TN-248", escribe "tóner para mi Brother" o
  // directamente "¿tenéis compatibles?". Visto en real las dos veces:
  //   - "¿me muestras las opciones? necesito los 4" no encuentra nada.
  //   - "¿tienen compatibles?" encuentra compatibles, sí, pero de cualquier cosa
  //     del catálogo, no los de su impresora — y con esa lista delante el bot
  //     contestó "sí tenemos, llama por teléfono" en vez de dar precios.
  // Por eso, cuando hay referencia, se busca por ella PRIMERO, y solo si no
  // devuelve nada se recurre a la frase del cliente.
  const referencia = impresoras.length === 1 ? consumibles.consultaDeCatalogo(impresoras[0], text) : null;
  const consultaPrincipal = referencia ? `${impresoras[0].m} ${referencia}` : searchQuery;

  // Buscando por referencia se piden más de los que se van a enseñar: de un
  // mismo tóner hay hasta diez productos entre colores, capacidades, originales
  // y genéricos, y con solo seis se llenaba la lista de un solo tipo.
  const [busqueda, categorias] = await Promise.all([
    woocommerce.buscarEnCatalogo(consultaPrincipal, referencia ? 12 : 6),
    woocommerce.searchCategories(searchQuery),
  ]);

  let productos = busqueda.productos;
  let fallo = busqueda.fallo;

  if (productos.length === 0 && referencia) {
    const porFrase = await woocommerce.buscarEnCatalogo(searchQuery, 6);
    productos = porFrase.productos;
    fallo = fallo || porFrase.fallo;
  }

  // Una pregunta de seguimiento puede no ser corta y aun así depender del
  // mensaje anterior — comprobado en real: tras preguntar por cartuchos
  // "603XL", el cliente escribió "Do you have generics or compatibles?" (6
  // palabras, así que no entraba por la vía de arriba) y esa frase suelta no
  // encuentra nada en el catálogo, aunque los compatibles existan. Si la
  // búsqueda se queda vacía y hay un mensaje anterior, se reintenta con los
  // dos juntos: es más fiable que fiarlo todo a un número de palabras.
  //
  // Solo cuando NO hay referencia de impresora: con ella ya se han hecho las dos
  // búsquedas de arriba, y encadenar una tercera no cabe en los 10 segundos que
  // da Meta.
  if (productos.length === 0 && !referencia && mensajeAnterior && !esRespuestaCorta) {
    const conContexto = await woocommerce.buscarEnCatalogo(`${mensajeAnterior.content} ${text}`, 6);
    productos = conContexto.productos;
    fallo = fallo || conContexto.fallo;
  }

  if (referencia) productos = equilibrarTipos(productos, 8);

  const bloques = [];
  if (productos.length > 0) {
    // Se anota en su ficha por qué preguntó (lo que él escribió, no lo que la
    // IA deduzca), para poder reconocerle en próximas conversaciones.
    await conversationStore.registrarProductoPreguntado(from, text);
    bloques.push(
      `PRODUCTOS que coinciden (cada uno va marcado como ORIGINAL o GENÉRICO — esa etiqueta la pone el sistema mirando el catálogo, es un dato, no la deduzcas tú del nombre):\n${productos
        .map(
          (p) =>
            `- [${esGenerico(p.nombre) ? 'GENÉRICO' : 'ORIGINAL'}] ${p.nombre}${
              // La referencia del producto (su SKU). Sin esto, el bot tenía el
              // producto delante, no podía decir cuál era su referencia y, en
              // vez de decirlo, le afirmó a un cliente que «no tiene ese código
              // de referencia» (15/12/2026) — lo tenía, era C-PACK289.
              p.sku ? ` (ref. ${p.sku})` : ''
            }: ${p.precio || 'precio no disponible'}${
              p.ofertaPorCantidad
                ? ' por unidad, CON DESCUENTO POR CANTIDAD (el precio baja al comprar más; el escalado completo está en la ficha)'
                : ''
            }, ${p.disponible ? 'con stock' : 'sin stock'} (${p.url})`
        )
        .join('\n')}`
    );
  }
  if (categorias.length > 0) {
    bloques.push(
      `CATEGORÍAS que coinciden (útil cuando la pregunta es genérica y hay varios tipos distintos):\n${categorias
        .map((c) => `- ${c.nombre} (${c.cantidadProductos} productos): ${c.url}`)
        .join('\n')}`
    );
  }

  // LA BÚSQUEDA DE LA WEB, HECHA, PARA CUANDO NO SE PUEDA CONCRETAR.
  //
  // Arriba van como mucho 8 productos; la web los tiene todos, con sus medidas,
  // colores y precios. Cuando el cliente pregunta por una variante que no está
  // en esos 8 —«¿lo hay de 70x100?», «¿lo hay en blanco?»—, lo honesto es
  // darle esta página, no inventarse la respuesta.
  // Con `consultaPrincipal`, que es lo que el bot MIRÓ de verdad, no con el
  // mensaje suelto — que es lo que daba «?s=pack+viene+caja». Lo dice el propio
  // comentario de `urlDeBusqueda`: «el enlace enseña exactamente lo que el bot
  // miró»; hasta hoy se le pasaba otra cosa.
  // Y CON PALABRAS QUE EXISTAN EN EL CATÁLOGO (2/1/2027).
  //
  // «¿tienen agendas y calendarios para 2027 en su tienda de Los Cristianos?»
  // se llevó `?s=agendas+calendarios+2027+tienda+cristianos`, que al pulsarlo
  // daba «No se encontraron resultados» teniendo 62 agendas publicadas.
  // Medido: el buscador de la web no singulariza («agendas» 0, «agenda» 62) y
  // exige que todas las palabras estén en el mismo producto («agenda
  // calendario» 0). Así que el enlace se arma con las palabras que de verdad
  // aparecen en un producto encontrado, y si no se encontró ninguno, con la
  // familia de productos. Ver enlaceQueLlevaAAlgo.
  const enlaceBusqueda = nombraUnArticulo(consultaPrincipal) && !soloNombraEnvase(consultaPrincipal)
    ? woocommerce.enlaceQueLlevaAAlgo(consultaPrincipal, productos, categorias)
    : null;
  if (enlaceBusqueda) {
    bloques.push(
      `BÚSQUEDA COMPLETA EN LA WEB de lo que ha preguntado: ${enlaceBusqueda}\n` +
      'Este enlace enseña TODO lo que tenemos de eso, con sus medidas, colores y precios — no solo los de arriba. ' +
      'Dáselo cuando pregunte por una medida, un color, un grosor o una variante que no puedas confirmar con la lista de arriba. ' +
      'No es mandarle a buscar: es la búsqueda ya hecha.'
    );
  }

  return {
    productContext: bloques.length > 0 ? bloques.join('\n\n') : null,
    // Los productos TAL CUAL los devolvió la web, además del texto que se le
    // da a la IA. Desde el 8/11/2026 la respuesta de producto se escribe con
    // estos datos y no la redacta la IA (ver whatsapp-respuesta-catalogo.js).
    productos,
    contextoConsumibles,
    impresoras,
    fallo,
    // Para las redes de seguridad: si hay que descartar lo que dijo la IA,
    // esta es la respuesta honesta que se le da en su lugar.
    enlaceBusqueda,
    // Si se llegó hasta aquí, al catálogo SÍ se le preguntó. No es lo mismo
    // "hemos mirado y no está" que "ni siquiera hemos mirado": el webhook usa
    // esta diferencia para no soltar un "¿qué estás buscando?" sin haber
    // buscado.
    consultado: true,
  };
}

module.exports = {
  consultaDelHilo,
  enlaceSiEsDeProducto, construirContextoCatalogo, unirContexto };
