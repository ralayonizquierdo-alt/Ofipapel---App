# Web nueva de Ofipapel (en pruebas)

Plantilla de la web nueva (prototipo v8) que **lee sus datos del ERP propio** y se edita
desde el menú **Web** del ERP. No toca ofipapel.net ni WooCommerce: es un sitio aparte,
con `noindex` (cabecera `X-Robots-Tag`, `robots.txt` y meta robots).

## Cómo funciona

| Pieza | Dónde vive | Quién la cambia |
|---|---|---|
| Diseño (HTML/CSS) | esta carpeta (`index.html`, `css/`, `img/`) | se cambia en el repositorio |
| Artículos, precios, familias, marcas | ERP ← espejo de GeminisWin | GeminisWin (marca «publicar en web») |
| Fotos, nombre y textos web de un artículo | tabla `web_articulo` + bucket `web` | ERP → Web → Catálogo web |
| Hero, banners, FAQ, testimonios, aviso | tabla `web_bloque` | ERP → Web → Contenidos |
| Páginas legales y corporativas | tabla `web_pagina` (estos `.html` son el respaldo) | ERP → Web → Contenidos → Páginas |
| Tarifa, IGIC, datos de la tienda | tabla `web_ajuste` | ERP → Web → Contenidos → Ajustes |

La web solo llama a las funciones públicas de lectura (`web_publica_portada`,
`web_publica_catalogo`, `web_publica_articulo`, `web_publica_familias`,
`web_publica_pagina`) con la clave **publicable**. Nunca ve costes, márgenes, proveedores
ni clientes (migración `erp-propio/supabase/migrations/20261203c_web_nueva_contenidos.sql`).

Si falla la conexión o falta la configuración, la plantilla enseña su contenido de
demostración: no se queda en blanco.

Si un día se cambia de plantilla, **los datos y el editor siguen en el ERP**: la plantilla
nueva solo tiene que llamar a las mismas funciones (ver `js/datos.js`).

## Despliegue (sitio de pruebas)

**https://ofipapel-web-nueva-pruebas.netlify.app** (creado el 3/12/2026; variables ya puestas).
De momento se publica a mano con la CLI/MCP de Netlify desde esta carpeta; para que se publique
solo, enlazar el sitio al repositorio (rama `erp`, *Base directory* `web-nueva`).

Sitio de Netlify con *Base directory* = `web-nueva` y estas variables:

- `WEB_SUPABASE_URL`: la URL del proyecto «Ofipapel ERP propio».
- `WEB_SUPABASE_PUBLISHABLE_KEY`: la clave publicable (`sb_publishable_…`).

`generar-config.sh` las escribe en `js/config.js` al desplegar (no está en git).

## SEO y GEO (buscadores y asistentes de IA)

Los robots de Google y, sobre todo, los de las IAs (ChatGPT, Claude, Perplexity, Gemini) casi nunca
ejecutan JavaScript: la portada les llega sin productos. Por eso, en cada despliegue,
`seo/generar-seo.mjs` escribe con los datos públicos del ERP:

| Qué | Dónde |
|---|---|
| Una página HTML por artículo (precio con IGIC, marca, referencia, EAN, foto, descripción, schema `Product` + migas) | `/producto/<nombre>-<código>/` |
| Una página por familia con sus artículos y subfamilias (schema `ItemList`) y el índice | `/familia/…`, `/familia/` |
| `sitemap.xml`, `llms.txt` (resumen para IAs), `robots.txt`, cabecera `X-Robots-Tag` (`_headers`) | raíz |
| En la portada: canonical, Open Graph, schema de la empresa y las 3 tiendas (+ `FAQPage` si hay bloques «faq» en el ERP) | `index.html`, entre `SEO:INICIO` y `SEO:FIN` |

El botón «Comprar en la tienda online» de cada página abre la ficha en la web normal (`/?p=CÓDIGO`).

**Interruptor**: mientras la web esté en pruebas todo sale con `noindex`. El día del lanzamiento, en
Netlify: `WEB_INDEXAR=1` y `WEB_URL_PUBLICA=https://dominio-definitivo` → abre la web a buscadores y a
los robots de IA (robots.txt los invita uno a uno) y apunta canonical y sitemap al dominio bueno.
Después: dar de alta el sitemap en Google Search Console y Bing Webmaster Tools (Bing alimenta a ChatGPT).

**Dominio final: ofipapel.net** (Rober, 10/12/2026: la web nueva sustituye a la antigua; no se invierte más en la
antigua). El día del cambio: `WEB_URL_PUBLICA=https://ofipapel.net`, y **redirecciones 301** de las direcciones de la
web antigua (productos y categorías de WooCommerce, que hoy posicionan) a las nuevas `/producto/…` y `/familia/…`.
Sin esas redirecciones se pierde lo ganado en Google. Se sacan del sitemap de la web antigua (solo lectura).

Tarda unos 2½ minutos (8.180 artículos). `WEB_SEO_DETALLE=0` lo deja en ~45 s sin las descripciones.
Si Supabase falla, la web se publica igual (sin esas páginas).

## Pendiente (ver nota de coordinación)

- Fotos: GeminisWin solo guarda el nombre de fichero (`IMAGEN`) en 170 artículos;
  falta saber en qué carpeta del PC están las fotos.
- Precio: hoy es la tarifa General (nivel 0) **sin IGIC**, a la espera de decisión.
- Hero definitivo (Comando Central V2 / Cilindro 3D): el bloque `hero` admite
  `datos.variante`, pero esas variantes no están en el repositorio.
- Hay artículos internos publicados en la web en GeminisWin (p. ej. «020€ VELA … (OBSEQUIO COMPRAS)»):
  revisar la marca «publicar en web» o ocultarlos en Catálogo web.
- La rejilla de categorías y la cinta de marcas de la portada siguen siendo las de la plantilla.
- Carrito, pago, registro y presupuesto siguen siendo maqueta (no envían nada).
- Las páginas de categoría (`openCategoryPage`) siguen con datos de demostración;
  la búsqueda ya filtra por las familias reales.
