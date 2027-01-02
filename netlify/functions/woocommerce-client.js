// Cliente de la API REST de WooCommerce (ofipapel.net), usado por el bot de
// WhatsApp para consultar productos/precios/stock reales en vez de que la IA
// adivine. Sin dependencias npm — solo fetch, igual que el resto de netlify/functions.
//
// Variables de entorno necesarias (Netlify > Site settings > Environment variables):
//   WOOCOMMERCE_CONSUMER_KEY / WOOCOMMERCE_CONSUMER_SECRET  claves de la API REST
//     de WooCommerce (WooCommerce > Ajustes > Avanzado > REST API), con permiso
//     de lectura. Sin ellas, isConfigured() devuelve false y searchProducts()
//     devuelve siempre [] — el bot cae de vuelta al comportamiento anterior
//     (nunca confirma ni descarta productos concretos).

const store = require('./conversation-store');

const WC_BASE_URL = 'https://ofipapel.net/wp-json/wc/v3';

function isConfigured() {
  return Boolean(process.env.WOOCOMMERCE_CONSUMER_KEY && process.env.WOOCOMMERCE_CONSUMER_SECRET);
}

// La búsqueda de WordPress tarda unos 3,5 s por consulta contra el servidor real,
// y la función tiene un límite de tiempo para contestarle a Meta (si se pasa,
// Meta reintenta y el cliente recibe respuestas duplicadas). Con este tope, si la
// web va especialmente lenta se abandona esa consulta y el bot sigue adelante sin
// datos de catálogo — igual que cuando no hay claves configuradas — en vez de
// bloquear toda la respuesta.
let WC_TIMEOUT_MS = 6000;

// El reintento en segundo plano no tiene el límite de 10 segundos del webhook,
// así que ahí se le da a la web todo el margen que necesite: si va lenta,
// esperarla es justo lo que queremos, y es la diferencia entre contestarle al
// cliente con datos reales o con un genérico.
function usarTiemposLargos(ms = 20000) {
  WC_TIMEOUT_MS = ms;
}
// La consulta de ofertas por cantidad es un extra (solo enriquece la respuesta),
// así que se le da menos margen: si tarda, se prescinde de ese dato y se
// contesta igual, en vez de arriesgar el tiempo total de la respuesta.
const WC_TIMEOUT_EXTRA_MS = 3000;

// Con qué se identifica el bot ante ofipapel.net.
//
// Hace falta porque la protección anti-bots del hosting va DELANTE de
// WordPress: corta la petición antes de que WooCommerce llegue a mirar las
// claves de la API, así que tener claves válidas no sirve de nada frente a
// ella. Comprobado en real: devuelve una página HTML de "One moment,
// please..." en vez del JSON, y el bot se queda sin datos de catálogo.
//
// Por defecto, Node no manda User-Agent, y una petición sin User-Agent es justo
// lo que esas protecciones consideran sospechoso. Con este, quien administre la
// web puede reconocernos y dejarnos pasar sin abrirle la puerta a nadie más.
const USER_AGENT = 'OfipapelWhatsAppBot/1.0 (+https://ofipapel.net; bot de atencion al cliente)';

// Y si además hace falta una marca que nadie pueda imitar, se configura
// WOOCOMMERCE_BYPASS_TOKEN en Netlify y el mismo valor en la regla del
// cortafuegos. Sin la variable no se manda nada y todo sigue igual.
function cabeceras(auth) {
  const headers = {
    Authorization: `Basic ${auth}`,
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
  };
  const token = process.env.WOOCOMMERCE_BYPASS_TOKEN;
  if (token) headers['X-Ofipapel-Bot'] = token;
  return headers;
}

// NO ES LO MISMO «NO EXISTE» QUE «NO HE PODIDO MIRARLO».
//
// Esta función devolvía `null` en cinco situaciones distintas: sin claves, con
// cualquier error HTTP (incluido el 404 de un pedido que de verdad no está, y
// el 401 de unas claves caducadas), con la pantalla anti-bots del hosting, al
// agotarse el tiempo y ante cualquier fallo de red. Quien la llamaba no podía
// distinguirlas.
//
// Y una sí importa, mucho. Visto en real el 6/11/2026: un cliente dio su número
// de pedido y se le contestó «I can't find any order with the number 674885».
// Eso solo es cierto si la web ha dicho que no existe; si la consulta falló, es
// mentira — y de las caras: el cliente se queda pensando que su pedido no
// consta en ninguna parte.
//
// Así que el motivo viaja con el resultado. `wcRequest` sigue devolviendo lo de
// siempre para los veintitantos sitios que la usan; quien necesite el porqué
// pide `wcRequestDetallado`.
const MOTIVO = { OK: 'ok', NO_EXISTE: 'no-existe', NO_SE_PUDO: 'no-se-pudo' };

async function wcRequestDetallado(path, timeoutMs = WC_TIMEOUT_MS) {
  if (!isConfigured()) return { data: null, motivo: MOTIVO.NO_SE_PUDO };
  const auth = Buffer.from(
    `${process.env.WOOCOMMERCE_CONSUMER_KEY}:${process.env.WOOCOMMERCE_CONSUMER_SECRET}`
  ).toString('base64');

  try {
    const resp = await fetch(`${WC_BASE_URL}${path}`, {
      headers: cabeceras(auth),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      console.error('Error de WooCommerce API:', resp.status, await resp.text());
      // Un 404 es la web diciendo «eso no está», y es la ÚNICA respuesta con la
      // que se le puede decir a un cliente que su pedido no existe.
      return { data: null, motivo: resp.status === 404 ? MOTIVO.NO_EXISTE : MOTIVO.NO_SE_PUDO };
    }

    // Un 200 con HTML no es una respuesta de la API: es la pantalla de "One
    // moment, please..." del cortafuegos del hosting. Se distingue en el log
    // porque el arreglo es completamente distinto (una regla en el hosting, no
    // algo del código) y sin este mensaje parece un fallo nuestro.
    const tipo = resp.headers.get('content-type') || '';
    if (!tipo.includes('json')) {
      console.error(
        `WooCommerce devolvió "${tipo}" en vez de JSON: la protección anti-bots de ofipapel.net ` +
          'nos ha bloqueado (ver WHATSAPP_SETUP.md, "Cuando ofipapel.net nos bloquea").'
      );
      return { data: null, motivo: MOTIVO.NO_SE_PUDO };
    }

    return { data: await resp.json(), motivo: MOTIVO.OK };
  } catch (err) {
    console.error('Fallo llamando a WooCommerce:', err.name === 'TimeoutError' ? `tiempo agotado (${timeoutMs} ms)` : err);
    return { data: null, motivo: MOTIVO.NO_SE_PUDO };
  }
}

// La de siempre, para todo lo demás: devuelve los datos o null, sin el motivo.
async function wcRequest(path, timeoutMs = WC_TIMEOUT_MS) {
  const { data } = await wcRequestDetallado(path, timeoutMs);
  return data;
}

// Palabras que diluyen la búsqueda de WordPress (que no es muy tolerante con frases
// completas): quitarlas deja solo los términos que de verdad describen el producto.
const STOPWORDS_BUSQUEDA = new Set([
  'que', 'para', 'con', 'los', 'las', 'del', 'por', 'una', 'uno', 'unos', 'unas',
  'esta', 'este', 'esto', 'pero', 'como', 'donde', 'cuando', 'tiene', 'tienen',
  'teneis', 'teneís', 'tenéis', 'hay', 'hola', 'buenas', 'gracias', 'favor',
  'sobre', 'quiero', 'necesito', 'puedo', 'podeis', 'podéis', 'vosotros',
  'ustedes', 'sido', 'el', 'la', 'lo', 'un', 'y', 'o', 'de', 'en', 'al', 'se',
  'me', 'mi', 'tu', 'su', 'vendeis', 'vendéis', 'venden', 'tenes', 'tenés',
  // Lo que se cuela cuando el cliente EXPLICA lo que va a hacer (6/11/2026,
  // el del cartón pluma y el spray de pegamento): sin esto, «vuestro carton»
  // o «sea bueno» competían como términos de búsqueda con «carton pluma».
  'vuestro', 'vuestra', 'vuestros', 'vuestras', 'nuestro', 'nuestra',
  'es', 'son', 'sea', 'ser', 'ademas', 'además', 'algun', 'algún', 'alguna',
  'bueno', 'buena', 'seguro', 'segura', 'voy', 'vas', 'hacer', 'otro', 'otra',
  'encima', 'pregunta', 'preguntar', 'gustaria', 'gustaría', 'comprar',
  'recomendarian', 'recomendarían', 'recomiendan', 'recomendais', 'recomendáis',
  'recomiendas', 'si',
  // "cartucho hp NÚMERO 305" — aquí "número" solo introduce la referencia, no
  // describe el producto, y de paso ensucia la búsqueda.
  'numero', 'número',
  // «Estoy buscando papel o cartulina de lino. Ustedes disponen de este
  // ARTÍCULO» (9/11/2026): «estoy» y «articulo» entraban en la búsqueda y, lo
  // que se ve, en el ENLACE que se le manda al cliente —
  // «?s=estoy+papel+cartulina+lino+articulo»—, que al pulsarlo no devuelve
  // nada. Ninguna de las dos describe un producto.
  'estoy', 'estamos', 'estaba', 'estabamos', 'estábamos',
  'articulo', 'artículo', 'articulos', 'artículos',
  'cosa', 'cosas', 'algo', 'esos', 'esas', 'mismo', 'misma',
  'dias', 'días', 'tardes', 'noches', 'buenos',
  // Preguntar el precio no describe el artículo. «¿Cuánto vale el papel A4?»
  // acababa en «?s=cuanto+vale+papel+a4», que es un enlace peor que el de
  // «?s=papel+a4». Se deja fuera «vales» (el talonario sí es un producto).
  'cuanto', 'cuánto', 'cuanta', 'cuantos', 'cuantas', 'vale', 'valen',
  'cuesta', 'cuestan', 'precio', 'precios', 'saber', 'casualidad',
  'existe', 'existen',
  // "¿Sabes la REFERENCIA para PEDIR folios de Dina 4?" — ninguna de las dos
  // describe el artículo, y WordPress exige que estén TODAS las palabras, así
  // que entre las dos dejaban la búsqueda a cero (visto en real el 16/10/2026).
  'referencia', 'referencias', 'pedir', 'pedirme', 'encargar', 'comprar',
  // Verbos con los que la gente introduce lo que busca. No describen el
  // artículo y arrastran la búsqueda: comprobado en real, "Busco tóner HP 83"
  // devolvía una nevera de 83 litros y tóners 219-X, mientras que sin el
  // "busco" encuentra los tóner HP 83-A y 83-X correctos.
  'busco', 'buscaba', 'buscando', 'buscar', 'busca', 'queria', 'quería',
  'quisiera', 'querria', 'querría', 'tendrian', 'tendrían', 'tendria', 'tendría',
  'teneis', 'tenéis', 'tienes', 'dispone', 'disponen', 'venderian', 'venderían',
  // Cortesía y rodeos con los que se abre una pregunta. Cuestan caro porque la
  // búsqueda de WordPress exige que estén TODAS las palabras: comprobado en
  // real, "Buenas TARDES, SABRÍAN DECIRME si tienen soportes de móvil para
  // coche" no devolvía nada, mientras que "soportes de móvil para coche" sí
  // encuentra los seis soportes de coche que hay en el catálogo. Tres palabras
  // de educación dejaban al cliente sin respuesta.
  'buenos', 'buen', 'saludos', 'hey', 'tardes', 'dias', 'días', 'noches',
  'si', 'no', 'me', 'te', 'le', 'nos',
  'sabrian', 'sabrían', 'sabria', 'sabría', 'sabes', 'sabe', 'saber',
  'decirme', 'decir', 'indicarme', 'indicar', 'informarme', 'comentarme',
  'preguntar', 'pregunta', 'consultar', 'consulta', 'mirar', 'ver',
  'gustaria', 'gustaría', 'podria', 'podría', 'podrian', 'podrían',
  'seria', 'sería', 'posible', 'porfa', 'porfavor', 'disculpa', 'disculpe',
  'perdona', 'perdone', 'oye', 'oiga', 'mira', 'vera', 'verá',
  // «es para PONER por EJEMPLO 15€, POCO MÁS» (28/11/2026): el cliente explica
  // PARA QUÉ lo quiere, y de las seis palabras que quedaban solo una era el
  // producto. No es que no encuentren nada: en la web «poner» sale en 199
  // fichas y «poco» en 203, porque están en las descripciones — así que no
  // acotan, arrastran, y además hunden el parecido con el que se decide si
  // contesta el catálogo o la IA (ver cuantoCuadra).
  'poner', 'ponerle', 'ponerlo', 'poniendo', 'pongo', 'ejemplo', 'poco', 'poca',
  'mas', 'más', 'menos', 'digo', 'dice', 'decia', 'decía',
  // Lo barato es una preferencia, no un artículo: ningún producto se llama así
  // (comprobado contra el catálogo: 0 resultados).
  'barato', 'barata', 'baratos', 'baratas', 'economico', 'económico', 'economica', 'económica',
  // La risa se escribe y se busca igual que cualquier palabra.
  'jaja', 'jajaja', 'jeje', 'jejeje', 'jiji',
]);

// UN IMPORTE NO ES UN ARTÍCULO (28/11/2026).
//
// «para poner por ejemplo 15€ poco más»: ese 15 es el precio que el cliente va
// a escribir en la etiqueta, y entraba en la búsqueda como si fuera parte de
// la referencia del producto.
//
// Se quita solo cuando la cifra lleva el euro pegado o la palabra detrás, que
// es lo que la convierte en importe. Un número suelto NO se toca: «papel a4 80
// gr» necesita su 80, y «hp 305» su 305.
const IMPORTE = /\d+(?:[.,]\d+)?\s*(?:€|eur|eurs|euros?)(?![a-z])/gi;

// Quita acentos, signos de puntuación y palabras vacías del mensaje del cliente,
// para quedarnos solo con los términos que describen el producto — una frase
// completa con "¿...?" apenas devuelve resultados en la búsqueda de WordPress.
// Ojo: se permiten palabras de 2 letras (no solo 3+) porque en referencias de
// producto abundan las siglas cortas con significado real — "HP", "XL", "A4"...
// quitarlas dejaba búsquedas como "HP 301 XL" reducidas a solo "301", que ya no
// encuentra el cartucho concreto entre miles de productos.
function sanitizeWords(text) {
  return (text || '')
    .toLowerCase()
    .replace(IMPORTE, ' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS_BUSQUEDA.has(w));
}

// Alias entre cómo pide la gente un producto y cómo está escrito de verdad en el
// catálogo — SOLO se añaden casos confirmados fallando en real (no es (ni
// pretende ser) una lista exhaustiva de entrada; se amplía sobre la marcha).
//   'block' -> 'bloc': "block de manualidades" no encontraba nada porque en el
//   catálogo está como "BLOC" (grafía española), no "block" (anglicismo).
//   'tippex' -> 'corrector': la marca real en el catálogo es "Tipp-Ex" (con
//   guion), así que buscar "tippex" tal cual no encontraba nada — ni siquiera la
//   búsqueda cruda de WordPress, el guion rompe la coincidencia — pero
//   "corrector" sí encuentra el producto real.
const SINONIMOS_BUSQUEDA = {
  block: 'bloc',
  blocks: 'blocs',
  tippex: 'corrector',
};

// Alias de FRASE completa (no palabra por palabra) — para casos donde el
// término de búsqueda no tiene ninguna palabra en común con el nombre real del
// producto. "post it" no encontraba nada relevante (ni con la palabra "post"
// sola, que además coincidía por error con "postre") porque en el catálogo esos
// artículos están como "notas adhesivas", no como la marca genérica. Lo mismo
// con "folios": en el catálogo no existe ningún producto llamado así — el papel
// suelto está como "PAPEL Fotocopia A-4 ...", y "folio"/"Fº" solo se usa como
// abreviatura de tamaño dentro de otros artículos (carpetas, cajas...).
//
// EL PAPEL "NORMAL". Un cliente escribió "papel de oficina. Normal" y se llevó
// un "tenemos muchas opciones y marcas" sin un solo producto ni un precio: la
// búsqueda devuelve medio catálogo (hay papel en cuadernos, en blocs, en
// etiquetas...) y con esa lista delante no hay forma de elegir. Pero sí hay
// respuesta buena, y es siempre la misma: el papel de batalla es el Mattio de
// oferta. Así que cuando piden el papel de todos los días se busca ÉSE, en vez
// de buscar "papel" a secas y dejar que gane cualquier cosa.
const FRASES_ALIAS = {
  'post it': 'nota adhesiva',
  postit: 'nota adhesiva',
  folios: 'papel fotocopia',
  folio: 'papel fotocopia',
  'papel normal': 'papel fotocopia mattio',
  'papel corriente': 'papel fotocopia mattio',
  'papel economico': 'papel fotocopia mattio',
  'papel barato': 'papel fotocopia mattio',
  'papel de batalla': 'papel fotocopia mattio',
  'papel del dia a dia': 'papel fotocopia mattio',
  'papel de oficina': 'papel fotocopia',
  'papel de impresora': 'papel fotocopia',
  'papel de impresion': 'papel fotocopia',
  'papel de fotocopiadora': 'papel fotocopia',
  // "Dina 4" / "DIN A4" es como se dice A-4 de toda la vida, y en el catálogo
  // no aparece así en ningún sitio: "folios de Dina 4" no devolvía NADA
  // (16/10/2026) y el bot acabó inventándose un precio. Lo mismo con A3 y A5.
  'dina 4': 'a4',
  dina4: 'a4',
  'din a4': 'a4',
  'dina 3': 'a3',
  dina3: 'a3',
  'din a3': 'a3',
  'dina 5': 'a5',
  dina5: 'a5',
  'din a5': 'a5',
};

// Los alias se aplican solo sobre PALABRAS COMPLETAS: si se reemplazara por
// trozos de palabra, "portafolio" se convertiría en "portapapel fotocopia" y
// "postre" en "nota adhesivare". El límite de cierre va como lookahead para no
// consumir el separador y poder encajar dos apariciones seguidas.
// "Mochila de color NEGRO": ahí "color" solo introduce el color, no describe el
// artículo, y ensucia la búsqueda igual que hacía "número" en "cartucho hp
// número 305" — comprobado en real, con "color" dentro solo aparecía una de las
// cinco mochilas negras del catálogo. Pero "color" NO se puede meter sin más en
// las palabras vacías, porque en consumibles sí describe el producto ("cartucho
// 305 color", "tricolor"). Por eso solo se quita cuando la frase ya trae un
// color de verdad, que es cuando sobra.
const COLORES = new Set([
  'negro', 'negra', 'blanco', 'blanca', 'rojo', 'roja', 'azul', 'verde',
  'amarillo', 'amarilla', 'gris', 'rosa', 'morado', 'morada', 'naranja',
  'marron', 'fucsia', 'violeta', 'lila', 'dorado', 'dorada', 'plateado',
  'plateada', 'beige', 'celeste', 'turquesa', 'burdeos', 'salmon',
]);

function quitarColorRedundante(words) {
  if (!words.includes('color')) return words;
  if (!words.some((w) => COLORES.has(w))) return words;
  return words.filter((w) => w !== 'color');
}

function applyPhraseAlias(text, aliasAprendidos = {}) {
  let result = normalizeForMatch(text || '');
  // Los aprendidos van primero: si una persona ha corregido un término desde el
  // panel, esa decisión manda sobre la lista fija del código.
  const todos = { ...aliasAprendidos, ...FRASES_ALIAS, ...aliasAprendidos };
  for (const [frase, reemplazo] of Object.entries(todos)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(normalizeForMatch(frase))}(?=[^a-z0-9]|$)`, 'g');
    result = result.replace(re, (_m, pre) => `${pre}${normalizeForMatch(reemplazo)}`);
  }
  return result;
}

// Los aliases aprendidos se leen del almacén compartido, pero se guardan unos
// minutos en memoria del proceso: cambian poquísimo (los edita una persona a
// mano) y no compensa consultarlos en cada búsqueda.
const ALIAS_MEMORIA_MS = 5 * 60 * 1000;
let aliasEnMemoria = { datos: null, ts: 0 };

async function getAliasAprendidos() {
  if (!store.isConfigured()) return {};
  if (aliasEnMemoria.datos && Date.now() - aliasEnMemoria.ts < ALIAS_MEMORIA_MS) {
    return aliasEnMemoria.datos;
  }
  const datos = (await store.getAliasesBusqueda()) || {};
  aliasEnMemoria = { datos, ts: Date.now() };
  return datos;
}

function applySynonyms(words) {
  return words.map((w) => SINONIMOS_BUSQUEDA[w] || w);
}

function sanitizeQuery(text) {
  return sanitizeWords(text).join(' ').trim();
}

// Se piden SOLO los campos que se usan: la respuesta completa de 40 productos
// pesa ~1,1 MB (lleva descripciones y caché del maquetador de la web), mientras
// que con _fields baja a ~8 KB. Medido contra el servidor real — misma consulta,
// 130 veces menos datos que transferir desde la función de Netlify.
// `sku` desde el 15/12/2026: sin él, el bot tenía el producto delante y no
// podía decir su referencia — y en vez de decir «no lo sé» llegó a afirmarle a
// un cliente que ese pack «no tiene ese código de referencia». Lo tenía:
// C-PACK289. Pesa unos pocos bytes por producto.
const CAMPOS_LIGEROS = 'id,name,sku,price,permalink,stock_status';

// EL SKU ES UNA REFERENCIA, Y NUNCA SE LA PREGUNTÁBAMOS A LA WEB (15/12/2026).
//
// Conversación real: «¿tienen stock del pack289?» → «no me aparece nada con
// pack289» → «C-pack289» → «no me aparece en nuestro catálogo». El producto
// existe, está publicado, y su SKU es exactamente C-PACK289.
//
// El motivo: `search=` de la API de WooCommerce busca en el NOMBRE y la
// DESCRIPCIÓN, no en el SKU. Y la palabra «sku» no aparecía en todo este
// fichero. Medido ese mismo día contra ofipapel.net:
//
//   ?search=C-PACK289  (lo que preguntábamos)   → no lo encuentra
//   ?sku=C-PACK289                              → 1 producto, el bueno
//   ?sku=C-pack289     (como lo escribió él)    → también, no distingue mayúsculas
//
// O sea que el dato estaba a una pregunta de distancia. Se consulta solo cuando
// el cliente escribe algo con forma de referencia, y falla ABIERTO: si esta
// consulta se cae, la búsqueda de siempre sigue su camino.
const MAX_SKU_CONSULTAS = 2;

// Por encima de cualquier puntuación posible: un SKU exacto no es «lo que más
// se parece», es EL producto.
const SCORE_SKU_EXACTO = 1e6;

async function buscarPorSku(referencias) {
  const encontrados = [];
  await Promise.all(
    referencias.map(async (ref) => {
      try {
        const params = new URLSearchParams({
          sku: ref,
          per_page: '5',
          status: 'publish',
          _fields: CAMPOS_LIGEROS,
        });
        const productos = await wcRequest(`/products?${params.toString()}`);
        if (Array.isArray(productos)) encontrados.push(...productos);
      } catch (err) {
        console.warn(`woocommerce: no se pudo consultar el sku ${ref}: ${err.message}`);
      }
    })
  );
  return encontrados;
}

async function rawProductSearch(term, limit) {
  const params = new URLSearchParams({
    search: term,
    per_page: String(limit),
    status: 'publish',
    _fields: CAMPOS_LIGEROS,
  });
  const products = await wcRequest(`/products?${params.toString()}`);
  // Se distingue "la web no contestó" de "no hay nada con ese nombre". Antes las
  // dos cosas acababan en una lista vacía y el bot las trataba igual: le decía
  // al cliente que no encontraba el producto cuando en realidad ni había podido
  // mirarlo. Encima ensuciaba el panel de aprendizaje con términos que sí
  // existen. wcRequest ya devuelve null cuando falla, y eso es lo que se
  // propaga hacia arriba.
  return { items: Array.isArray(products) ? products : [], fallo: products === null };
}

// Además de acentos, se neutraliza TODA la puntuación (guiones, paréntesis,
// barras, puntos) convirtiéndola en espacios. En el catálogo las referencias van
// casi siempre entre paréntesis y con guion — "(83-A)", "(Nº302-XL)", "TN-3280",
// "M127FN/M127FW" — mientras el cliente escribe "83a" o "302xl". Sin esto, el
// guion impedía reconocer la referencia EXACTA y el 83-A puntuaba igual que el
// 83-X, que es la puerta por la que se coló ofrecerle un 87-A a quien pedía un
// 83.
function normalizeForMatch(text) {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ');
}

// El buscador nativo de WordPress/WooCommerce es un LIKE en bruto SIN ranking de
// relevancia (confirmado: no es un fallo nuestro, es una limitación conocida y
// documentada de la búsqueda por defecto) — por eso el producto correcto puede
// aparecer en los resultados pero enterrado detrás de coincidencias irrelevantes
// (comprobado en real: "jabón de manos" traía el jabón correcto en 3er lugar de
// 3, detrás de un fregadero y un rotulador). Se pide un lote más grande del que
// hace falta y se reordena aquí mismo por cuántas palabras de la búsqueda
// aparecen de verdad en el nombre del producto, descartando los que no tengan
// ninguna coincidencia, antes de recortar al límite que se va a usar.
const FETCH_LIMIT_INTERNO = 40;

// Tolerancia básica de plural/singular ("pistolas" debe contar como coincidencia
// con "PISTOLA") — no es un stemmer completo, solo prueba la palabra tal cual y
// quitando/añadiendo una "s" final. Sin esto, "pistolas de silicona" puntuaba
// igual (por "silicona") tanto los recambios de silicona como las pistolas de
// silicona de verdad, y el orden quedaba a la suerte del buscador de WordPress.
// En referencias de consumibles, la misma pieza aparece con el número y las
// letras juntos o separados según el producto: los cartuchos originales están
// como "(603XL)" y los compatibles equivalentes como "603 XL". El cliente
// escribe una de las dos formas y se pierde la otra — comprobado en real:
// "603XL" solo encontraba los originales (18-88€) y dejaba fuera los
// compatibles (4,56€), que era justo lo que buscaba el cliente.
function splitAlfaNum(word) {
  return word.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');
}

// El catálogo escribe muchos tóneres con guion donde el fabricante no lo pone:
// "TN-248", "TK-5490", "DR-2510", y también "415-A" o "219-X". Comprobado en
// real: buscar "BROTHER TN-248" devuelve los seis productos y buscar "TN248" no
// devuelve nada. Como la referencia nos llega del proveedor sin guion, hay que
// pedirla también con él.
//
// Tres formas, porque son las que usa el catálogo:
//   LETRAS+NÚMERO  -> TN248 se convierte en TN-248
//   NÚMERO+1 LETRA -> 415a se convierte en 415-a
//   TAMAÑO DIN     -> a4 se convierte en a-4
// Las de NÚMERO+VARIAS LETRAS se quedan como están: el catálogo escribe
// "(603XL)" y "(305XL)" sin guion, y meterlo ahí solo gastaría una petición.
//
// Lo del tamaño DIN es de los que más daño hace, porque sale en media
// papelería: el catálogo escribe "PAPEL Fotocopia A-4" y "MARCO PRESENTACION
// A-4", y el cliente escribe "a4" siempre. Comprobado en real: un cliente pidió
// "marcos presentación a4", el bot no encontró nada y hubo que atenderle a mano
// — el producto existía, con A-4.
function guionAlfaNum(word) {
  const letrasNumero = /^([a-z]{2,4})(\d{2,5}[a-z]{0,3})$/.exec(word);
  if (letrasNumero) return `${letrasNumero[1]}-${letrasNumero[2]}`;

  const numeroLetra = /^(\d{2,4})([a-z])$/.exec(word);
  if (numeroLetra) return `${numeroLetra[1]}-${numeroLetra[2]}`;

  const tamañoDin = /^([a-z])([0-9])$/.exec(word);
  if (tamañoDin) return `${tamañoDin[1]}-${tamañoDin[2]}`;

  return null;
}

// TODA REFERENCIA SE PRUEBA CON GUION Y SIN GUION. SIEMPRE.
//
// Regla del propietario, 11/11/2026, después de tres años de parches:
//
//   «no le vas a tener que poner todos los modelos de tóner que nosotros
//    trabajamos con guiones y guión; entiendo yo que la regla es que
//    cualquier modelo que lo pruebe con guión y sin guión. No vamos a tener
//    que meterle los miles de modelos que trabajamos, porque si no hoy
//    fallará uno, mañana fallará otro, pasado mañana fallará otro.»
//
// Y es exactamente eso. Aquí NO hay lista de modelos y no la va a haber: hay
// una regla que vale para cualquier referencia, la trabajemos hoy o la
// empecemos a trabajar mañana.
//
// DE DÓNDE VIENE. El catálogo escribe las referencias con guion. El bot sabía
// ponérselo cuando el cliente la escribía pegada ("tn248" -> "tn-248"), pero no
// al revés: una referencia que llegaba BIEN la partía `sanitizeWords` al quitar
// los signos ("TN-247" -> "tn" + "247") y nadie la volvía a juntar. O sea que
// escribirla mal buscaba mejor que escribirla bien. Y cada forma nueva de
// escribirla era un parche nuevo: con guion, sin guion, con barra, con la cola
// del color...
//
// LO QUE HACE AHORA. Se mire como se mire, una referencia es letras + números.
// De cada una se prueban sus TRES formas, sin preguntarse cuál usa el catálogo:
//
//   TN-247  ->  tn-247   tn247   tn 247
//   TN247   ->  tn247    tn-247  tn 247
//   TN 247  ->  tn 247   tn-247  tn247
//
// Y dos casos más que son la misma idea: una referencia doble («TN-243/247»,
// que vale para dos impresoras) se prueba entera y por partes, y una con cola
// de color («TN-247BK») también sin la cola. Todo con sus tres formas.
//
// Así, el día que entre un modelo que no hemos visto nunca, está cubierto.
//
// No se toca `sanitizeWords`: esas palabras gobiernan también la puntuación de
// los resultados, y ahí "tn 243 247" ya casa bien con el nombre del producto.
// El problema era solo ENCONTRARLO.

// UN SOLO PATRÓN, SIN CASOS ESPECIALES. Una referencia es un trozo de texto
// con letras Y números, con o sin separadores dentro: TN247, TN-247, 305XL,
// CF283A, MLT-D111S, TK-3190, TN-243/247, TN-247BK.
const TOKEN_REFERENCIA = /\b[a-z0-9]+(?:[-/.][a-z0-9]+)*\b/g;

// Lo único que hay que apartar son las UNIDADES: «80gr», «500h», «210mm»,
// «162x229» tienen la misma forma que una referencia y no lo son. Es una lista
// de unidades de medida, corta y que no crece — NO una lista de modelos, que es
// justo lo que no queremos tener que mantener.
const UNIDADES = new Set([
  'g', 'gr', 'grs', 'kg', 'mg', 'x',
  'h', 'hj', 'hjs', 'ud', 'uds', 'u', 'pz', 'pzs', 'pag', 'pags',
  'mm', 'cm', 'm', 'km', 'ml', 'cl', 'l', 'lt',
  'w', 'v', 'a', 'mah', 'gb', 'mb', 'tb', 'pp', 'px', 'pts',
]);

// LAS DOS FORMAS: con guion y sin guion. Son las de la regla, y son las dos
// que faltaban. La tercera que uno pensaría —separadas por un espacio, «tn
// 247»— NO hace falta y por eso no se pide: `sanitizeWords` ya convierte la
// consulta en «tn 247 toner brother», así que esa forma se busca siempre, en
// la frase de toda la vida. Pedirla aparte era gastar una consulta en algo que
// ya estaba hecho — y la web no va sobrada (ver probar-peticiones-web.js).
const dosFormas = (a, b) => [`${a}-${b}`, `${a}${b}`];

const esReferencia = (token) => {
  if (!/[a-z]/.test(token) || !/\d{2}/.test(token)) return false;
  // Siete cifras seguidas o más NO es la referencia de un modelo: es un EAN,
  // nuestro código interno («Cod.101012010», que sale en la etiqueta del tóner
  // y no existe en la web) o un número de albarán. Ninguno de los tres se
  // encuentra buscándolo, y colarse aquí les quitaba el sitio a las formas de
  // la referencia de verdad. Es una regla de forma, no una lista.
  if (/\d{7,}/.test(token)) return false;
  // Una unidad pegada a un número («80gr») no es una referencia; una unidad
  // dentro de algo más largo («TK-3190») da igual, porque no es el token entero.
  const trozos = token.split(/[-/.]/);
  return !trozos.every((t) => /^\d+$/.test(t) || UNIDADES.has(t.replace(/\d/g, '')));
};

function referenciasLiterales(consulta) {
  const texto = String(consulta || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Se agrupan POR FORMA, no por referencia: primero las tal cual, luego todas
  // las de guion, luego todas las pegadas, luego las de espacio. Importa porque
  // solo se buscan las primeras: con «TN-243/247» —que son dos referencias en
  // una— agrupando por referencia se gastaban las plazas en «tn-243» y sus
  // variantes, y «tn-247», que era la del cliente, se quedaba fuera.
  const talCual = [];
  const conGuion = [];
  const pegadas = [];

  for (const token of texto.match(TOKEN_REFERENCIA) || []) {
    if (!esReferencia(token)) continue;

    talCual.push(token);

    // Los pares (marca, modelo) que hay dentro del token. Una referencia normal
    // da uno; una doble («TN-243/247») da dos; una con cola de color
    // («TN-247BK») da la de siempre y la de la cola.
    const pares = [];
    const limpio = token.replace(/[-/.]/g, '');
    const trozosNum = token.split(/[-/.]/).filter((t) => /^\d/.test(t));
    // Con DOS bloques de números («TN-243/247») pegarlos en uno da «tn243247»,
    // que no es ninguna referencia y gastaría una de las pocas consultas.
    const simple = trozosNum.length > 1 ? null : /^([a-z]+)(\d+)([a-z]*)$/.exec(limpio);
    if (simple) {
      pares.push([simple[1], simple[2]]);
      if (simple[3]) pares.push([simple[1], `${simple[2]}${simple[3]}`]);
    }
    const alReves = trozosNum.length > 1 ? null : /^(\d+)([a-z]+)$/.exec(limpio);
    if (alReves) pares.push([alReves[1], alReves[2]]);

    const trozos = token.split(/[-/.]/);
    const marca = /^[a-z]/.test(trozos[0] || '') ? trozos[0] : '';
    if (marca) for (const t of trozos.slice(1)) if (/^\d/.test(t)) pares.push([marca, t]);

    for (const [a, b] of pares) {
      const [g, p] = dosFormas(a, b);
      conGuion.push(g);
      pegadas.push(p);
    }
    if (trozosNum.length <= 1) pegadas.push(limpio);
  }

  const fuera = [];
  for (const v of [...talCual, ...conGuion, ...pegadas]) {
    if (v && /\d/.test(v) && !fuera.includes(v)) fuera.push(v);
  }
  return fuera;
}

// En consumibles, la referencia útil es la MARCA + EL NÚMERO, sin la letra
// final: el mismo consumible existe como "HP (83-A)" original y "Compatible HP
// (83-A) CF283A", y buscando "83A" se pierden variantes por el guion o por la
// letra. Buscando "HP 83" salen los originales y los compatibles a la vez
// (criterio del propietario, confirmado contra el catálogo).
// Solo se aplica a referencias con forma NÚMERO+LETRAS (83a, 305xl, 603xl); no
// a tamaños tipo A4 o A3, que son LETRA+NÚMERO y quedarían reducidos a "4"/"3".
function soloNumeroDeReferencia(word) {
  const m = /^(\d+)[a-z]+$/.exec(word);
  return m ? m[1] : null;
}

// Variantes con las que se acepta que un nombre de producto "contiene" esta
// palabra, cada una con lo que vale respecto a la palabra tal cual la escribió
// el cliente. Singular/plural y la referencia partida ("603XL"/"603 XL") son
// LA MISMA cosa escrita de otra forma, así que valen igual (1). La referencia
// sin la letra ("83a" -> "83") vale MENOS: sirve para que aparezcan a la vez el
// original y el compatible, pero no debe empatar con la referencia exacta.
// Comprobado en real, y es justo el fallo más grave que se vio: al cliente que
// pedía un HP 83 se le llegó a ofrecer un 87-A como si fuera el suyo.
const VALOR_REFERENCIA_APROXIMADA = 0.75;

// Masculino/femenino de los adjetivos con los que la gente describe un artículo.
// El cliente escribe "mochila de color NEGRO" y el catálogo la tiene como
// "MOCHILA ... NEGRA": sin esto solo aparecía una de las cinco mochilas negras
// reales. NO se aplica una regla general de cambiar la -o final por -a, que
// emparejaría cosas sin ninguna relación (banco/banca, puerto/puerta): solo
// estas palabras concretas, que son las que de verdad se usan para describir
// un producto de papelería.
const GENERO_ALTERNATIVO = {
  negro: 'negra', blanco: 'blanca', rojo: 'roja', amarillo: 'amarilla',
  morado: 'morada', plateado: 'plateada', dorado: 'dorada', claro: 'clara',
  oscuro: 'oscura', pequeno: 'pequena', mediano: 'mediana', liso: 'lisa',
  cuadriculado: 'cuadriculada', rayado: 'rayada', adhesivo: 'adhesiva',
};
const GENERO_INVERSO = Object.fromEntries(
  Object.entries(GENERO_ALTERNATIVO).map(([m, f]) => [f, m])
);

function otroGenero(word) {
  return GENERO_ALTERNATIVO[word] || GENERO_INVERSO[word] || null;
}

function wordVariants(word) {
  const base = word.endsWith('s') && word.length > 3 ? [word, word.slice(0, -1)] : [word, `${word}s`];
  const variantes = base.map((v) => ({ v, valor: 1 }));
  const genero = otroGenero(word.endsWith('s') && word.length > 3 ? word.slice(0, -1) : word);
  if (genero) variantes.push({ v: genero, valor: 1 }, { v: `${genero}s`, valor: 1 });
  const separada = splitAlfaNum(word);
  if (separada !== word) variantes.push({ v: separada, valor: 1 });
  const numero = soloNumeroDeReferencia(word);
  if (numero) variantes.push({ v: numero, valor: VALOR_REFERENCIA_APROXIMADA });
  return variantes;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Puntúa más una coincidencia de PALABRA COMPLETA que una coincidencia a medias
// dentro de otra palabra — sin esto, "mesa" contaba igual tanto para una mesa de
// verdad como para un teléfono "SOBREmesa", y "folio" igual para un folio de
// papel que para una carpeta "portaFOLIo" (comprobado en real: ambos casos
// sacaban el producto irrelevante primero). Sigue contando algo la coincidencia
// parcial (no se pone a 0) porque ahí es donde vive el caso de los compuestos
// pegados tipo SACAGRAPAS/AFILALAPICES, que si no se romperían.
// Una palabra con dígitos es casi siempre la referencia del producto ("305",
// "603XL", "A4", "80gr") y vale mucho más que una palabra genérica: comprobado
// en real, "cartucho de impresora hp número 305 en color negro" devolvía una
// IMPRESORA de 78€ porque "impresora" y "color" sumaban tanto como el "305" que
// de verdad identificaba el cartucho que pedía el cliente.
function pesoDePalabra(word) {
  return /\d/.test(word) ? 3 : 1;
}

function scoreWordMatch(word, normalizedName) {
  const peso = pesoDePalabra(word);
  const limite = new RegExp(`(^|[^a-z0-9])${escapeRegExp(word)}([^a-z0-9]|$)`);
  if (limite.test(normalizedName)) return 2 * peso;
  return normalizedName.includes(word) ? peso : 0;
}

// Señal real de "este producto tiene precio escalado por cantidad" (la "Oferta
// Cantidad" que se ve en su ficha web): el meta n_tarifas > 0. Comprobado contra
// el catálogo real — los dos papeles de oferta que el propietario quiere ofrecer
// (Mattio y Paperline) lo llevan a 6, mientras que otros papeles equivalentes
// sin oferta (ZOOM, Golden-Star) lo llevan a 0. OJO: los meta pvp_1..pvp_6 NO
// son ese escalado (no coinciden con la tabla que muestra la web), así que no se
// usan para calcular precios — solo se avisa de que el escalado existe y se
// remite a la ficha.
function tieneOfertaPorCantidad(product) {
  const meta = product?.meta_data?.find((m) => m.key === 'n_tarifas');
  return Boolean(meta && Number(meta.value) > 0);
}

// El dato de oferta por cantidad vive en meta_data, que es lo pesado de la
// respuesta (~14 KB por producto, frente a ~200 bytes de los campos ligeros).
// Por eso NO se pide en las búsquedas: se consulta después, en una sola petición
// y solo para los pocos finalistas que se van a mostrar.
async function fetchOfertaFlags(ids) {
  if (ids.length === 0) return new Set();
  const params = new URLSearchParams({
    include: ids.join(','),
    per_page: String(ids.length),
    _fields: 'id,meta_data',
  });
  const productos = await wcRequest(`/products?${params.toString()}`, WC_TIMEOUT_EXTRA_MS);
  if (!Array.isArray(productos)) return new Set();
  return new Set(productos.filter(tieneOfertaPorCantidad).map((p) => p.id));
}

function scoreProducts(products, words) {
  return products
    .map((p) => {
      const nombreNorm = normalizeForMatch(p.name);
      const score = words.reduce((acc, w) => {
        const mejor = Math.max(
          ...wordVariants(w).map(({ v, valor }) => scoreWordMatch(v, nombreNorm) * valor)
        );
        return acc + mejor;
      }, 0);
      return { p, score };
    })
    .filter((x) => x.score > 0);
}

// A igualdad de relevancia, se prefiere lo que de verdad le sirve al cliente:
// primero lo que está en stock, y luego los productos con oferta por cantidad
// (que son los que el negocio quiere ofrecer). No se toca el orden cuando la
// relevancia difiere: un producto en oferta nunca adelanta a otro que encaja
// mejor con lo que ha pedido el cliente.
function ordenarPorRelevancia(scored, idsConOferta) {
  return [...scored].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;

    const stockA = a.p.stock_status === 'instock' ? 1 : 0;
    const stockB = b.p.stock_status === 'instock' ? 1 : 0;
    if (stockB !== stockA) return stockB - stockA;

    return (idsConOferta.has(b.p.id) ? 1 : 0) - (idsConOferta.has(a.p.id) ? 1 : 0);
  });
}

// Tope de variantes de búsqueda por consulta y cuántas van en la primera
// oleada. Son el equilibrio entre encontrar el producto y no tumbar la web:
// más allá de esto, las peticiones se estorban entre ellas (ver searchProducts).
const MAX_TERMINOS_BUSQUEDA = 4;
const TERMINOS_PRIMERA_OLEADA = 2;

// CUÁNTAS FORMAS DE LA REFERENCIA SE PRUEBAN. No sube el tope de consultas: se
// gastan las primeras plazas de las que ya había. Cuando hay una referencia,
// ella manda — el singular y el género son para «papeleras de rejilla», no
// para un TN-247 —, y así la web no recibe ni una petición más que antes
// (lo vigila probar-peticiones-web.js).
const TERMINOS_DE_REFERENCIA = 3;

// Un producto que solo coincide con PARTE de lo que pidió el cliente no es un
// resultado: es ruido. Comprobado en real con "mochila negra", que devolvía una
// cafetera, un cargador inalámbrico y una carpa de 3x3 metros — los tres por la
// palabra "negra", ninguno una mochila. Con esa lista delante la IA hace lo
// prudente (no confirmar nada y mandar a la web) y el cliente se queda sin la
// única mochila negra que sí tenemos, que estaba ahí con su precio y su enlace.
//
// El criterio es relativo al MEJOR resultado de esa misma búsqueda, no un
// número fijo: si hay algo que encaja con todo lo que pidió el cliente, lo que
// encaja a medias sobra. Y si lo mejor que hay encaja a medias, se enseña
// igualmente — más vale una aproximación que nada.
const UMBRAL_RUIDO = 0.6;

function descartarRuido(scored) {
  if (scored.length === 0) return scored;
  const mejor = Math.max(...scored.map((x) => x.score));
  return scored.filter((x) => x.score >= mejor * UMBRAL_RUIDO);
}

function dedupeScored(scored) {
  const vistos = new Set();
  return scored.filter((x) => {
    if (vistos.has(x.p.id)) return false;
    vistos.add(x.p.id);
    return true;
  });
}

function dedupeById(lists) {
  const vistos = new Set();
  return lists.flat().filter((p) => {
    if (vistos.has(p.id)) return false;
    vistos.add(p.id);
    return true;
  });
}

// Busca productos publicados por texto libre (nombre, SKU...). Devuelve un resumen
// simplificado (no el objeto completo de WooCommerce) para pasarlo a la IA como
// contexto real de esta consulta concreta.
//
// Muchos nombres de artículos de papelería son compuestos, y en el catálogo a
// veces están como UNA sola palabra pegada (SACAGRAPAS, AFILALAPICES, BORRATINTA)
// mientras el cliente escribe "saca grapas", "afila lápices", "borra tinta" con
// espacio. OJO: la búsqueda por frase con espacios no siempre devuelve CERO
// resultados en estos casos — a veces devuelve varios resultados IRRELEVANTES
// (comprobado en real: "porta lapices" o "borra tinta" sí devuelven productos,
// pero ninguno tiene que ver) — así que no basta con probar "todo junto" solo
// cuando la frase no encuentra nada; hay que combinar ambas búsquedas siempre
// que haya más de una palabra, y reordenar todo junto por relevancia real antes
// de recortar (ver ordenarPorRelevancia).
// El singular/plural también se pierde a nivel de la propia búsqueda de
// WordPress, no solo al comparar después: "pistola silicona" (singular)
// encuentra las pistolas de pegamento reales, pero "pistolas silicona" (plural,
// como lo escribe el cliente) no encuentra NINGUNA — no es un problema de orden,
// esos productos ni siquiera vienen en la respuesta cruda de la API. Por eso hay
// que generar también una variante en singular de la propia búsqueda, no solo
// tolerar plural/singular al puntuar después (ver ordenarPorRelevancia).
function singularize(word) {
  return word.endsWith('s') && word.length > 3 ? word.slice(0, -1) : word;
}

// Construye, EN ORDEN DE UTILIDAD DEMOSTRADA, las variantes con las que merece
// la pena preguntarle al buscador de WordPress. El orden importa porque no se
// lanzan todas (ver MAX_TERMINOS_BUSQUEDA): las primeras son las que en las
// pruebas contra el catálogo real resolvieron por sí solas el caso.
// UN MENSAJE LARGO NO ES UN TÉRMINO DE BÚSQUEDA.
//
// Visto en real el 6/11/2026. Un cliente escribió: «me gustaría comprar
// vuestro cartón pluma para pegar encima papel fotográfico. Mi pregunta es si
// además tienen algún spray de pegamento que sea bueno y seguro… o qué otro
// pegamento me recomendarían». Al catálogo se le preguntó por la frase entera,
// de 24 palabras, DOS VECES (la segunda con una letra distinta) y nada más.
//
// Dos consecuencias, las dos vistas en esa conversación: el **spray de
// pegamento** nunca llegó a buscarse —el bot contestó «no tengo la respuesta
// para eso»— y el enlace que se le mandó llevaba las 24 palabras dentro, así
// que al abrirlo no salía nada.
//
// El núcleo es lo que el cliente repite. Aquí dijo «cartón pluma» tres veces:
// eso es lo que quiere. Y «spray pegamento» va junto, así que también merece su
// búsqueda. Buscar por parejas de palabras seguidas es lo que haría cualquiera,
// y es lo que encuentra cosas en el buscador de WordPress, que con una frase
// larga no devuelve nada.
function paresDePalabras(words) {
  const vecesPalabra = new Map();
  for (const w of words) vecesPalabra.set(w, (vecesPalabra.get(w) || 0) + 1);

  const cuenta = new Map();
  for (let i = 0; i < words.length - 1; i++) {
    if (words[i] === words[i + 1]) continue; // «pegamento pegamento» no es nada
    const par = `${words[i]} ${words[i + 1]}`;
    cuenta.set(par, (cuenta.get(par) || 0) + 1);
  }

  // Lo que se repite pesa más, y lo formado por palabras que el cliente repite
  // también: quien dice «cartón pluma» tres veces está diciendo qué quiere.
  const ordenados = [...cuenta.entries()]
    .map(([par, veces]) => [par, veces * 10 + par.split(' ').reduce((s, w) => s + (vecesPalabra.get(w) || 0), 0)])
    .sort((a, b) => b[1] - a[1])
    .map(([par]) => par);

  // Y una vez elegido el núcleo, las siguientes parejas tienen que hablar de
  // OTRA cosa: si no, «cartón pluma», «pluma pegar» y «pegar papel» se comen
  // los tres huecos y el «spray de pegamento» —que es la otra mitad de lo que
  // preguntaba— no se busca nunca.
  const elegidas = [];
  const usadas = new Set();
  for (const par of ordenados) {
    const palabras = par.split(' ');
    if (palabras.some((w) => usadas.has(w))) continue;
    elegidas.push(par);
    palabras.forEach((w) => usadas.add(w));
  }
  return elegidas;
}

function construirTerminos(words, consulta = '') {
  const frase = words.join(' ');
  // Con pocas palabras la frase entera ES el término bueno («cartucho hp 305»)
  // y esto no cambia nada. El problema solo aparece cuando el cliente cuenta lo
  // que va a hacer, y entonces la frase entera no sirve para buscar.
  const terminos = words.length > 6 ? paresDePalabras(words).slice(0, 3) : [];
  if (!terminos.includes(frase)) terminos.push(frase);
  const añadir = (t) => {
    if (t && !terminos.includes(t)) terminos.push(t);
  };

  // LAS FORMAS DE LA REFERENCIA, LAS PRIMERAS DE TODAS (ver referenciasLiterales).
  //
  // Van delante incluso de la frase entera: cuando hay una referencia es LO que
  // identifica el producto, y con una foto la frase entera trae además lo que
  // se ve en la imagen («captura de pantalla de página web»), que no busca
  // nada. Las tres primeras: «tal cual», «con guion» y «pegada» — ahí está la
  // regla entera y es lo que no puede quedarse fuera por el tope.
  const literales = referenciasLiterales(consulta).slice(0, TERMINOS_DE_REFERENCIA);
  if (literales.length) terminos.unshift(...literales.filter((r) => !terminos.includes(r)));

  // Referencias tipo "TN248" -> "TN-248" (ver guionAlfaNum). Va la PRIMERA de
  // las alternativas, y por tanto en la primera oleada: cuando la referencia
  // sale del índice de consumibles nos llega sin guion, y con guion es
  // exactamente como la escribe el catálogo. Comprobado en real: "BROTHER
  // TN-248" devuelve los seis productos (originales y compatibles) y "TN248" no
  // devuelve ninguno. En una consulta normal de papelería no se añade nada,
  // porque ninguna palabra tiene esa forma.
  if (words.some((w) => guionAlfaNum(w))) {
    const conGuion = (lista) => lista.map((w) => guionAlfaNum(w) || w).join(' ');
    añadir(conGuion(words));

    // Y también en singular, porque los dos arreglos hacen falta A LA VEZ más a
    // menudo de lo que parece: "marcos presentación a4" contra un catálogo que
    // dice "MARCO PRESENTACION A-4" falla por el plural Y por el guion, y
    // corregir solo uno de los dos no encuentra nada igualmente.
    const singulares = words.map(singularize);
    if (singulares.join(' ') !== words.join(' ')) añadir(conGuion(singulares));
  }

  // Cuantas más palabras lleva la frase, PEOR busca WordPress: comprobado en
  // real, "cartucho hp 305" encuentra el cartucho correcto, pero añadiendo
  // "impresora" y "color" ("cartucho de impresora hp número 305 en color
  // negro") solo devuelve impresoras — las palabras genéricas arrastran la
  // búsqueda hacia otro tipo de artículo. Por eso, cuando la frase es larga y
  // contiene una referencia (una palabra con dígitos: 305, 603XL, A4...), se
  // busca también con la versión reducida: el sustantivo principal + la
  // referencia, que es lo que de verdad identifica el producto. Va la primera
  // de las alternativas porque en frases largas la frase entera casi nunca
  // acierta.
  const referencias = words.filter((w) => /\d/.test(w));
  if (referencias.length > 0 && words.length > 3) {
    añadir([words[0], ...referencias.filter((w) => w !== words[0])].join(' '));
  }

  // Referencia sin la letra final ("83a" -> "83"), que es como se encuentran a
  // la vez el original y el compatible (ver soloNumeroDeReferencia). Solo sirve
  // acompañada de la MARCA o del tipo de artículo ("toner hp 83"), que es como
  // lo describió el propietario. Si al quitar la letra queda un número suelto
  // (el cliente escribió únicamente "603XL"), ese término no identifica nada:
  // comprobado en real, buscar "603" devuelve cables de red, pinturas y lápices
  // y desplaza a los cartuchos compatibles que sí quería el cliente.
  const sinLetra = words.map((w) => soloNumeroDeReferencia(w) || w).join(' ');
  if (sinLetra.includes(' ')) añadir(sinLetra);

  // Plural del cliente -> singular del catálogo. Es la alternativa que más
  // veces salva la búsqueda en artículos corrientes de papelería: "papeleras
  // rejilla" devuelve CERO y "papelera rejilla" devuelve las doce papeleras
  // reales; igual con "pistolas silicona".
  añadir(words.map(singularize).join(' '));

  // Masculino/femenino, por el mismo motivo que el singular: no basta con
  // tolerarlo al puntuar después, hay que PEDIRLE a WordPress la otra forma.
  // "mochila negro" no aparece en ningún título del catálogo (están como
  // "MOCHILA ... NEGRA"), así que esa búsqueda vuelve casi vacía por mucho que
  // luego sepamos que negro y negra son lo mismo.
  añadir(words.map((w) => otroGenero(w) || w).join(' '));

  // Referencias tipo "603XL" -> "603 XL" (ver splitAlfaNum): hay productos
  // catalogados de una forma y otros de la otra, así que se busca en las dos.
  añadir(words.map(splitAlfaNum).join(' '));

  // Compuestos pegados en el catálogo (SACAGRAPAS, AFILALAPICES, BORRATINTA)
  // que el cliente escribe con espacio. Solo tiene sentido con dos palabras:
  // pegar una frase larga entera ("papelerasrejillametal") no encuentra nunca
  // nada y solo gasta una petición.
  if (words.length === 2) añadir(words.join(''));

  return terminos;
}

// Puntuación que tendría un producto cuyo nombre contiene TODAS las palabras
// que escribió el cliente como palabras completas: el techo de scoreProducts.
// Sirve para saber si ya hemos encontrado lo que buscaba y podemos parar.
function scoreMaximo(words) {
  return words.reduce((acc, w) => acc + 2 * pesoDePalabra(w), 0);
}

async function buscarConTerminos(terminos, words, fetchLimit) {
  const respuestas = await Promise.all(terminos.map((t) => rawProductSearch(t, fetchLimit)));
  const fallo = respuestas.some((r) => r.fallo);
  const listas = respuestas.map((r) => r.items);
  // Se juntan del término MÁS afinado al menos afinado (o sea, al revés de como
  // se generaron): cuando dos productos empatan en puntuación, el orden final
  // lo decide quién entró antes, y ahí interesa que mande la variante concreta
  // y no la frase literal del cliente. Comprobado en real con "603XL": los
  // originales y los compatibles puntúan exactamente igual, y dejando ganar a
  // la frase literal las seis plazas se las llevaban los originales de 18-88 €,
  // dejando fuera los compatibles de 4,56 € que era lo que quería el cliente.
  return { scored: scoreProducts(dedupeById([...listas].reverse()), words), fallo };
}

async function buscarEnCatalogo(query, limit = 3) {
  const aliasAprendidos = await getAliasAprendidos();
  const words = quitarColorRedundante(applySynonyms(sanitizeWords(applyPhraseAlias(query, aliasAprendidos))));
  if (words.length === 0) return { productos: [], fallo: false };

  // La consulta ya normalizada es la clave de caché: dos clientes que preguntan
  // lo mismo con otras palabras ("¿tenéis cartulina fucsia?" / "cartulina
  // fucsia") comparten resultado.
  const cacheKey = `${words.join(' ')}|${limit}`;
  const cacheado = await store.getCachedSearch(cacheKey);
  if (cacheado) return { productos: cacheado, fallo: false };

  const fetchLimit = Math.max(limit, FETCH_LIMIT_INTERNO);
  const terminos = construirTerminos(words, query).slice(0, MAX_TERMINOS_BUSQUEDA);

  // Las variantes de cada oleada se lanzan EN PARALELO: hechas una tras otra
  // sumaban sus tiempos (~3,4 s cada una contra el servidor real, hasta 10 s en
  // total), lo que se acercaba peligrosamente al límite de tiempo de la
  // función. En paralelo, el total es el de la más lenta.
  //
  // Pero tampoco se lanzan TODAS a la vez: cada búsqueda de WordPress es una
  // consulta pesada, y disparar cinco o seis en paralelo (más la de ofertas y
  // la de categorías) satura ofipapel.net — comprobado en real, empezaban a
  // agotarse los tiempos de espera unas búsquedas a otras y el bot se quedaba
  // sin datos de catálogo, contestando el genérico de "pásate por la tienda"
  // aunque el producto existiera. Por eso van en dos oleadas: si la primera ya
  // encuentra el producto exacto, la segunda no llega a lanzarse.
  // El SKU va EN PARALELO con la primera oleada, no antes: es una consulta
  // exacta y barata, y así no le suma ni un milisegundo al camino de siempre.
  const referencias = referenciasLiterales(query).slice(0, MAX_SKU_CONSULTAS);
  const [primera, productosPorSku] = await Promise.all([
    buscarConTerminos(terminos.slice(0, TERMINOS_PRIMERA_OLEADA), words, fetchLimit),
    referencias.length > 0 ? buscarPorSku(referencias) : Promise.resolve([]),
  ]);

  // Delante de todo lo demás, y por el camino normal (de ahí que se metan en
  // `scored` en vez de pegarse al final): así se llevan su etiqueta de oferta
  // por cantidad y su orden como cualquier otro producto.
  let scored = dedupeScored([
    ...productosPorSku.map((p) => ({ p, score: SCORE_SKU_EXACTO })),
    ...primera.scored,
  ]);
  let fallo = primera.fallo;

  const resueltoDeSobra =
    scored.length >= limit && scored.some((x) => x.score >= scoreMaximo(words));
  if (!resueltoDeSobra && terminos.length > TERMINOS_PRIMERA_OLEADA) {
    const segunda = await buscarConTerminos(terminos.slice(TERMINOS_PRIMERA_OLEADA), words, fetchLimit);
    scored = dedupeScored([...scored, ...segunda.scored]);
    fallo = fallo || segunda.fallo;
  }

  // Último recurso: palabra a palabra. Solo con las dos palabras de más peso
  // (las referencias primero), no con todas — buscar cada palabra de una frase
  // larga era precisamente lo que más carga metía justo cuando el servidor ya
  // iba mal.
  //
  // Y EN SINGULAR. Aquí estaba el agujero: todas las alternativas de arriba
  // prueban el singular de la FRASE, pero este último recurso buscaba las
  // palabras tal cual las escribió el cliente. Como el catálogo está casi
  // entero en singular ("MAQUINA ETIQUETADORA ..."), un plural se quedaba sin
  // nada: comprobado contra el catálogo real, "etiquetadoras de precios" no
  // devolvía ni un producto y "etiquetadora de precios" devolvía once. El
  // cliente preguntó en plural, que es como se pregunta, y se le contestó que
  // no teníamos (1/10/2026).
  //
  // Se sustituye, no se añade: WordPress busca por trozo de palabra, así que el
  // singular encuentra también los productos que en el catálogo están en plural
  // ("cinta" encuentra "CINTAS"). Y así no cuesta ni una petición más, que es
  // lo que importa cuando se llega hasta aquí con la web ya cargada.
  if (scored.length === 0 && words.length > 1) {
    const clave = [...new Set(
      [...words]
        .sort((a, b) => pesoDePalabra(b) - pesoDePalabra(a))
        .slice(0, 2)
        .map((w) => singularize(w) || w)
    )];
    const ultima = await buscarConTerminos(clave, words, fetchLimit);
    scored = ultima.scored;
    fallo = fallo || ultima.fallo;
  }

  scored = descartarRuido(scored);

  // Se comprueba la oferta por cantidad de unos cuantos finalistas (no de todos
  // los candidatos, que sería muchísimo más pesado) y con ese dato se afina el
  // orden definitivo antes de recortar a lo que se va a mostrar.
  const preseleccion = ordenarPorRelevancia(scored, new Set()).slice(0, Math.max(limit * 2, 8));
  const idsConOferta = await fetchOfertaFlags(preseleccion.map((x) => x.p.id));
  const finalistas = ordenarPorRelevancia(preseleccion, idsConOferta).slice(0, limit);

  const resultado = finalistas.map(({ p }) => ({
    nombre: p.name,
    sku: p.sku || null,
    precio: p.price ? `${Number(p.price).toFixed(2)}€` : null,
    disponible: p.stock_status === 'instock',
    ofertaPorCantidad: idsConOferta.has(p.id),
    url: p.permalink,
  }));

  // Solo se guarda en caché lo que salió de una búsqueda COMPLETA. Si alguna
  // consulta falló, lo que tenemos son las sobras de las que sí respondieron, y
  // cachearlas serviría ese resultado cojo a todo el mundo durante una hora.
  //
  // El vacío NO se cachea, y eso sigue siendo a propósito: en cuanto se le
  // enseñe algo que lo arregle (una nota, un alias), debe funcionar ya.
  //
  // Antes, además, cuando la búsqueda volvía vacía se apuntaba la frase del
  // cliente —ya troceada y normalizada— para revisarla en el panel. Se quitó el
  // 23/9/2026: lo que aparecía en esa lista eran trozos de frase inconexos que
  // casi nunca se parecían a la pregunta, así que no había forma de saber qué
  // enseñarle. De paso, una escritura menos a Upstash cada vez que una búsqueda
  // no encuentra nada. Lo que se enseña ahora son notas (whatsapp-notas.js).
  if (resultado.length > 0 && !fallo) {
    await store.setCachedSearch(cacheKey, resultado);
  }

  return { productos: resultado, fallo };
}

// Compatibilidad: quien solo quiere los productos y no le importa por qué no
// hay ninguno (p. ej. una búsqueda de apoyo) sigue llamando a searchProducts.
async function searchProducts(query, limit = 3) {
  return (await buscarEnCatalogo(query, limit)).productos;
}

// Pedido concreto por número/id. WooCommerce devuelve 404 para un id que no existe
// (wcRequest ya lo convierte en null), así que null significa "no existe ese pedido".
async function getOrder(orderId) {
  return wcRequest(`/orders/${encodeURIComponent(orderId)}`);
}

// El pedido Y el motivo, para el único sitio donde la diferencia se le dice al
// cliente: `{ order, motivo }` con motivo 'ok', 'no-existe' o 'no-se-pudo'.
// Decirle «no existe» a quien tiene el pedido delante es peor que decirle que
// ahora mismo no se puede comprobar.
// CUANDO LA WEB NO CONTESTA, SE LE PREGUNTA OTRA VEZ (16/11/2026).
//
// Conversación real de esa madrugada:
//
//   cliente: «685025»
//   bot:     «Ahora mismo no puedo comprobar tu pedido: nuestra web no me
//             contesta...»
//   cliente: «685025»          (35 segundos después)
//   bot:     «Para confirmar que el pedido es tuyo, dime el nombre...»
//
// El mismo número, la misma web, dos respuestas distintas. La primera consulta
// se pasó de los 6 segundos y la segunda contestó sin problema: un tropezón de
// la web, no un pedido que no estuviera. Pero el cliente ya había recibido un
// «no puedo comprobarlo» — y, encima, tuvo que escribir el número dos veces.
//
// Un reintento lo tapa. Se hace SOLO aquí (no en `wcRequest`, que la usan
// veintitantos sitios, muchos dentro del turno con la IA y el catálogo, donde
// duplicar la espera sí se nota): esta consulta es un camino corto —sin IA y
// sin búsqueda de productos— así que caben holgadamente dos intentos.
//
// Y NUNCA se reintenta un 404: ahí la web ha contestado perfectamente, y lo que
// ha dicho es que ese pedido no está. Preguntárselo otra vez no cambia nada y
// retrasa la respuesta.
const ESPERA_ANTES_DE_REINTENTAR_MS = 300;

async function getOrderConMotivo(orderId) {
  const ruta = `/orders/${encodeURIComponent(orderId)}`;
  let { data, motivo } = await wcRequestDetallado(ruta);

  if (motivo === MOTIVO.NO_SE_PUDO && isConfigured()) {
    console.error(`WooCommerce no contestó por el pedido ${orderId}; se reintenta una vez.`);
    await new Promise((r) => setTimeout(r, ESPERA_ANTES_DE_REINTENTAR_MS));
    ({ data, motivo } = await wcRequestDetallado(ruta));
  }

  return { order: data, motivo };
}

// URL pública de la página de una categoría en la web (comprobado contra la
// estructura real de ofipapel.net — no viene en la respuesta de la API).
function categoryUrl(slug) {
  return `https://ofipapel.net/categoria-producto/${slug}/`;
}

// LA BÚSQUEDA DE LA WEB, HECHA.
//
// «Una vez que entra la IA nunca acaba bien, se lía sola. Debería de haberle
// pasado el link del cartón pluma de nuestra web» (propietario, 2/11/2026,
// sobre la conversación en la que la IA se inventó tamaños y grosores de
// cartón pluma que nadie había visto).
//
// Y es la salida correcta: la web SÍ sabe qué medidas y colores hay, y los
// enseña todos con sus precios. Darle ese enlace no es mandarle a buscar —eso
// sigue prohibido—: es entregarle la búsqueda ya hecha.
//
// El formato es el que usa el buscador de ofipapel.net (`dgwt_wcas`), tal cual
// lo pasó el propietario.
// Palabras que son el ENVASE y no el artículo. Van fuera del enlace: lo que el
// cliente quiere ver al pulsarlo es el bloc, no las cajas del catálogo.
const ENVASE_EN_ENLACE = new Set([
  'caja', 'cajas', 'cajita', 'cajitas', 'pack', 'packs', 'paquete', 'paquetes',
  'unidad', 'unidades', 'blister', 'bote', 'botes', 'lote', 'lotes',
]);

function urlDeBusqueda(texto) {
  // EL ENLACE LLEVA LO QUE BUSCA, NO EL MENSAJE ENTERO.
  //
  // El 6/11/2026 se le mandó a un cliente un enlace con sus 24 palabras dentro
  // («?s=vuestro+carton+pluma+pegar+encima+papel+fotografico+es+ademas+…»).
  // Al abrirlo no salía nada, y encima ocupaba media pantalla del móvil.
  //
  // Se usa el mismo núcleo con el que se busca en el catálogo, así que el
  // enlace enseña exactamente lo que el bot miró.
  // Y LA MEDIDA NO SE PIERDE (14/11/2026).
  //
  // «una caja de bloc de nota blanca A7 para el bar Bojangles Los Cristianos»
  // daba «?s=caja+bloc»: el envase delante y el A7 —que es lo que distingue un
  // bloc de otro— fuera. El enlace enseñaba blocs de cualquier tamaño.
  //
  // Se quita el envase, y si entre lo que queda hay una medida o referencia
  // (una palabra con dígitos: «A7», «305XL», «80gr») se añade al término: es
  // lo que de verdad acota la búsqueda.
  const palabras = sanitizeWords(texto).filter((w) => !ENVASE_EN_ENLACE.has(w));
  if (palabras.length === 0) return null;
  let limpio = palabras.length > 6
    ? (paresDePalabras(palabras)[0] || palabras.slice(0, 2).join(' '))
    : palabras.join(' ');
  const medida = palabras.find((w) => /\d/.test(w));
  if (medida && !limpio.split(' ').includes(medida)) limpio = `${limpio} ${medida}`;
  if (!limpio) return null;
  const params = new URLSearchParams({ s: limpio, post_type: 'product', dgwt_wcas: '1' });
  return `https://ofipapel.net/?${params.toString()}`;
}

// EL ENLACE SE HACE CON PALABRAS QUE EXISTEN EN EL CATÁLOGO (2/1/2027).
//
// Conversación real: «¿tienen agendas y calendarios para 2027 en su tienda de
// Los Cristianos?». El bot mandó
// `?s=agendas+calendarios+2027+tienda+cristianos` y al pulsarlo salía «No se
// encontraron resultados» — teniendo 62 agendas publicadas. Propietario: «se
// inventa los enlaces… tendría que buscar primero en la web antes de dar un
// enlace inventado».
//
// Medido contra ofipapel.net ese día, y la causa no era la que parecía:
//
//     agendas     → 0        agenda     → 62
//     calendarios → 0        calendario → 59
//     agenda calendario → 0
//
// El buscador de la web **no singulariza**: busca literalmente. Y exige que
// TODAS las palabras estén en el MISMO producto, así que pedir dos artículos a
// la vez da cero aunque haya de los dos. Limpiar palabras de relleno (como se
// hizo en noviembre y diciembre) no arregla ninguna de las dos cosas.
//
// La regla, no la lista: el enlace se construye con las palabras que de verdad
// aparecen en el nombre de UN producto que la búsqueda ya devolvió. Si la API
// encontró «AGENDA ANUAL 2027…», entonces «agenda» existe en el catálogo y el
// buscador la va a encontrar; «agendas», «2027» y «cristianos» no están en ese
// nombre y se quedan fuera solas, sin lista de palabras prohibidas que
// mantener. Y al salir todas del mismo producto, nunca se combinan dos
// palabras que no conviven.
function sinTildes(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// ¿Son la misma palabra con otro número o género? El buscador de la web no lo
// sabe, así que hay que saberlo aquí. Por prefijo y no por reglas de plural:
// «lápices» no se convierte en «lápiz» quitando una «s».
function mismaRaiz(a, b) {
  const x = sinTildes(a);
  const y = sinTildes(b);
  if (x === y) return true;
  if (x.length < 4 || y.length < 4) return false;
  if (Math.abs(x.length - y.length) > 3) return false;
  return x.slice(0, 4) === y.slice(0, 4);
}

function terminoQueExisteEnElCatalogo(texto, productos) {
  const pedidas = sanitizeWords(texto).filter((w) => !ENVASE_EN_ENLACE.has(w));
  if (!pedidas.length || !Array.isArray(productos) || !productos.length) return null;

  let mejor = null;
  for (const p of productos) {
    const enElNombre = sinTildes(p && p.nombre).split(/[^a-z0-9]+/).filter(Boolean);
    const comunes = [];
    for (const pedida of pedidas) {
      const igual = enElNombre.find((n) => mismaRaiz(n, pedida));
      if (igual && !comunes.includes(igual)) comunes.push(igual);
    }
    if (comunes.length && (!mejor || comunes.length > mejor.length)) mejor = comunes;
  }
  // Cuatro palabras como mucho: cada una que se añade es una condición más que
  // el producto tiene que cumplir, y el buscador las exige todas.
  return mejor ? mejor.slice(0, 4).join(' ') : null;
}

/**
 * El enlace que se le manda al cliente, con la garantía de que lleva a algo.
 * Por orden: lo que existe en los productos encontrados; si no hay productos,
 * la familia de productos (idea del propietario, 2/1/2027: «debería darle el
 * link de la familia de productos»); y si tampoco, ninguno — un enlace a una
 * página vacía es peor que no mandar nada, porque el cliente concluye que no
 * lo tenemos.
 */
function enlaceQueLlevaAAlgo(texto, productos, categorias) {
  const termino = terminoQueExisteEnElCatalogo(texto, productos);
  if (termino) {
    const params = new URLSearchParams({ s: termino, post_type: 'product', dgwt_wcas: '1' });
    return `https://ofipapel.net/?${params.toString()}`;
  }
  const familia = Array.isArray(categorias) ? categorias.find((c) => c && c.url) : null;
  return familia ? familia.url : null;
}

// Busca categorías de producto por texto libre — útil cuando una búsqueda genérica
// ("grapadoras") tiene demasiados artículos distintos como para adivinar cuál
// quiere el cliente, y es mejor preguntar por el tipo (Tenaza, Eléctricas...) y
// enlazar directamente a esa categoría en vez de a un producto suelto.
async function searchCategories(query, limit = 8) {
  const cleanQuery = sanitizeQuery(query);
  if (!cleanQuery) return [];

  const params = new URLSearchParams({ search: cleanQuery, per_page: String(limit) });
  const categorias = await wcRequest(`/products/categories?${params.toString()}`);
  if (!Array.isArray(categorias)) return [];
  return categorias
    .filter((c) => c.count > 0)
    .map((c) => ({
      nombre: c.name,
      cantidadProductos: c.count,
      esSubcategoria: Boolean(c.parent),
      url: categoryUrl(c.slug),
    }));
}

// Compara el teléfono del pedido con el número de WhatsApp desde el que escriben.
// Se comparan solo los últimos 9 dígitos (formato de móvil/fijo español), para no
// depender de que ambos lleven o no el prefijo +34.
function normalizePhone(phone) {
  return (phone || '').replace(/\D/g, '').slice(-9);
}

function phoneMatches(order, whatsappFrom) {
  const orderPhone = normalizePhone(order?.billing?.phone);
  return Boolean(orderPhone) && orderPhone === normalizePhone(whatsappFrom);
}

// Segunda comprobación (cuando el teléfono no coincide): nombre comercial o nombre
// y apellidos con los que se hizo el pedido, en comparación laxa (sin acentos/
// mayúsculas, coincidencia parcial en cualquier dirección).
function normalizeNombre(s) {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Palabras que, ellas solas, no identifican a nadie.
//
// La forma jurídica es el caso evidente: media Canarias es «SL». Pero con la
// regla de abajo —basta UNA palabra del nombre— hay más: decir «restaurante» o
// «tenerife» no dice quién eres, y son justo las palabras que alguien soltaría
// al azar. Las de menos de 4 letras ya quedan fuera por longitud («bar», «el»).
const NO_IDENTIFICA = new Set([
  // forma jurídica
  'slu', 'sau', 'sll', 'srl', 'scp', 'ltd', 'inc',
  'sociedad', 'limitada', 'cooperativa', 'comunidad', 'bienes',
  // el oficio
  'restaurante', 'cafeteria', 'cafe', 'pizzeria', 'hotel', 'hostal', 'kiosco',
  'panaderia', 'pasteleria', 'farmacia', 'peluqueria', 'supermercado', 'super',
  'tienda', 'taller', 'clinica', 'colegio', 'escuela', 'academia', 'guarderia',
  'asesoria', 'gestoria', 'despacho', 'oficina', 'centro', 'grupo', 'comercial',
  'servicios', 'suministros', 'distribuciones', 'construcciones', 'hermanos',
  // dónde está
  'canarias', 'tenerife', 'gomera', 'palma', 'palmas', 'hierro', 'lanzarote',
  'fuerteventura', 'laguna', 'cruz', 'santa', 'puerto', 'playa', 'isla', 'islas',
]);

function nombreCoincide(input, order) {
  const normInput = normalizeNombre(input);
  if (!normInput) return false;
  const candidatos = [
    order?.billing?.company,
    `${order?.billing?.first_name || ''} ${order?.billing?.last_name || ''}`,
  ]
    .map(normalizeNombre)
    .filter(Boolean);
  // El cliente dice el nombre ENTERO (puede ir dentro de una frase): es la
  // comprobación más fuerte y pasa directa.
  //
  // Lo que había aquí también y se ha quitado: `c.includes(normInput)`, o sea
  // que valía CUALQUIER trozo del nombre del pedido. Con «RESTAURANTE EL BOTE
  // SL» verificaban «restaurante», «el», «sl»... palabras que no dicen quién
  // eres. Se vio al escribir las pruebas del 16/11/2026, y era el agujero de
  // verdad: lo sustituye la regla de abajo, que mira palabras enteras y exige
  // que la palabra identifique.
  if (candidatos.some((c) => normInput.includes(c))) return true;

  // EL NOMBRE PUEDE VENIR DENTRO DE UNA FRASE (16/11/2026).
  //
  // Comparar la cadena entera solo funciona si el cliente escribe el nombre y
  // nada más. Visto en real:
  //
  //   cliente: «684824 donataco,...quiero saber cuando entregan mi Pedido»
  //   bot:     «Para confirmar que el pedido es tuyo, dime el nombre
  //             comercial o el nombre y apellidos con los que se hizo.»
  //   cliente: «Te lo acabo de decir»
  //
  // Y tenía toda la razón: el pedido es de «DONATACO SLU» y ahí ponía
  // «donataco». Pero la coma y el resto de la frase rompen el `includes`, así
  // que el bot le pidió el dato que acababa de darle — y de ahí en adelante la
  // conversación se torció entera.
  //
  // Se comparan PALABRAS, y basta con UNA que identifique de verdad (4 letras o
  // más y que no sea de las que no dicen nada: ver NO_IDENTIFICA).
  //
  // ESCRIBIR DE MÁS NO PUEDE SALIR PEOR QUE ESCRIBIR DE MENOS (16/11/2026).
  //
  // La primera versión exigía TODAS las palabras, y con eso la regla se
  // contradecía a sí misma. Con un pedido a nombre de «László Bogár»:
  //
  //   «bogar»         → valía      (lo deja pasar el `includes` de arriba)
  //   «Laszno bogar»  → NO valía   (el nombre entero, con una letra cambiada)
  //
  // Visto en real esa madrugada: el cliente escribió su nombre completo, con
  // una errata, y se quedó sin su pedido — cuando decir solo el apellido le
  // habría servido. Es la misma forma del fallo de las referencias («TN247»
  // buscaba mejor que «TN-247»): cuanto mejor lo haces, peor te va.
  //
  // Así que la comprobación es la que ya había de hecho —una palabra suya— pero
  // aplicada igual siempre, en vez de depender de si la frase encaja entera
  // como subcadena. Decisión del propietario, 16/11/2026.
  const palabrasDelMensaje = new Set(normInput.split(' '));
  return candidatos.some((c) => {
    const propias = c.split(' ').filter((w) => w.length >= 4 && !NO_IDENTIFICA.has(w));
    return propias.some((w) => palabrasDelMensaje.has(w));
  });
}

const ESTADO_TRADUCIDO = {
  pending: 'pendiente de pago',
  'on-hold': 'en espera',
  completed: 'completado',
  cancelled: 'cancelado',
  refunded: 'reembolsado',
  failed: 'con el pago fallido',
  'checkout-draft': 'sin finalizar',
  'cancel-request': 'con una solicitud de cancelación en trámite',
};

// "processing" NO significa siempre "pagado" — con contra reembolso, por ejemplo,
// el pedido está en preparación pero no se paga hasta la entrega. Se decide con el
// dato real de pago (date_paid), no solo con el nombre del estado. "extra" es una
// frase aparte (después del total) para no romper la construcción "está X, por un
// total de Y" a media frase.
// LAS FORMAS DE PAGO EN LAS QUE EL CLIENTE PAGA POR ADELANTADO.
//
// Solo con una de estas tiene sentido decirle que falta el pago: una
// transferencia que todavía no ha llegado, por ejemplo.
//
// Con cualquier otra NO se nombra el pago. Buena parte de los clientes de
// Ofipapel son de crédito ("Pago Habitual Según Condiciones Pactadas") y a un
// cliente de crédito no se le dice JAMÁS que su pago está pendiente de
// confirmar: paga según lo pactado, no debe nada, y dar a entender lo contrario
// ofende (decisión del propietario, 25/10/2026, sobre un pedido real).
//
// Por eso la lista dice de quién SÍ se habla, y no de quién no: una pasarela
// nueva o con un nombre que no conocemos cae del lado callado, que siempre es
// cierto, en vez de heredar la frase del pago pendiente.
const PAGO_POR_ADELANTADO = new Set([
  'bacs', // transferencia bancaria
  'cheque', // pago con cheque
  'redsys', 'redsys_insite', 'servired',
  'paypal', 'ppcp-gateway', 'ppec_paypal',
  'stripe', 'stripe_cc', 'woocommerce_payments',
]);

function pagoPorAdelantado(order) {
  return PAGO_POR_ADELANTADO.has(String(order.payment_method || '').trim().toLowerCase());
}

function fraseProcessing(order) {
  if (order.date_paid) return { estado: 'pagado y en preparación', extra: '' };
  if (order.payment_method === 'cod') {
    return { estado: 'en preparación', extra: ' Ha elegido pago contra reembolso, así que se paga al recibirlo.' };
  }
  if (pagoPorAdelantado(order)) {
    return { estado: 'en preparación, pendiente de confirmar el pago', extra: '' };
  }
  return { estado: 'en preparación', extra: '' };
}

// El sistema de gestión de las tiendas NO avisa a la web en cuanto se factura o
// envía un pedido (hace falta un cambio manual) — así que "en preparación" en la
// web puede ir por detrás de la realidad. Se avisa de eso solo en ese estado
// concreto (el resto de estados sí son fiables: completado, cancelado, etc.).
const AVISO_POSIBLE_DESACTUALIZACION =
  ' Ten en cuenta que si ya se ha facturado o enviado, ese cambio puede tardar en reflejarse aquí — para el dato exacto al momento, escribe a pedidos@ofipapelsl.com o llama al 922 753 520 (extensión 2).';


// Lo mismo en inglés. Este texto NO se puede dejar en manos de la IA: se
// construye con datos reales del pedido (número, fecha, importe, estado), y
// esos no se traducen "a ojo" — se generan aquí o no se generan.
const ESTADO_TRADUCIDO_EN = {
  pending: 'pending payment',
  'on-hold': 'on hold',
  completed: 'completed',
  cancelled: 'cancelled',
  refunded: 'refunded',
  failed: 'with a failed payment',
  'checkout-draft': 'unfinished',
  'cancel-request': 'with a cancellation request in progress',
};

function fraseProcessingEn(order) {
  if (order.date_paid) return { estado: 'paid and being prepared', extra: '' };
  if (order.payment_method === 'cod') {
    return { estado: 'being prepared', extra: ' You chose cash on delivery, so you pay when it arrives.' };
  }
  if (pagoPorAdelantado(order)) {
    return { estado: 'being prepared, pending payment confirmation', extra: '' };
  }
  return { estado: 'being prepared', extra: '' };
}

const AVISO_POSIBLE_DESACTUALIZACION_EN =
  ' Bear in mind that if it has already been invoiced or dispatched, that change can take a while to show up here — for the exact status right now, email pedidos@ofipapelsl.com or call 922 753 520 (ext. 2).';

// El estado real del pedido, listo para mandar por WhatsApp, en el idioma del
// cliente. Un cliente inglés recibía esto en español: era el segundo texto fijo
// que rompía la promesa de "We also speak English" (visto en real, 10/9/2026).
function formatOrderStatus(order, idioma = 'es') {
  if (idioma === 'en') return formatOrderStatusEn(order);
  return formatOrderStatusEs(order);
}

function formatOrderStatusEn(order) {
  const esProcessing = order.status === 'processing';
  const { estado, extra } = esProcessing
    ? fraseProcessingEn(order)
    : { estado: ESTADO_TRADUCIDO_EN[order.status] || order.status, extra: '' };
  const fecha = order.date_created ? new Date(order.date_created).toLocaleDateString('en-GB') : null;
  const total = order.total ? `€${Number(order.total).toFixed(2)}` : null;
  let msg = `Your order #${order.id}`;
  if (fecha) msg += ` (${fecha})`;
  msg += ` is ${estado}`;
  if (total) msg += `, for a total of ${total}`;
  msg += '.';
  if (extra) msg += extra;
  if (esProcessing) msg += AVISO_POSIBLE_DESACTUALIZACION_EN;
  return msg;
}

function formatOrderStatusEs(order) {
  const esProcessing = order.status === 'processing';
  const { estado, extra } = esProcessing
    ? fraseProcessing(order)
    : { estado: ESTADO_TRADUCIDO[order.status] || order.status, extra: '' };
  const fecha = order.date_created ? new Date(order.date_created).toLocaleDateString('es-ES') : null;
  const total = order.total ? `${Number(order.total).toFixed(2)}€` : null;
  let msg = `Tu pedido #${order.id}`;
  if (fecha) msg += ` (del ${fecha})`;
  msg += ` está ${estado}`;
  if (total) msg += `, por un total de ${total}`;
  msg += '.';
  if (extra) msg += extra;
  if (esProcessing) msg += AVISO_POSIBLE_DESACTUALIZACION;
  return msg;
}

// LOS DATOS DEL PEDIDO, SIN DECIR EN QUÉ ESTADO ESTÁ.
//
// Número, fecha e importe sí los sabe WooCommerce con certeza y son suyos; el
// estado es lo único que va por detrás de la realidad. Cuando GeminisWin nos
// dice el estado de verdad (ver gestion-pedidos.js), se usa este encabezado y
// la frase del estado la pone él.
function encabezadoDelPedido(order, idioma = 'es') {
  const fecha = order.date_created
    ? new Date(order.date_created).toLocaleDateString(idioma === 'en' ? 'en-GB' : 'es-ES')
    : null;
  const total = order.total ? Number(order.total).toFixed(2) : null;

  if (idioma === 'en') {
    let msg = `Your order #${order.id}`;
    if (fecha) msg += ` (${fecha})`;
    if (total) msg += `, for a total of €${total}`;
    return `${msg}.`;
  }

  let msg = `Tu pedido #${order.id}`;
  if (fecha) msg += ` (del ${fecha})`;
  if (total) msg += `, por un total de ${total}€`;
  return `${msg}.`;
}

// "spamorder" es un estado interno (pedidos marcados como spam/fraude por un
// plugin) — si un pedido real cae ahí por error, mejor que lo revise una persona
// en vez de que el bot le diga al cliente que su pedido está marcado como spam.
function isSpamOrder(order) {
  return order?.status === 'spamorder';
}

module.exports = {
  // Las palabras con contenido de un mensaje (sin muletillas ni acentos). La
  // usa whatsapp-respuesta-catalogo.js para comprobar que un resultado tiene
  // algo que ver con lo que se pidió.
  sanitizeWords,
  referenciasLiterales,
  isConfigured,
  searchProducts,
  buscarEnCatalogo,
  usarTiemposLargos,
  searchCategories,
  getOrder,
  getOrderConMotivo,
  MOTIVO,
  urlDeBusqueda,
  enlaceQueLlevaAAlgo,
  terminoQueExisteEnElCatalogo,
  phoneMatches,
  nombreCoincide,
  formatOrderStatus,
  encabezadoDelPedido,
  isSpamOrder,
};
