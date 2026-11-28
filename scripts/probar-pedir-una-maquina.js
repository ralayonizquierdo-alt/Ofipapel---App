#!/usr/bin/env node
// LA MÁQUINA QUE HACE X, Y LO QUE EL CLIENTE CUENTA ALREDEDOR (28/11/2026).
//
//   node scripts/probar-pedir-una-maquina.js
//
// Conversación real. Vendemos seis etiquetadoras de precios, con su precio en
// la web:
//
//   cliente: «es para saber si tienen alguna etiquetadora de precios
//             es para poner por ejemplo 15€ poco más»
//   bot:     «sí tenemos etiquetadoras de precios. ¿buscas una manual
//             (la clásica de pistola) o…?»
//   cliente: «La mas barata jaja, es como le digo para poner el precio…»
//   bot:     «Las tenemos, pero ahora mismo NO VEO EL PRECIO EXACTO en mis
//             resultados. Lo mejor es que pases por la tienda…»
//
// Dos fallos encadenados, y los dos son de los de siempre:
//
//  1. «ETIQUETADORA» NO ERA UN ARTÍCULO. En el vocabulario estaba «etiqueta»,
//     que se busca como palabra entera, así que la máquina no abría la puerta
//     del catálogo ni se heredaba en el mensaje siguiente. No se tapa
//     añadiendo la palabra —mañana falta otra—: en español la herramienta se
//     nombra con -dor/-dora sobre lo que hace, y eso es una regla (la lista ya
//     traía grapadora, perforadora, plastificadora… metidas una a una).
//
//  2. LO QUE EL CLIENTE CUENTA ALREDEDOR HUNDÍA EL PARECIDO. De las seis
//     palabras que quedaban («etiquetadora poner ejemplo 15 poco mas») solo
//     UNA era el producto, así que `cuantoCuadra` daba 1/6 = 17 % y el
//     catálogo se callaba: contestaba la IA, que no tiene precios. Y «poner»
//     sale en 199 fichas de la web y «poco» en 203 (están en las
//     descripciones), así que tampoco acotaban la búsqueda: la arrastraban.
//
// Esta batería exige el EFECTO —que la respuesta la escriba el catálogo, con
// los precios— y no que las palabras encajen. Con su otra mitad: lo que NO se
// puede tirar de una búsqueda, que es el gramaje y la referencia.
const { sanitizeWords } = require('../netlify/functions/woocommerce-client');
const { nombraUnArticulo } = require('../netlify/functions/whatsapp-agent-config');
const { respuestaDeCatalogo } = require('../netlify/functions/whatsapp-respuesta-catalogo');
const { consultaDelHilo } = require('../netlify/functions/whatsapp-catalogo');

let fallos = 0;
const comprobar = (cond, t, extra) => {
  console.log(`  ${cond ? 'OK  ' : '✗ MAL'} ${t}${cond || !extra ? '' : `\n       ${extra}`}`);
  if (!cond) fallos += 1;
};

// Los seis productos son los que de verdad devuelve la web al buscar
// «etiquetadora», con su nombre tal cual.
const ETIQUETADORAS = [
  'MAQUINA ETIQUETADORA Apli 1-Linea 8-Caracteres',
  'MAQUINA ETIQUETADORA Apli 2-Linea 10-Caracteres',
  'MAQUINA ETIQUETADORA Open 1-Linea 6-Dgtos 26x12 6.26',
  'MAQUINA ETIQUETADORA 1-Linea 80-Caracteres METALICA PREMIUM',
].map((nombre, i) => ({
  nombre,
  precio: `${15 + i},90€`,
  url: `https://ofipapel.net/p/${i}`,
  disponible: true,
}));

const MENSAJE = 'Hola buenos días, es para saber si tienen alguna etiquetadora de precios '
  + 'es para para poner por ejemplo 15€ poco más';
const SEGUNDO = 'La mas barata jaja, es como le digo para poner el precio el símbolo del euro y ya, y si adhesivas.';

console.log('\n=== La etiquetadora que no era un artículo\n');

comprobar(nombraUnArticulo('etiquetadora de precios'),
  'una etiquetadora es un artículo');
comprobar(nombraUnArticulo(MENSAJE),
  'y el mensaje entero del cliente también lo nombra');

// La regla, no la palabra: estas tampoco están escritas en el vocabulario.
for (const palabra of ['rotuladora', 'etiquetadoras', 'pizarradora']) {
  comprobar(nombraUnArticulo(`necesito una ${palabra}`),
    `«${palabra}» sale de la regla -dor/-dora, no de la lista`);
}

console.log('\n--- y lo que NO puede convertirse en artículo\n');
for (const nada of ['necesito un ordenador', 'quiero hablar con el gestor', 'soy el comprador']) {
  comprobar(!nombraUnArticulo(nada),
    `«${nada}» no nombra ningún artículo`, nada);
}

console.log('\n=== Lo que el cliente cuenta alrededor\n');
{
  const palabras = sanitizeWords(MENSAJE);
  comprobar(palabras.length === 1 && palabras[0] === 'etiquetadora',
    'del mensaje entero solo se busca el producto', JSON.stringify(palabras));
  comprobar(!palabras.includes('15'),
    'y el 15€ es un importe, no una referencia', JSON.stringify(palabras));
}

console.log('\n--- pero una cifra que SÍ describe el producto no se toca\n');
for (const [consulta, debe] of [
  ['papel a4 80 gr', '80'],
  ['cartucho hp 305', '305'],
  ['sobres 15x20', '15x20'],
]) {
  const palabras = sanitizeWords(consulta);
  comprobar(palabras.some((p) => p === debe || p.includes(debe.replace(/x.*/, ''))),
    `«${consulta}» conserva su ${debe}`, JSON.stringify(palabras));
}

console.log('\n=== El efecto: contesta el catálogo, con los precios\n');
{
  const dicho = respuestaDeCatalogo(ETIQUETADORAS, { consulta: MENSAJE });
  comprobar(dicho !== null,
    'la respuesta la escribe el catálogo y no la IA');
  comprobar(dicho && dicho.includes('MAQUINA ETIQUETADORA Apli 1-Linea 8-Caracteres'),
    'con el nombre del producto');
  comprobar(dicho && /15,90€/.test(dicho),
    'y con su precio — que es justo lo que el bot dijo no ver', dicho);
  comprobar(dicho && /IGIC/.test(dicho),
    'diciendo que va sin IGIC');
}

console.log('\n=== Y el mensaje siguiente habla de lo mismo\n');
{
  const hilo = consultaDelHilo(SEGUNDO, [{ role: 'user', content: MENSAJE }]);
  comprobar(/etiquetadora/i.test(hilo),
    'la pregunta de seguimiento hereda el artículo del hilo', hilo);
  const palabras = sanitizeWords(SEGUNDO);
  comprobar(!palabras.includes('jaja') && !palabras.includes('barata'),
    'y ni la risa ni «la más barata» entran en la búsqueda', JSON.stringify(palabras));
}

console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
