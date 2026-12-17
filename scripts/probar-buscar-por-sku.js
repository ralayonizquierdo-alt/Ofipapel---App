// DARLE LA REFERENCIA AL BOT Y QUE DIGA QUE NO EXISTE.
//
//   node scripts/probar-buscar-por-sku.js
//
// Conversación real del 15/12/2026:
//
//   cliente: «me gustaría saber si tienen stock del pack289»
//   bot:     «no me aparece nada con "pack289"... ¿tienes el número exacto?»
//   cliente: «C-pack289»
//   bot:     «No me aparece en nuestro catálogo, así que no te lo puedo confirmar yo.»
//   cliente: (le pasa el enlace del producto en nuestra propia web)
//   cliente: «¿qué referencia tiene el pack del primer link que me pasas?»
//   bot:     «no tiene ese código de referencia que buscas. ¿Es posible que sea
//             un código interno vuestro...?»
//
// El producto existe, está publicado, y su SKU es EXACTAMENTE C-PACK289. Dos
// agujeros distintos, y los dos en nuestro lado:
//
//   1. `search=` de la API de WooCommerce busca en el NOMBRE y la DESCRIPCIÓN,
//      no en el SKU — y la palabra «sku» no aparecía en todo woocommerce-client.
//      Medido ese día contra ofipapel.net: `?search=C-PACK289` no lo encuentra,
//      `?sku=C-PACK289` devuelve el producto bueno, y `?sku=C-pack289` (en
//      minúsculas, como lo escribió él) también.
//
//   2. De cada producto pedíamos `id,name,price,permalink,stock_status`. El SKU
//      NO venía, así que cuando preguntó qué referencia tenía, el bot no la
//      tenía delante — y en vez de decir «no lo sé» afirmó que el producto no
//      tiene esa referencia y se inventó una explicación. Otra vez lo mismo: no
//      tener el dato y concluir en vez de decir que no se tiene.
//
// Esta prueba mide el EFECTO —qué se le pide a la web y qué sale— y no si una
// función existe. Su otra mitad: una frase normal no puede disparar consultas
// de SKU, que son peticiones de más contra una web que ya nos bloquea cuando la
// apretamos (ver scripts/probar-peticiones-web.js).
const Module = require('module');
const path = require('path');
const RAIZ = path.join(__dirname, '..');
const orig = Module.prototype.require;

process.env.WOOCOMMERCE_CONSUMER_KEY = 'ck_de_prueba';
process.env.WOOCOMMERCE_CONSUMER_SECRET = 'cs_de_prueba';

let fallos = 0;
const ok = (cond, etiqueta) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}`);
  if (!cond) fallos++;
};

// Upstash no es la web: se anula para que la búsqueda vaya real y sin caché.
Module.prototype.require = function (p) {
  const m = orig.apply(this, arguments);
  if (p === './conversation-store') {
    return { ...m, isConfigured: () => false, getCachedSearch: async () => null, setCachedSearch: async () => {}, leerAliasBusqueda: async () => null };
  }
  return m;
};
const wc = require(path.join(RAIZ, 'netlify/functions/woocommerce-client.js'));
Module.prototype.require = orig;

// El pack de verdad, tal y como lo devuelve ofipapel.net.
const PACK = {
  id: 48829,
  name: 'PACK SILLA GAMING RGB CON ALTAVOCES BLUETOOTH + MESA GAMING PRO1700 RGB',
  sku: 'C-PACK289',
  price: '199.00',
  permalink: 'https://ofipapel.net/producto/pack-silla-gaming-rgb-con-altavoces-bluetooth-mesa-gaming-pro1700-rgb/',
  stock_status: 'outofstock',
};

let peticiones = [];

// La web simulada se comporta como la de verdad, que es lo que hace que esta
// prueba signifique algo: por `search=` el pack NO aparece (es el fallo real);
// por `sku=` sí, sin distinguir mayúsculas.
global.fetch = async (url) => {
  const u = String(url);
  peticiones.push(u.replace(/^https?:\/\/[^/]+/, '').replace(/consumer_(key|secret)=[^&]*/g, 'consumer_$1=***'));
  let cuerpo = [];
  const sku = /[?&]sku=([^&]*)/.exec(u);
  if (sku && decodeURIComponent(sku[1]).toUpperCase() === 'C-PACK289') cuerpo = [PACK];
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => cuerpo,
    text: async () => JSON.stringify(cuerpo),
  };
};

const pidioSku = () => peticiones.filter((p) => /[?&]sku=/.test(p));

(async () => {
  // ———————————————————————————————————————————————————————————————
  console.log('\n=== El caso real: «C-pack289»');

  peticiones = [];
  let r = await wc.buscarEnCatalogo('C-pack289', 3);

  ok(pidioSku().length > 0, `se le pregunta a la web por el sku (${pidioSku().length} consulta/s)`);
  ok(pidioSku().some((p) => /sku=c-pack289/i.test(p)), 'y se le pregunta tal cual lo escribió el cliente');
  ok(r.productos.length === 1, `vuelve el producto (${r.productos.length})`);
  ok(r.productos[0] && r.productos[0].sku === 'C-PACK289', 'y trae su referencia: C-PACK289');
  ok(r.productos[0] && /PACK SILLA GAMING/.test(r.productos[0].nombre), 'es el pack correcto');
  ok(r.productos[0] && r.productos[0].disponible === false, 'con su stock real (sin stock)');

  // Como lo escribió al principio, sin la «C-».
  peticiones = [];
  r = await wc.buscarEnCatalogo('tienen stock del pack289?', 3);
  ok(pidioSku().length > 0, '«pack289» a secas también se consulta por sku');

  // Y en mayúsculas, que es como está en la ficha.
  peticiones = [];
  r = await wc.buscarEnCatalogo('C-PACK289', 3);
  ok(r.productos.length === 1, 'en mayúsculas sale igual');

  // ———————————————————————————————————————————————————————————————
  console.log('\n=== LO QUE NO PUEDE PASAR');

  // Cada consulta de más es carga contra una web que ya nos bloquea cuando la
  // apretamos. El sku solo se pregunta si hay algo con forma de referencia.
  for (const frase of [
    'necesito una caja de folios',
    '¿a qué hora abrís?',
    'quiero sillas de oficina baratas',
    'muchas gracias, muy amables',
  ]) {
    peticiones = [];
    await wc.buscarEnCatalogo(frase, 3);
    ok(pidioSku().length === 0, `sin referencia no se consulta el sku: «${frase}»`);
  }

  // Una referencia de verdad sí, pero sin pasarse: el tope son 2 consultas,
  // aunque el mensaje venga lleno de códigos.
  peticiones = [];
  await wc.buscarEnCatalogo('tengo TN-243/247, 305XL y CF283A, ¿cuál me vale?', 3);
  ok(pidioSku().length <= 2, `con muchos códigos, como mucho 2 consultas de sku (${pidioSku().length})`);

  // Y si la consulta de sku se cae, la búsqueda de siempre tiene que seguir.
  const antes = global.fetch;
  global.fetch = async (url) => {
    if (/[?&]sku=/.test(String(url))) throw new Error('la web no contesta');
    return antes(url);
  };
  peticiones = [];
  let exploto = false;
  try {
    await wc.buscarEnCatalogo('C-pack289', 3);
  } catch {
    exploto = true;
  }
  global.fetch = antes;
  ok(!exploto, 'si la consulta de sku falla, la búsqueda no se rompe (falla abierto)');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
