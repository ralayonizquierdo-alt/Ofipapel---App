#!/usr/bin/env node
// SEO y GEO de la web nueva (buscadores + asistentes de IA: ChatGPT, Claude, Perplexity, Gemini…).
//
// Los robots de las IAs casi nunca ejecutan JavaScript: la web normal (index.html) les llega vacía de
// productos. Este script, que corre en el despliegue, escribe páginas HTML de verdad, una por producto
// y una por familia, con todo el texto ya dentro y datos estructurados (schema.org). Además:
// sitemap.xml, llms.txt, robots.txt y la cabecera X-Robots-Tag (_headers).
//
// Lee SOLO las funciones públicas web_publica_* con la clave publicable (lo mismo que ve cualquier
// visitante). No escribe en ningún sitio fuera de esta carpeta.
//
// Variables (Netlify → Environment variables):
//   WEB_SUPABASE_URL, WEB_SUPABASE_PUBLISHABLE_KEY   sin ellas no genera páginas (no rompe el despliegue)
//   WEB_INDEXAR=1      abre la web a buscadores e IAs. SIN ella todo sale con noindex (sitio de pruebas)
//   WEB_URL_PUBLICA    dominio definitivo (https://…); si falta, el que da Netlify en URL
//   WEB_SEO_DETALLE=0  no pide la descripción de cada artículo (despliegue más rápido, páginas más pobres)
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SB = (process.env.WEB_SUPABASE_URL || '').replace(/\/$/, '');
const KEY = process.env.WEB_SUPABASE_PUBLISHABLE_KEY || '';
const INDEXAR = process.env.WEB_INDEXAR === '1';
const BASE = (process.env.WEB_URL_PUBLICA || process.env.URL || 'https://ofipapel-web-nueva-pruebas.netlify.app').replace(/\/$/, '');
const DETALLE = process.env.WEB_SEO_DETALLE !== '0';
const HOY = new Date().toISOString().slice(0, 10);

const TIENDAS = [
  { id: 'los-cristianos', nombre: 'Ofipapel Los Cristianos (sede)', calle: 'C/ Bulevar Chajofe, 4', cp: '38650', localidad: 'Los Cristianos', municipio: 'Arona', tel: '+34922753520', telVer: '922 753 520', tarde: ['16:00', '19:00'] },
  { id: 'aliz-1', nombre: 'Ofipapel Aliz 1', calle: 'Av. de Suecia, 7', cp: '38650', localidad: 'Los Cristianos', municipio: 'Arona', tel: '+34922792001', telVer: '922 792 001', tarde: ['16:30', '19:30'] },
  { id: 'aliz-2', nombre: 'Ofipapel Aliz 2', calle: 'Res. Las Viñas, C/ Noelia Afonso Cabrera', cp: '38660', localidad: 'Playa de las Américas', municipio: 'Adeje', tel: '+34922791029', telVer: '922 791 029', tarde: ['16:30', '19:30'] },
];
const LV = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70).replace(/-+$/, '') || 'articulo';
// Los nombres vienen de GeminisWin en mayúsculas y con abreviaturas: se suaviza solo la PRIMERA palabra
// si va entera en mayúsculas («PAPEL Fotocopia…» → «Papel Fotocopia…»). Lo demás se deja tal cual.
const nombreBonito = (s) => String(s ?? '').trim().replace(/^([A-ZÁÉÍÓÚÑ]{3,})(?=\s)/, (w) => w[0] + w.slice(1).toLowerCase());
const euros = (n) => Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const recorta = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…'; };
const jsonld = (o) => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, '\\u003c') + '</script>';
const urlProducto = (a) => `/producto/${slug(a.nombre)}-${slug(a.codigo)}/`;
const urlFamilia = (f) => `/familia/${slug(f.nombre)}-${slug(f.codigo)}/`;
const conIgic = (a) => (a.con_igic ? Number(a.precio) : Number(a.precio) * (1 + Number(a.igic || 0) / 100));

async function rpc(nombre, args = {}, intentos = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(`${SB}/rest/v1/rpc/${nombre}`, {
        method: 'POST',
        headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw new Error(`${nombre} → HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i >= intentos) throw e;
      await new Promise((ok) => setTimeout(ok, 800 * i));
    }
  }
}
async function enParalelo(lista, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < lista.length) { const k = i++; await fn(lista[k], k); } }));
}
async function escribir(ruta, txt) {
  const f = join(RAIZ, ruta.replace(/^\//, ''), ruta.endsWith('/') ? 'index.html' : '');
  await mkdir(dirname(f), { recursive: true });
  await writeFile(f, txt);
}

// ---------- schema.org ----------
const ORG_ID = `${BASE}/#organizacion`;
function schemaNegocio() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization', '@id': ORG_ID, name: 'Ofipapel', legalName: 'Suministros de Oficina Ofipapel, S.L.',
        url: `${BASE}/`, logo: `${BASE}/img/logo-ofipapel.webp`, email: 'pedidos@ofipapelsl.com', telephone: '+34922753520',
        areaServed: { '@type': 'AdministrativeArea', name: 'Islas Canarias' }, knowsLanguage: ['es', 'en'],
      },
      { '@type': 'WebSite', '@id': `${BASE}/#web`, url: `${BASE}/`, name: 'Ofipapel', inLanguage: 'es-ES', publisher: { '@id': ORG_ID } },
      ...TIENDAS.map((t) => ({
        '@type': ['OfficeEquipmentStore', 'Store'], '@id': `${BASE}/#tienda-${t.id}`, name: t.nombre,
        parentOrganization: { '@id': ORG_ID }, url: `${BASE}/`, telephone: t.tel, priceRange: '€',
        address: { '@type': 'PostalAddress', streetAddress: t.calle, postalCode: t.cp, addressLocality: t.localidad, addressRegion: 'Santa Cruz de Tenerife', addressCountry: 'ES' },
        openingHoursSpecification: [
          { '@type': 'OpeningHoursSpecification', dayOfWeek: LV, opens: '09:00', closes: '14:00' },
          { '@type': 'OpeningHoursSpecification', dayOfWeek: LV, opens: t.tarde[0], closes: t.tarde[1] },
          { '@type': 'OpeningHoursSpecification', dayOfWeek: 'Saturday', opens: '09:00', closes: '13:00' },
        ],
      })),
    ],
  };
}
function migas(cadena) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: cadena.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.nombre, item: BASE + c.url })),
  };
}
function schemaProducto(a, url) {
  const p = {
    '@context': 'https://schema.org', '@type': 'Product', '@id': BASE + url + '#producto',
    name: nombreBonito(a.nombre), sku: String(a.codigo), url: BASE + url,
    category: a.familia_nombre || undefined,
    offers: {
      '@type': 'Offer', url: BASE + url, priceCurrency: 'EUR', price: conIgic(a).toFixed(2),
      priceSpecification: { '@type': 'UnitPriceSpecification', price: conIgic(a).toFixed(2), priceCurrency: 'EUR', valueAddedTaxIncluded: true },
      availability: a.disponible ? 'https://schema.org/InStock' : 'https://schema.org/BackOrder',
      itemCondition: 'https://schema.org/NewCondition', seller: { '@id': ORG_ID },
      areaServed: { '@type': 'AdministrativeArea', name: 'Islas Canarias' },
      availableAtOrFrom: TIENDAS.map((t) => ({ '@id': `${BASE}/#tienda-${t.id}` })),
    },
  };
  if (a.descripcion) p.description = a.descripcion;
  const fotos = [a.imagen, ...(a.imagenes || []).map((x) => (typeof x === 'string' ? x : x && x.url))].filter(Boolean);
  if (fotos.length) p.image = [...new Set(fotos)];
  if (/^\d{8}$|^\d{12,14}$/.test(a.ean || '')) p[`gtin${String(a.ean).length === 8 ? 8 : String(a.ean).length}`] = String(a.ean);
  const marca = a.marca && !/^varias marcas$/i.test(a.marca) ? a.marca : a.fabricante;
  if (marca) p.brand = { '@type': 'Brand', name: marca };
  if (a.ref_proveedor) p.mpn = String(a.ref_proveedor);
  return p;
}

// ---------- plantilla HTML ----------
const ROBOTS = INDEXAR ? 'index,follow,max-image-preview:large,max-snippet:-1' : 'noindex,nofollow';
function pagina({ titulo, descripcion, url, cuerpo, schemas = [], imagen }) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descripcion)}">
<meta name="robots" content="${ROBOTS}">
<link rel="canonical" href="${esc(BASE + url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Ofipapel">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descripcion)}">
<meta property="og:url" content="${esc(BASE + url)}">
${imagen ? `<meta property="og:image" content="${esc(imagen)}">\n<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
<link rel="icon" href="/img/favicon-ofipapel-48.png" type="image/png" sizes="48x48">
<link rel="stylesheet" href="/seo/seo.css">
${schemas.map(jsonld).join('\n')}
</head>
<body>
<header class="s-cab"><div class="s-ancho">
  <a href="/" class="s-logo"><img src="/img/logo-ofipapel.webp" alt="Ofipapel" width="150" height="40"></a>
  <nav aria-label="Principal"><a href="/">Tienda</a><a href="/familia/">Catálogo</a><a href="/#contacto">Contacto</a></nav>
</div></header>
<main class="s-ancho">${cuerpo}</main>
<footer class="s-pie"><div class="s-ancho">
  <p><strong>Ofipapel</strong> · Papelería, material de oficina, consumibles e informática en el sur de Tenerife desde nuestras 3 tiendas. Envíos a todas las islas Canarias.</p>
  <ul class="s-tiendas">${TIENDAS.map((t) => `<li><strong>${esc(t.nombre)}</strong><br>${esc(t.calle)}, ${t.cp} ${esc(t.localidad)} (${esc(t.municipio)})<br><a href="tel:${t.tel}">${t.telVer}</a> · L-V 9:00-14:00 y ${t.tarde[0]}-${t.tarde[1]}, S 9:00-13:00</li>`).join('')}</ul>
  <p><a href="mailto:pedidos@ofipapelsl.com">pedidos@ofipapelsl.com</a> · <a href="/aviso-legal.html">Aviso legal</a> · <a href="/privacidad.html">Privacidad</a></p>
</div></footer>
</body>
</html>
`;
}

// ---------- programa ----------
async function main() {
  if (!INDEXAR) console.log('SEO: modo PRUEBAS (noindex). Para abrir la web a buscadores e IAs: WEB_INDEXAR=1');
  await writeFile(join(RAIZ, '_headers'), INDEXAR
    ? '/*\n  X-Robots-Tag: index, follow, max-image-preview:large\n'
    : '/*\n  X-Robots-Tag: noindex, nofollow, noarchive\n');
  await writeFile(join(RAIZ, 'robots.txt'), INDEXAR ? robotsAbierto() : '# Sitio de PRUEBAS de la web nueva de Ofipapel: no indexar.\nUser-agent: *\nDisallow: /\n');
  await marcarPortada();

  if (!SB || !KEY) { console.log('SEO: faltan WEB_SUPABASE_URL / WEB_SUPABASE_PUBLISHABLE_KEY; no se generan páginas.'); return; }

  for (const d of ['producto', 'familia']) await rm(join(RAIZ, d), { recursive: true, force: true });

  const t0 = Date.now();
  const [familias, portada] = await Promise.all([rpc('web_publica_familias'), rpc('web_publica_portada').catch(() => ({}))]);
  // El catálogo se sirve de 60 en 60 (tope de la función): primera página para saber el total, el resto en paralelo.
  const primera = await rpc('web_publica_catalogo', { p_limite: 60, p_desde: 0, p_orden: 'nombre' });
  const paginas = [primera.articulos || []];
  const desdes = [];
  for (let d = 60; d < (primera.total || 0); d += 60) desdes.push(d);
  await enParalelo(desdes, 8, async (d, k) => {
    paginas[k + 1] = (await rpc('web_publica_catalogo', { p_limite: 60, p_desde: d, p_orden: 'nombre' })).articulos || [];
  });
  const vistos = new Set();
  const articulos = paginas.flat().filter((a) => !vistos.has(a.codigo) && vistos.add(a.codigo));
  console.log(`SEO: ${articulos.length} artículos, ${familias.length} familias (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

  if (DETALLE) {
    let fallos = 0;
    await enParalelo(articulos, 12, async (a, k) => {
      try { Object.assign(a, await rpc('web_publica_articulo', { p_codigo: a.codigo }, 2)); } catch { fallos++; }
    });
    console.log(`SEO: fichas leídas (${fallos} sin detalle) en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }

  // Familias: árbol por «padre». Solo se publican las que tienen artículos.
  const fam = new Map(familias.map((f) => [String(f.codigo), { ...f, hijos: [], arts: [] }]));
  for (const f of fam.values()) if (f.padre && fam.has(String(f.padre))) fam.get(String(f.padre)).hijos.push(f);
  for (const a of articulos) if (fam.has(String(a.familia))) fam.get(String(a.familia)).arts.push(a);
  const cadenaDe = (codigo) => {
    const out = []; let f = fam.get(String(codigo)); const vistos = new Set();
    while (f && !vistos.has(f.codigo)) { vistos.add(f.codigo); out.unshift({ nombre: nombreBonito(f.nombre), url: urlFamilia(f) }); f = f.padre ? fam.get(String(f.padre)) : null; }
    return [{ nombre: 'Inicio', url: '/' }, { nombre: 'Catálogo', url: '/familia/' }, ...out];
  };
  const visibles = [...fam.values()].filter((f) => (f.articulos || 0) > 0 || f.arts.length);

  const urls = [{ loc: '/', prioridad: '1.0' }, { loc: '/familia/', prioridad: '0.8' }];

  // Fichas de producto
  for (const a of articulos) {
    const url = urlProducto(a);
    const nombre = nombreBonito(a.nombre);
    const cadena = [...cadenaDe(a.familia), { nombre, url }];
    const precio = conIgic(a);
    const marca = a.marca && !/^varias marcas$/i.test(a.marca) ? a.marca : a.fabricante;
    const descripcion = a.seo_descripcion ? recorta(a.seo_descripcion, 160) : (a.descripcion ? recorta(a.descripcion, 155) : `${nombre}${marca ? ' de ' + marca : ''}. Cómpralo en Ofipapel, papelería en Tenerife con envío a todas las islas Canarias.`);
    const hermanos = (fam.get(String(a.familia))?.arts || []).filter((x) => x.codigo !== a.codigo).slice(0, 8);
    const cuerpo = `
<nav class="s-migas" aria-label="Estás en">${cadena.map((c, i) => (i < cadena.length - 1 ? `<a href="${esc(c.url)}">${esc(c.nombre)}</a>` : `<span>${esc(c.nombre)}</span>`)).join(' › ')}</nav>
<article class="s-ficha">
  <div class="s-foto">${a.imagen ? `<img src="${esc(a.imagen)}" alt="${esc(nombre)}" width="480" height="480">` : '<div class="s-sinfoto">Sin foto</div>'}</div>
  <div class="s-datos">
    <h1>${esc(nombre)}</h1>
    <p class="s-precio">${euros(precio)} <small>IGIC incluido</small></p>
    <p class="s-stock ${a.disponible ? 'si' : 'no'}">${a.disponible ? 'Disponible' : 'Bajo pedido: consúltanos plazo'}</p>
    ${a.descripcion ? `<p class="s-desc">${esc(a.descripcion)}</p>` : ''}
    <dl class="s-ficha-tec">
      ${marca ? `<dt>Marca</dt><dd>${esc(marca)}</dd>` : ''}
      ${a.familia_nombre ? `<dt>Categoría</dt><dd><a href="${esc(urlFamilia(fam.get(String(a.familia)) || { nombre: a.familia_nombre, codigo: a.familia }))}">${esc(a.familia_nombre)}</a></dd>` : ''}
      <dt>Código Ofipapel</dt><dd>${esc(a.codigo)}</dd>
      ${a.ref_proveedor ? `<dt>Referencia</dt><dd>${esc(a.ref_proveedor)}</dd>` : ''}
      ${a.ean ? `<dt>EAN</dt><dd>${esc(a.ean)}</dd>` : ''}
    </dl>
    <p><a class="s-boton" href="/?p=${encodeURIComponent(a.codigo)}">Comprar en la tienda online</a></p>
    <p class="s-nota">También lo tienes en nuestras tiendas de Los Cristianos y Playa de las Américas (Tenerife). Envío a todas las islas Canarias.</p>
  </div>
</article>
${hermanos.length ? `<section><h2>Más en ${esc(a.familia_nombre || 'esta categoría')}</h2><ul class="s-rejilla">${hermanos.map(tarjeta).join('')}</ul></section>` : ''}`;
    await escribir(url, pagina({
      titulo: a.seo_titulo || `${nombre} | Ofipapel Tenerife`, descripcion, url, cuerpo, imagen: a.imagen,
      schemas: [schemaProducto(a, url), migas(cadena)],
    }));
    urls.push({ loc: url, prioridad: '0.6' });
  }

  // Páginas de familia
  for (const f of visibles) {
    const url = urlFamilia(f);
    const cadena = cadenaDe(f.codigo);
    const nombre = nombreBonito(f.nombre);
    const hijos = f.hijos.filter((h) => visibles.includes(h));
    const cuerpo = `
<nav class="s-migas" aria-label="Estás en">${cadena.map((c, i) => (i < cadena.length - 1 ? `<a href="${esc(c.url)}">${esc(c.nombre)}</a>` : `<span>${esc(c.nombre)}</span>`)).join(' › ')}</nav>
<h1>${esc(nombre)}</h1>
<p>${f.articulos || f.arts.length} artículos de ${esc(nombre.toLowerCase())} en Ofipapel, papelería y material de oficina en Tenerife. Precios con IGIC y envío a todas las islas Canarias.</p>
${hijos.length ? `<ul class="s-subfam">${hijos.map((h) => `<li><a href="${esc(urlFamilia(h))}">${esc(nombreBonito(h.nombre))}</a> <small>(${h.articulos || h.arts.length})</small></li>`).join('')}</ul>` : ''}
${f.arts.length ? `<ul class="s-rejilla">${f.arts.map(tarjeta).join('')}</ul>` : ''}`;
    await escribir(url, pagina({
      titulo: `${nombre} | Ofipapel Tenerife`, descripcion: `${nombre}: ${f.articulos || f.arts.length} artículos en Ofipapel (Tenerife). Envío a todas las islas Canarias.`, url, cuerpo,
      schemas: [migas(cadena), f.arts.length ? {
        '@context': 'https://schema.org', '@type': 'ItemList', name: nombre,
        itemListElement: f.arts.slice(0, 100).map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: BASE + urlProducto(a), name: nombreBonito(a.nombre) })),
      } : null].filter(Boolean),
    }));
    urls.push({ loc: url, prioridad: '0.7' });
  }

  // Índice del catálogo: familias de primer nivel
  const raices = visibles.filter((f) => !f.padre || !fam.has(String(f.padre))).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  await escribir('/familia/', pagina({
    titulo: 'Catálogo de papelería y material de oficina | Ofipapel Tenerife',
    descripcion: `Catálogo completo de Ofipapel: ${articulos.length} artículos de papelería, oficina, escolar, consumibles e informática en Tenerife.`,
    url: '/familia/',
    cuerpo: `<h1>Catálogo</h1><p>${articulos.length} artículos en ${visibles.length} familias. Elige una sección:</p>
<ul class="s-subfam">${raices.map((f) => `<li><a href="${esc(urlFamilia(f))}">${esc(nombreBonito(f.nombre))}</a> <small>(${f.articulos || f.arts.length})</small></li>`).join('')}</ul>`,
    schemas: [schemaNegocio()],
  }));

  // FAQ del ERP (bloques «faq»), si las hay, como FAQPage en la portada
  const faqs = ((portada && portada.bloques) || []).filter((b) => b.tipo === 'faq' && b.titulo && b.texto);
  await marcarPortada(faqs);

  await writeFile(join(RAIZ, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + urls.map((u) => `<url><loc>${esc(BASE + u.loc)}</loc><lastmod>${HOY}</lastmod><priority>${u.prioridad}</priority></url>`).join('\n') + '\n</urlset>\n');
  await writeFile(join(RAIZ, 'llms.txt'), llmsTxt(raices, articulos.length));
  console.log(`SEO: ${articulos.length} fichas + ${visibles.length} familias + sitemap + llms.txt en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

function tarjeta(a) {
  const n = nombreBonito(a.nombre);
  return `<li><a href="${esc(urlProducto(a))}">${a.imagen ? `<img src="${esc(a.imagen)}" alt="" width="160" height="160" loading="lazy">` : ''}<span>${esc(n)}</span><strong>${euros(conIgic(a))}</strong></a></li>`;
}

function robotsAbierto() {
  // Se invita expresamente a los buscadores y a los robots de las IAs que citan fuentes.
  const ias = ['Googlebot', 'Bingbot', 'Google-Extended', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'Applebot', 'Applebot-Extended', 'DuckDuckBot'];
  return ias.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')
    + `\nUser-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`;
}

function llmsTxt(raices, total) {
  return `# Ofipapel

> Papelería, material de oficina, material escolar, consumibles de impresora, informática y reprografía en el sur de Tenerife (Islas Canarias, España). Tres tiendas físicas en Los Cristianos y Playa de las Américas y tienda online con envío a todas las islas Canarias. Atendemos a particulares, colegios y empresas. Catálogo de ${total} artículos con precio (IGIC incluido) y disponibilidad.

## Tiendas

${TIENDAS.map((t) => `- ${t.nombre}: ${t.calle}, ${t.cp} ${t.localidad} (${t.municipio}), Santa Cruz de Tenerife. Tel. ${t.telVer}. Lunes a viernes 9:00-14:00 y ${t.tarde[0]}-${t.tarde[1]}; sábados 9:00-13:00.`).join('\n')}

## Qué ofrecemos

- Material de oficina y papelería: papel, archivo, escritura, agendas, sobres.
- Material escolar y listas de colegio.
- Consumibles de impresora: cartuchos y tóner originales, compatibles y remanufacturados; reciclaje de cartuchos.
- Informática y electrónica de oficina: destructoras, calculadoras, cajas registradoras, pendrives, accesorios.
- Reprografía e imprenta: impresión A4 y A3, encuadernación, plastificado, tarjetas de visita, sellos, talonarios, placas de vivienda vacacional (VV).
- Mobiliario de oficina.

## Catálogo

- [Catálogo completo](${BASE}/familia/): todas las familias con sus artículos.
${raices.map((f) => `- [${nombreBonito(f.nombre)}](${BASE}${urlFamilia(f)})`).join('\n')}
- [Mapa del sitio](${BASE}/sitemap.xml): una página por artículo con precio, marca, referencia y EAN.

## Información útil

- [Sobre Ofipapel](${BASE}/sobre-ofipapel.html)
- [Cómo comprar](${BASE}/como-comprar.html)
- [Envíos y plazos](${BASE}/envios-plazos.html)
- [Devoluciones](${BASE}/devoluciones.html)
- [Reciclaje de cartuchos](${BASE}/reciclaje-cartuchos.html)
- Contacto pedidos: pedidos@ofipapelsl.com · Tel. 922 753 520. Hablamos español e inglés.
`;
}

// Portada (index.html): robots según el modo, canonical, Open Graph y schema del negocio (+ FAQ).
// Todo va entre dos marcas para poder rehacerlo en cada despliegue sin duplicar nada.
async function marcarPortada(faqs = []) {
  const f = join(RAIZ, 'index.html');
  let html = await readFile(f, 'utf8');
  html = html.replace(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${ROBOTS}">`);
  html = html.replace(/\n?<!-- SEO:INICIO[\s\S]*?<!-- SEO:FIN -->/g, '');
  const titulo = 'Ofipapel — Papelería y material de oficina en Tenerife';
  const desc = 'Papelería, material de oficina, escolar, consumibles de impresora e informática en Tenerife. 3 tiendas en Los Cristianos y Playa de las Américas y envío a todas las islas Canarias.';
  const schemas = [schemaNegocio()];
  if (faqs.length) schemas.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((q) => ({ '@type': 'Question', name: q.titulo, acceptedAnswer: { '@type': 'Answer', text: String(q.texto).replace(/[*_#>]/g, '') } })) });
  const bloque = `\n<!-- SEO:INICIO (lo escribe seo/generar-seo.mjs en cada despliegue: no editar a mano) -->
<link rel="canonical" href="${BASE}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Ofipapel">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${BASE}/">
<meta property="og:image" content="${BASE}/img/logo-ofipapel.webp">
<link rel="sitemap" type="application/xml" href="/sitemap.xml">
${schemas.map(jsonld).join('\n')}
<!-- SEO:FIN -->`;
  html = html.replace('</head>', bloque + '\n</head>');
  await writeFile(f, html);
}

main().catch((e) => {
  // Un fallo aquí no debe tumbar la web: se avisa y el despliegue sigue (la portada ya quedó marcada).
  console.error('SEO: no se han podido generar las páginas:', e.message);
});
