#!/usr/bin/env node
// UN ENLACE QUE NO LLEVA A NINGÚN SITIO (10/12/2026).
//
//   node scripts/probar-enlaces-que-llevan-a-algo.js
//
// Conversación real. Un cliente quería fundas multitaladro folio y mandó dos
// fotos de la caja. El bot le dio TRES enlaces y los tres abrían una página
// vacía — comprobado contra ofipapel.net el mismo día:
//
//   ?s=esselte+623896          → 0 productos
//   ?s=papeles+tentro          → 0 productos   («tentro» es la errata del cliente)
//   ?s=esselte+gb+100x         → 0 productos   («GB» es el inglés de la caja)
//
// Y lo tenemos: «fundas multitaladro» devuelve 15, y el que pedía —FUNDA
// Multitaladro Fº Polip. EXTRA (Pvp.100u.), en stock— lo encontró el
// propietario a la primera. El cliente pulsó tres veces, no vio nada y se
// quedó pensando que no lo vendemos. Palabras del propietario: «me está
// haciendo quedar muy mal el bot».
//
// POR QUÉ PASÓ. `quitarEnlacesInventados` solo mira los enlaces de PRODUCTO
// porque su comentario daba por hecho que los de búsqueda «los ponen los
// textos fijos». Era falso, y la prueba está en el segundo enlace:
// `dgwt_webcas=1`. Esa errata NO EXISTE en ningún sitio de este repositorio
// —`urlDeBusqueda()` escribe `dgwt_wcas`—, así que esa dirección la compuso la
// IA a mano. Y a lo que escribe la IA no lo miraba nadie.
//
// Se mide el EFECTO —qué enlace sale— con su otra mitad, que aquí importa
// tanto como la primera: un enlace bueno no se puede tocar, porque quedarse
// sin enlace también deja al cliente sin ver lo que tenemos.
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const {
  arreglarEnlacesDeBusqueda,
  quitarEnlacesInventados,
  SPRAY_URL,
  SILLAS_URL,
} = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-config.js'));
const { urlDeBusqueda } = require(path.join(RAIZ, 'netlify/functions/woocommerce-client.js'));

let fallos = 0;
const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `  — ${extra}`}`);
  if (!cond) fallos += 1;
};

// Los tres de la conversación, tal cual salieron.
const VACIO_1 = 'https://ofipapel.net/?s=esselte+623896&post_type=product&dgwt_wcas=1';
const VACIO_2 = 'https://ofipapel.net/?s=papeles+tentro&post_type=product&dgwt_webcas=1';
const VACIO_3 = 'https://ofipapel.net/?s=esselte+gb+100x&post_type=product&dgwt_wcas=1';

// El que SÍ lleva a los 15 productos, construido como lo construye el código.
const BUENO = urlDeBusqueda('fundas multitaladro folio');

(async () => {
  console.log('\n=== Con productos: sale el enlace que el bot buscó de verdad\n');
  {
    const r = arreglarEnlacesDeBusqueda(
      `Mira aquí todas las opciones: ${VACIO_2}`,
      BUENO,
      [SPRAY_URL, SILLAS_URL],
    );
    ok(!r.texto.includes('papeles+tentro'),
      'la errata del cliente no viaja dentro del enlace', r.texto);
    ok(!r.texto.includes('dgwt_webcas'),
      'ni el parámetro que se inventó la IA', r.texto);
    ok(r.texto.includes(BUENO), 'y sale el bueno en su lugar', r.texto);
    ok(r.cambiados.length === 1, 'y queda apuntado para el registro');
  }

  console.log('\n--- los tres de la conversación, uno a uno\n');
  for (const malo of [VACIO_1, VACIO_2, VACIO_3]) {
    const r = arreglarEnlacesDeBusqueda(`Aquí puedes ver todas las opciones: ${malo}`, BUENO, []);
    const corto = malo.slice(malo.indexOf('?s='), malo.indexOf('&'));
    ok(!r.texto.includes(malo) && r.texto.includes(BUENO),
      `«${corto}» se sustituye`, r.texto);
  }

  console.log('\n=== SIN productos: no va NINGÚN enlace\n');
  // Es la mitad que de verdad cierra esto. Un enlace a una página vacía es
  // peor que no mandar nada: el cliente concluye que no lo tenemos.
  {
    const r = arreglarEnlacesDeBusqueda(
      `Aquí puedes ver todas las opciones que tenemos:\n${VACIO_1}`,
      null,                       // la búsqueda no devolvió ni un producto
      [SPRAY_URL, SILLAS_URL],
    );
    ok(!/ofipapel\.net\/\?/.test(r.texto),
      'no queda ninguna dirección de búsqueda', r.texto);
    ok(!/aqu[ií] puedes ver/i.test(r.texto),
      'ni el «aquí puedes ver…» colgando sin nada detrás', JSON.stringify(r.texto));
    ok(r.cambiados.length === 1, 'y queda apuntado');
  }

  console.log('\n=== Y LA OTRA MITAD: lo que NO se puede tocar\n');
  {
    const conSpray = `Lo tienes aquí: ${SPRAY_URL}`;
    const r = arreglarEnlacesDeBusqueda(conSpray, BUENO, [SPRAY_URL, SILLAS_URL]);
    ok(r.texto === conSpray && r.cambiados.length === 0,
      'el enlace de una regla fija se queda como está', r.texto);
  }
  {
    const conSillas = `Nuestras sillas: ${SILLAS_URL}`;
    const r = arreglarEnlacesDeBusqueda(conSillas, null, [SPRAY_URL, SILLAS_URL]);
    ok(r.texto === conSillas,
      'y tampoco se quita por no haber productos: ese enlace es nuestro, no de la IA');
  }
  {
    const yaBueno = `Aquí lo tienes: ${BUENO}`;
    const r = arreglarEnlacesDeBusqueda(yaBueno, BUENO, []);
    ok(r.texto === yaBueno && r.cambiados.length === 0,
      'el enlace que ya era el bueno no se reescribe ni se apunta');
  }
  {
    const sinEnlace = 'Tenemos fundas multitaladro folio, en caja de 100.';
    const r = arreglarEnlacesDeBusqueda(sinEnlace, BUENO, []);
    ok(r.texto === sinEnlace && r.cambiados.length === 0,
      'un mensaje sin enlaces no se toca');
  }
  {
    // Esto es trabajo de la otra red, y las dos tienen que seguir conviviendo.
    const ficha = 'https://ofipapel.net/producto/funda-multitaladro-fo-polip-extra-rugosa-pvp-100u/';
    const r = arreglarEnlacesDeBusqueda(`Aquí: ${ficha}`, BUENO, []);
    ok(r.texto.includes(ficha),
      'una ficha de producto no la toca ESTA red (es de quitarEnlacesInventados)');
    const otra = quitarEnlacesInventados(`Aquí: ${ficha}`, [ficha]);
    ok(otra.texto.includes(ficha), 'y la otra la respeta si salió de la búsqueda');
  }

  console.log('\n=== El enlace bueno lleva palabras de producto, no de la caja\n');
  {
    // «GB», «100x» y «esselte» venían de la etiqueta de la caja, en inglés.
    ok(/multitaladro/.test(BUENO), 'el enlace nombra el artículo', BUENO);
    ok(!/\bgb\b|100x/i.test(BUENO), 'y no arrastra lo de la etiqueta', BUENO);
  }

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
