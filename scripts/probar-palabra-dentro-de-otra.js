// UNA PALABRA CLAVE SALTANDO DENTRO DE OTRA PALABRA.
//
//   node scripts/probar-palabra-dentro-de-otra.js
//
// Conversación real del 21/12/2026:
//
//   cliente: «Hola, hice un pedido CONTRAREEMBOLSO el pasado día 14, quedé en
//             avisar para decirles dónde es la entrega.»
//   bot:     «Tienes 14 días naturales desde la entrega para devolver un
//             producto…» (la política de devoluciones entera)
//
// El cliente quería dar la dirección de entrega y se llevó cómo devolver algo.
// Saltó la regla de devoluciones por su palabra clave «reembolso», que está
// DENTRO de «contrareembolso»: un método de pago disparando una política de
// devoluciones.
//
// Y no era un caso raro. La comparación era `incluye(palabra)` a secas, así que
// CUALQUIER palabra clave que sea el final de otra palabra más larga dispara su
// regla. Por eso el arreglo no es quitar «reembolso» de la lista —mañana sale
// otra—, sino exigir que la coincidencia EMPIECE donde empieza una palabra.
//
// La otra mitad de esta prueba es la que de verdad vigila: solo se pide el
// PRINCIPIO, nunca el final, porque media casa depende de que una clave encaje
// por el tronco («repartir» tiene que seguir saltando con «repartirán», ver el
// arreglo del 7/12). Si alguien añade la condición del final, esto se pone rojo.
const path = require('path');
const core = require(path.join(__dirname, '..', 'netlify/functions/whatsapp-agent-core.js'));

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

// `matchFaqRule` devuelve el TEXTO de la respuesta (una cadena), no un objeto.
const texto = (t) => String(core.matchFaqRule(t) || '');
const esDevoluciones = (t) => /d[ií]as naturales desde la entrega para devolver/i.test(texto(t));

// ———————————————————————————————————————————————————————————————
console.log('\n=== El caso real');

const REAL = 'Hola , hice un pedido contrareembolso el pasado día 14 , quedé en avisar para decirles dónde es la entrega .';
console.log(`\n      → ${texto(REAL).slice(0, 90) || '(ninguna regla fija: lo contesta la IA)'}\n`);
ok(!esDevoluciones(REAL), 'no le contesta la política de devoluciones');

for (const frase of [
  'pedido contrareembolso',
  'lo pagué contrareembolso',
  'quiero hacerlo contra-reembolso',
]) {
  ok(!esDevoluciones(frase), `«${frase}» no dispara devoluciones`);
}

// ———————————————————————————————————————————————————————————————
console.log('\n=== LO QUE NO PUEDE CAMBIAR');

// Quien de verdad pregunta por devoluciones las sigue teniendo.
for (const frase of [
  'quiero devolver un producto',
  'cómo hago una devolución',
  '¿me devolvéis el dinero? quiero el reembolso',
]) {
  ok(esDevoluciones(frase), `«${frase}» sigue dando devoluciones`);
}

// EL TRONCO. Esto es lo que se rompería si alguien exigiera también el final de
// la palabra, y es la mitad importante de esta prueba.
const envios = (t) => /env[ií]os a toda Canarias|reparto nunca es el mismo d[ií]a/i.test(texto(t));
for (const frase of [
  '¿cuándo me lo repartirán?',
  '¿me lo pueden repartir mañana?',
  '¿cuándo repartís por Santa Cruz?',
]) {
  ok(envios(frase), `el tronco sigue valiendo: «${frase}»`);
}

// Y una clave que empieza la frase (sin nada delante) tiene que seguir saltando.
ok(esDevoluciones('devolución de un pedido'), 'una clave al principio del mensaje salta igual');

console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
