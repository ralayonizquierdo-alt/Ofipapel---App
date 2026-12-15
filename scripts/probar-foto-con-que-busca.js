// «NUNCA LLEGA A NADA UNA IMAGEN».
//
//   node scripts/probar-foto-con-que-busca.js
//
// Palabras del propietario el 15/12/2026, que es quien ve el panel a diario, y
// no era una queja: era un dato. Medido ese día, la consulta con la que el bot
// busca en el catálogo a partir de una foto salía así:
//
//   caja de un pack gaming  → 26 palabras
//   etiqueta de un tóner    → 20 palabras
//   caja de fundas          → 17 palabras
//   una silla, sin texto    →  4 palabras   ← la única que buscaba bien
//
// La culpa era de una línea de `textoParaBuscar`, cuyo propio comentario decía
// «la referencia primero: es con diferencia el mejor término de búsqueda». La
// idea era la correcta y estaba mal implementada: delante no iba la referencia,
// iba TODO el texto leído. Y en la caja de cualquier cosa hay marca, EAN,
// «MAX LOAD 150KG», «MADE IN CHINA» y la traducción al alemán.
//
// Con veinte palabras de ruido el catálogo no devuelve nada —o devuelve
// cualquier cosa—, salta la red que impide confirmar sin respaldo, y al cliente
// le llega «he visto la foto, pero no te puedo confirmar desde aquí». Que es
// exactamente lo que él describía.
//
// Esta prueba mide el EFECTO —con cuántas palabras y con cuáles se busca— y no
// si una función existe. Su otra mitad, que es la que de verdad vigila: la
// referencia NO se puede perder (es lo único valioso del rótulo y desde hoy se
// busca por SKU), una foto sin texto no puede cambiar, y una descripción vaga
// tiene que seguir tirando del texto impreso en vez de quedarse sin consulta.
const path = require('path');
const { textoParaBuscar } = require(path.join(__dirname, '..', 'netlify/functions/whatsapp-vision.js'));
const wc = require(path.join(__dirname, '..', 'netlify/functions/woocommerce-client.js'));

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

const palabras = (lectura, pie = '') => wc.sanitizeWords(textoParaBuscar(lectura, pie));

// Lecturas como las que devuelve whatsapp-vision ante fotos de verdad.
const PACK = {
  seVe: 'una caja de un pack de silla gaming con mesa',
  textoLeido:
    'GAMING PACK C-PACK289 SILLA RGB + MESA PRO1700 RGB ALTAVOCES BLUETOOTH 2.0 ' +
    'MAX LOAD 150KG MADE IN CHINA EAN 8435534512345 REF. C-PACK289',
};
const TONER = {
  seVe: 'una etiqueta de un cartucho de toner laser',
  textoLeido:
    'Brother TN-243/247 Toner Cartridge Cartouche de toner Tonerkartusche ' +
    'Cod.101012010 Made in Japan 1000 pages',
};
const FUNDAS = {
  seVe: 'una caja de fundas de plastico multitaladro folio',
  textoLeido: 'Esselte 623896 GB 100x Pocket Folders A4 Multi-punched 55 micron Polipropileno',
};
const SILLA = { seVe: 'una silla de oficina negra con ruedas', textoLeido: '' };

// ———————————————————————————————————————————————————————————————
console.log('\n=== Con cuántas palabras se busca');

for (const [nombre, lectura, pie, tope] of [
  ['la caja del pack gaming', PACK, '¿tenéis stock?', 12],
  ['la etiqueta del tóner', TONER, '', 12],
  ['la caja de fundas', FUNDAS, '', 10],
]) {
  const w = palabras(lectura, pie);
  console.log(`\n      ${nombre}: ${w.length} → ${w.join(' ')}\n`);
  ok(w.length <= tope, `${nombre}: ${w.length} palabras (tope ${tope})`);
}

// ———————————————————————————————————————————————————————————————
console.log('\n=== El ruido del rótulo se va');

const pack = palabras(PACK, '¿tenéis stock?');
for (const basura of ['made', 'china', 'ean', '8435534512345', 'load', '150kg', 'bluetooth']) {
  ok(!pack.includes(basura), `la caja del pack ya no busca por «${basura}»`);
}
const toner = palabras(TONER);
for (const basura of ['cartouche', 'tonerkartusche', 'japan', 'pages', '101012010']) {
  ok(!toner.includes(basura), `la etiqueta ya no busca por «${basura}»`);
}
const fundas = palabras(FUNDAS);
for (const basura of ['esselte', 'gb', '100x', 'micron', 'punched']) {
  ok(!fundas.includes(basura), `la caja de fundas ya no busca por «${basura}»`);
}

// ———————————————————————————————————————————————————————————————
console.log('\n=== LO QUE NO SE PUEDE PERDER');

// La referencia es lo único valioso del rótulo, y desde el 15/12 se busca
// además por SKU: si se cae aquí, se cae la foto entera.
ok(/c-?pack289/i.test(textoParaBuscar(PACK, '¿tenéis stock?')), 'la referencia C-PACK289 sigue en la consulta');
ok(/tn-?243/i.test(textoParaBuscar(TONER)), 'la referencia TN-243 sigue en la consulta');

// Lo que el artículo ES tiene que seguir ahí: es lo que hace que un «¿tenéis
// este?» con la foto de una silla encuentre sillas.
ok(pack.includes('silla') && pack.includes('gaming'), 'sigue sabiendo que es una silla gaming');
ok(fundas.includes('multitaladro'), 'sigue sabiendo que son fundas multitaladro');
ok(toner.includes('toner'), 'sigue sabiendo que es un tóner');

// Y el pie de foto, que es lo que pregunta el cliente.
ok(pack.includes('stock'), 'el pie de foto no se pierde');

// UNA ETIQUETA LIMPIA NO SE TOCA. Esto lo cazó probar-vision.js en el primer
// intento de este arreglo, y tenía razón: «HP 305XL» y «MATTIO, 80gr» son dos
// palabras de puro dato — marca y referencia—, justo lo que la foto aporta y el
// cliente no escribe. Tirarlas por «quitar el rótulo» era perder lo bueno.
const ETIQUETA = { seVe: 'cartucho de tinta negro', textoLeido: 'HP 305XL' };
const limpia = textoParaBuscar(ETIQUETA, '¿Tenéis este?');
ok(limpia.includes('HP 305XL'), 'una etiqueta corta entra tal cual: «HP 305XL»');
ok(limpia.indexOf('HP 305XL') < limpia.indexOf('cartucho'), 'y la referencia sigue yendo la primera');
ok(textoParaBuscar({ seVe: 'paquete de folios A4', textoLeido: 'MATTIO, 80gr' }).includes('MATTIO'),
  'la marca de una etiqueta corta no se pierde: «MATTIO»');

// Una foto sin texto impreso no puede cambiar ni una palabra.
const antes = ['silla', 'oficina', 'negra', 'ruedas'];
ok(JSON.stringify(palabras(SILLA)) === JSON.stringify(antes), 'una foto sin texto busca igual que antes');

// Y SI LA DESCRIPCIÓN VIENE VAGA, se vuelve al texto impreso: quedarse sin
// consulta es peor que buscar con ruido. Aquí el nombre del artículo SOLO está
// en el rótulo.
const VAGA = { seVe: 'una caja', textoLeido: 'FOLIOS A4 80 GRAMOS 500 HOJAS BLANCO' };
const vaga = palabras(VAGA);
console.log(`\n      descripción vaga: ${vaga.join(' ')}\n`);
ok(vaga.includes('folios') || vaga.includes('folio'), 'con descripción vaga se tira del texto impreso');

console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
