// PEDIR EL TAMBOR Y QUE TE CONTESTEN CON LOS TÓNERES.
//
//   node scripts/probar-consumible-que-pide.js
//
// Conversación real del 11/12/2026, 12:22. Un cliente escribió:
//
//   «buenos días, la impresora Brother MFC-L8390CDW nos está solicitando el
//    cambio de TAMBOR. ¿me podrían confirmar que disponen de los mismos e
//    indicarme en ese caso la referencia para realizar el pedido por la web?»
//
// y el bot le contestó con nueve tóneres: TN248BK, TN248C, TN248M, TN248VAL,
// TN248XLBK, TN248XLC, TN248XLM, TN248XLY, TN248Y. El dueño tuvo que meterse a
// mano dos minutos después a pedir perdón.
//
// El tambor (DR248CL) estaba en el índice, en la misma lista, y el código lo
// tiraba A PROPÓSITO, por este comentario:
//
//   «El tambor, el cinturón de arrastre y el recipiente de residuos también
//    salen en el índice, pero NADIE LOS PIDE POR WHATSAPP y alargan el mensaje
//    para nada.»
//
// Otra frase afirmada en un comentario que nadie comprobó, con el código
// obedeciéndola. Y el daño no fue solo contestar otra cosa: por ese filtro se le
// preguntó al catálogo por la familia TN248, cuando el tambor lo tenemos
// PUBLICADO — comprobado contra ofipapel.net ese mismo día, `?s=DR248` y
// `?s=DR248CL` devuelven «TAMBOR LASER Brother DR248CL Original» (SKU 137128) y
// «TAMBOR LASER Compatible Brother DR248CL» (SKU 137141). El cliente se podía
// haber ido con él y se fue con una lista de tóneres que no había pedido.
//
// Esta prueba mide el EFECTO —qué referencia sale en la respuesta— y no si una
// palabra encaja con un patrón. Su otra mitad es lo que NO puede cambiar: quien
// pregunta por el tóner sigue llevándose tóneres, y quien no nombra ningún
// consumible se lleva exactamente lo de siempre.
const path = require('path');
const consumibles = require(path.join(__dirname, '..', 'netlify/functions/whatsapp-consumibles.js'));

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

const MENSAJE_REAL =
  'buenos días , la impresora Brother MFC-L8390CDW nos está solicitando el cambio de tambor. ' +
  '¿me podrían confirmar que disponen de los mismos e indicarme en ese caso la referencia ' +
  'para realizar el pedido por la web?';

const impresoras = consumibles.buscarImpresoras(MENSAJE_REAL);

// ———————————————————————————————————————————————————————————————
console.log('\n=== El caso real: pide el tambor de una MFC-L8390CDW');

ok(impresoras.length === 1, `se reconoce la impresora (${impresoras.length})`);

const respuesta = consumibles.respuestaSinCatalogo(impresoras, MENSAJE_REAL) || '';
console.log(`\n      → ${respuesta}\n`);

ok(respuesta.includes('DR248CL'), 'la respuesta lleva el tambor DR248CL');
for (const toner of ['TN248BK', 'TN248C', 'TN248M', 'TN248VAL', 'TN248XLBK', 'TN248Y', 'TN249BK']) {
  ok(!respuesta.includes(toner), `la respuesta NO lleva el tóner ${toner}`);
}
ok(/tambor/i.test(respuesta), 'dice que eso es el tambor, no «estas referencias» a secas');

// Lo que de verdad decidió el desenlace: con qué se le pregunta al catálogo.
// Con TN248 el tambor no sale; con DR248 salen el original y el compatible.
ok(
  consumibles.consultaDeCatalogo(impresoras[0], MENSAJE_REAL) === 'DR248',
  'al catálogo se le pregunta por DR248, no por el tóner'
);

// ———————————————————————————————————————————————————————————————
console.log('\n=== Otras formas de pedir lo mismo, y los demás consumibles');

const laMisma = impresoras;
const pide = (frase) => consumibles.respuestaSinCatalogo(laMisma, frase) || '';

ok(pide('necesito el tambor').includes('DR248CL'), 'necesito el tambor');
ok(pide('me hace falta un tambor nuevo').includes('DR248CL'), 'un tambor nuevo');
ok(pide('¿tienen el DRUM de esta impresora?').includes('DR248CL'), 'drum, en inglés');
ok(pide('cambio de tambores').includes('DR248CL'), 'en plural');
ok(pide('el cinturón de arrastre').includes('BU229CL'), 'el cinturón de arrastre → BU229CL');
ok(pide('la correa').includes('BU229CL'), 'la correa → BU229CL');
ok(pide('el bote de residuos').includes('WT229CL'), 'el bote de residuos → WT229CL');
ok(!pide('el bote de residuos').includes('TN248'), 'el residual NO arrastra los tóneres');

// ———————————————————————————————————————————————————————————————
console.log('\n=== LO QUE NO PUEDE CAMBIAR');

// Quien pregunta por el tóner sigue llevándose el tóner, no el tambor.
const conToner = pide('¿qué tóner lleva esta impresora?');
ok(conToner.includes('TN248'), 'pide tóner → le salen tóneres');
ok(!conToner.includes('DR248CL'), 'pide tóner → NO le sale el tambor');
ok(!conToner.includes('BU229CL'), 'pide tóner → NO le sale el cinturón');

// Y quien no nombra ningún consumible se lleva exactamente lo de antes.
const sinTipo = pide('¿qué cartucho lleva mi Brother MFC-L8390CDW?');
ok(sinTipo.includes('TN248BK'), 'sin nombrar consumible → el de siempre');
// «TN-248» con guion, que es como lo escribe la web: el mapa de
// referencias-catalogo.json sigue mandando igual que antes.
ok(
  consumibles.consultaDeCatalogo(impresoras[0], '¿qué cartucho lleva?') === 'TN-248',
  'sin nombrar consumible → al catálogo se le pregunta lo de siempre (TN-248)'
);
ok(consumibles.tipoQuePide('¿qué cartucho lleva mi impresora?') === null, 'un «cartucho» a secas no es un tipo');
ok(consumibles.tipoQuePide('cuánto cuesta el papel a4') === null, 'una frase normal no nombra consumible');

// Una impresora de tinta no tiene tambor: decirlo es lo único honesto. Lo que
// NO puede hacer es contestarle con la tinta, que es el fallo que se arregla.
const deTinta = consumibles.buscarImpresoras('tengo una Epson XP-4200');
if (deTinta.length > 0) {
  const sinTambor = consumibles.respuestaSinCatalogo(deTinta, 'necesito el tambor') || '';
  console.log(`\n      → ${sinTambor}\n`);
  ok(/no me consta/i.test(sinTambor), 'pide tambor a una de tinta → lo dice, no se lo inventa');
  ok(
    consumibles.consultaDeCatalogo(deTinta[0], 'necesito el tambor') === null,
    'y no se busca el catálogo por la tinta «ya que estamos»'
  );
} else {
  ok(false, 'no se encontró la Epson XP-4200 para probar el caso sin tambor');
}

console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);

process.exit(fallos === 0 ? 0 : 1);
