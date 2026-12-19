/* ══════════════════════════════════════════════════════════════════
   Web nueva de Ofipapel: datos desde el ERP.

   La plantilla (index.html) trae contenido de demostración. Este
   script lo sustituye por lo que hay en el ERP:
     - artículos, familias y marcas publicados en la web (GeminisWin)
     - bloques de contenido editados en ERP → Web → Contenidos
       (hero, banners, FAQ, testimonios, aviso superior)

   Solo usa las funciones públicas de lectura web_publica_* con la
   clave publicable: nunca ve costes, márgenes, proveedores ni clientes.
   Si no hay conexión o falta la configuración, la plantilla se queda
   con su contenido de demostración (no se rompe nada).

   Si un día se cambia de plantilla, los datos y el editor siguen en el
   ERP: basta con volver a llamar a estas mismas funciones.
   ══════════════════════════════════════════════════════════════════ */

/* Fotos ya encuadradas por el espejo (cuadrado de 800 px con su margen blanco): llevan el margen dentro, así que
   no se les pone el de calidad.css (si no, el producto saldría con margen doble y más pequeño). */
document.addEventListener('load', function (e) {
  var im = e.target;
  if (im && im.tagName === 'IMG' && im.naturalWidth === 800 && im.naturalHeight === 800 && /\/web\/gw\//.test(im.src)) im.classList.add('encuadrada');
}, true);

(function () {
  'use strict';

  var CFG = window.WEB_CONFIG || {};
  if (!CFG.url || !CFG.key) {
    console.info('[web] Sin configuración de datos: se muestra el contenido de demostración.');
    return;
  }

  var SIN_FOTO = 'img/sin-foto.svg';
  var ESTADO = { portada: null, conIgic: false };

  /* ── utilidades ─────────────────────────────────────────────── */
  function rpc(nombre, args) {
    return fetch(CFG.url + '/rest/v1/rpc/' + nombre, {
      method: 'POST',
      headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      if (!r.ok) throw new Error(nombre + ' → HTTP ' + r.status);
      return r.json();
    });
  }
  // Formularios (presupuesto, contacto, coste por copia): los usa index.html. Deja la petición en el ERP y un correo
  // al buzón de la empresa (fn_web_enviar_solicitud). Devuelve {ok, error?, numero?}.
  window.ofiEnviarSolicitud = function (args) { return rpc('fn_web_enviar_solicitud', args); };
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* *palabra* → <em>palabra</em> (el estilo de la plantilla para resaltar) */
  function conResalte(t) { return esc(t).replace(/\*([^*]+)\*/g, '<em>$1</em>'); }
  function euros(n) { return Number(n).toFixed(2).replace('.', ',') + '€'; }
  function notaIgic() { return ESTADO.conIgic ? '' : ' <small style="font-size:.7em;opacity:.7">+IGIC</small>'; }
  function imagen(a) { return a.imagen || SIN_FOTO; }
  function urlSegura(u) { return /^(https?:\/\/|#|\/|mailto:|tel:)/i.test(u || '') ? u : '#'; }
  function texto(t) {
    return esc(t || '').split(/\r?\n\s*\r?\n/).map(function (p) {
      return p.trim() ? '<p>' + p.trim().replace(/\r?\n/g, '<br>') + '</p>' : '';
    }).join('');
  }
  // La función pública devuelve el precio de oferta como «oferta» (antes se leía «precio_oferta», que no existe,
  // y las ofertas no se veían nunca).
  function precioOferta(a) { return a.oferta != null ? a.oferta : a.precio_oferta; }
  function enOferta(a) { var o = precioOferta(a); return o != null && Number(o) < Number(a.precio); }
  function precioFinal(a) { return enOferta(a) ? precioOferta(a) : a.precio; }
  // Código interno y referencia del proveedor, en pequeño (tarjetas y listados).
  function lineaRef(a, clase) {
    return '<div class="' + clase + '"><span>Cód. <b>' + esc(a.codigo) + '</b></span>'
      + (a.ref_proveedor ? '<span>Ref. prov. <b>' + esc(a.ref_proveedor) + '</b></span>' : '') + '</div>';
  }

  /* ── tarjetas de producto (carruseles de portada) ───────────── */
  function tarjeta(a, insignia) {
    var badge = enOferta(a) ? 'OFERTA' : insignia;
    return '<div class="ptab-card" style="cursor:pointer" data-codigo="' + esc(a.codigo) + '">'
      + '<div class="ptab-img"><img src="' + esc(imagen(a)) + '" alt="' + esc(a.nombre) + '" loading="lazy" onerror="this.src=\'' + SIN_FOTO + '\'">'
      + (badge ? '<span class="ptab-badge nuevo">' + esc(badge) + '</span>' : '') + '</div>'
      + '<div class="ptab-body"><p class="ptab-name">' + esc(a.nombre) + '</p>' + lineaRef(a, 'ptab-ref')
      + '<div class="ptab-price">' + (enOferta(a) ? '<span class="old">' + euros(a.precio) + '</span>' : '')
      + '<span class="cur">' + euros(precioFinal(a)) + notaIgic() + '</span></div>'
      + '<div class="ptab-actions"><div class="ptab-qty"><button onclick="ptabQty(this,-1)">&#8722;</button>'
      + '<input type="number" value="1" min="1" aria-label="Cantidad"><button onclick="ptabQty(this,1)">+</button></div>'
      + '<button class="ptab-buy" onclick="coOpen()">Comprar</button></div></div></div>';
  }
  function rellenarCarrusel(idx, articulos, insignia, vacio) {
    var track = document.getElementById('ptab-track-' + idx);
    if (!track) return;
    var html = articulos.length
      ? articulos.map(function (a) { return tarjeta(a, insignia); }).join('')
      : '<p style="padding:24px;opacity:.7">' + esc(vacio) + '</p>';
    // Sin duplicar tarjetas: el carrusel se desplaza con el dedo y con las flechas (index.html).
    track.innerHTML = html;
    var w = track.parentNode; if (w) w.scrollLeft = 0;
    track.querySelectorAll('.ptab-card').forEach(function (c) {
      c.onclick = function (e) {
        if (!e.target.closest('button') && !e.target.closest('input')) window.openProductModal(c.dataset.codigo);
      };
    });
  }

  /* ── ficha de producto ──────────────────────────────────────── */
  // En los artículos reales no se enseñan las valoraciones de la plantilla (eran inventadas: «24 valoraciones»,
  // 4,7 y opiniones de ejemplo) ni los textos fijos «IVA incluido» / «En stock · Envío en 24–48h».
  function fichaReal(real, a) {
    var q = function (s) { return document.querySelector('#modal-producto ' + s); };
    var fila = q('.prod-rating-row'); if (fila) fila.style.display = real ? 'none' : '';
    var tabV = document.querySelector('.prod-tab-btn[onclick*="pm-tab-reviews"]');
    if (tabV) tabV.style.display = real ? 'none' : '';
    if (real && document.getElementById('pm-tab-reviews').classList.contains('active')) {
      var t1 = document.querySelector('.prod-tab-btn[onclick*="pm-tab-desc"]'); if (t1) t1.click();
    }
    var iva = q('.prod-price-iva');
    if (iva) iva.textContent = real ? (a.con_igic ? 'IGIC incluido' : 'Precio sin IGIC' + (a.igic != null ? ' (' + Number(a.igic) + ' % aparte)' : ''))
      : 'IVA incluido · Envío desde 2,99€';
    var st = q('.prod-stock span:last-child');
    if (st) st.textContent = real ? (a.disponible ? 'En stock' : 'Consultar plazo de entrega') : 'En stock · Envío en 24–48h';
    var dot = q('.prod-stock-dot'); if (dot) dot.style.background = real && !a.disponible ? '#f5a623' : '';
  }
  var abrirFichaDemo = window.openProductModal;
  window.openProductModal = function (dato) {
    if (typeof dato !== 'string' || /^p\d{3}$/.test(dato)) return abrirFichaDemo(dato);
    rpc('web_publica_articulo', { p_codigo: dato }).then(function (a) {
      if (!a) { alert('Este artículo ya no está disponible en la web.'); return; }
      // Principal primero y después las extra (las de GeminisWin o las puestas a mano en el ERP), sin repetir.
      var fotos = a.imagen ? [a.imagen] : [];
      (a.imagenes || []).forEach(function (u) { if (u && fotos.indexOf(u) < 0) fotos.push(u); });
      if (!fotos.length) fotos.push(SIN_FOTO);
      var specs = [['Código Ofipapel', a.codigo]];
      if (a.ref_proveedor) specs.push(['Ref. proveedor', a.ref_proveedor]);
      if (a.marca) specs.push(['Marca', a.marca]);
      if (a.fabricante && a.fabricante !== a.marca) specs.push(['Fabricante', a.fabricante]);
      if (a.ean) specs.push(['EAN', a.ean]);
      if (a.familia_nombre) specs.push(['Familia', a.familia_nombre]);
      specs.push(['IGIC', (a.igic != null ? Number(a.igic) + ' %' : '—') + (a.con_igic ? ' (incluido)' : ' (no incluido)')]);
      specs.push(['Disponibilidad', a.disponible ? 'En stock' : 'Consultar plazo']);
      abrirFichaDemo({
        id: a.codigo, title: a.nombre, brand: a.marca || 'Ofipapel', sku: a.codigo,
        price: Number(precioFinal(a)).toFixed(2).replace('.', ','),
        orig: enOferta(a) ? Number(a.precio).toFixed(2).replace('.', ',') : null,
        badge: enOferta(a) ? 'OFERTA' : (a.destacado ? 'DESTACADO' : null),
        img: fotos[0], thumbs: fotos, cat: a.familia_nombre || 'Catálogo',
        desc: texto(a.descripcion || a.descripcion_corta) || '<p>Sin descripción todavía.</p>',
        specs: specs.map(function (r) { return [esc(r[0]), esc(r[1])]; })
      });
      if (!a.con_igic) document.getElementById('pm-price').insertAdjacentHTML('beforeend', notaIgic());
      // Código y referencia del proveedor, bien visibles junto a la marca.
      document.getElementById('pm-sku').innerHTML = 'Cód. <b>' + esc(a.codigo) + '</b>'
        + (a.ref_proveedor ? '<span class="pm-sep">·</span>Ref. prov. <b>' + esc(a.ref_proveedor) + '</b>' : '');
      fichaReal(true, a);
      document.getElementById('pm-unit').textContent = a.disponible ? 'unidad/es · en stock' : 'unidad/es · consultar plazo';
      // Relacionados: misma familia
      var rel = document.getElementById('pm-related');
      rel.innerHTML = '';
      if (a.familia) rpc('web_publica_catalogo', { p_familia: a.familia, p_limite: 5 }).then(function (r) {
        rel.innerHTML = (r.articulos || []).filter(function (x) { return x.codigo !== a.codigo; }).slice(0, 4).map(function (x) {
          return '<div class="ptab-card" style="cursor:pointer" onclick="openProductModal(\'' + esc(x.codigo) + '\')">'
            + '<div class="ptab-img"><img src="' + esc(imagen(x)) + '" alt="' + esc(x.nombre) + '" loading="lazy"></div>'
            + '<div class="ptab-body"><p class="ptab-name">' + esc(x.nombre) + '</p>'
            + '<div class="ptab-price"><span class="cur">' + euros(precioFinal(x)) + '</span></div></div></div>';
        }).join('');
      }).catch(function () {});
    }).catch(function (e) { console.warn('[web]', e); alert('No se ha podido cargar el artículo. Inténtalo de nuevo.'); });
  };

  /* ── área de cliente: «Mis habituales» (6/12/2026) ─────────────
     DEMOSTRACIÓN: artículos y precios reales de la web, historial INVENTADO (veces, última compra, cantidad).
     Cuando haya cuentas de clientes, esto vendrá de sus compras de los últimos 12 meses (todos los canales,
     2 veces o más, solo artículos publicados) con el precio de la web de hoy. */
  var HAB_DEMO = [
    ['papel fotocopia a-4 100gr. navigator', 9, 5, 12], ['boligrafo bic cristal', 7, 20, 20],
    ['notas adhesivas post-it 76x76', 6, 6, 35], ['toner laser compatible hp (05-a)', 5, 1, 41],
    ['grapas q-office', 4, 5, 58], ['cinta adhesiva 19x20', 4, 6, 66],
    ['cinta correctora kores', 3, 4, 90], ['sobres ventana-izqda 115x225', 2, 1, 150]
  ];
  var habCargado = false;
  function fechaHace(dias) {
    var d = new Date(Date.now() - dias * 864e5);
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  }
  function filaHabitual(a, h) {
    return '<div class="hab-fila" data-codigo="' + esc(a.codigo) + '">'
      + '<img class="hab-img" src="' + esc(imagen(a)) + '" alt="" loading="lazy" onerror="this.src=\'' + SIN_FOTO + '\'">'
      + '<div class="hab-info"><button type="button" class="hab-nombre" onclick="openProductModal(\'' + esc(a.codigo) + '\')">' + esc(a.nombre) + '</button>'
      + '<div class="hab-meta">' + h[1] + ' veces en 12 meses · última: ' + fechaHace(h[3]) + '</div>'
      + '<div class="hab-precio">' + euros(precioFinal(a)) + notaIgic() + ' <span>/ ud</span></div></div>'
      + '<div class="hab-accion"><div class="hab-cant" role="group" aria-label="Cantidad">'
      + '<button type="button" aria-label="Una menos" onclick="habCant(this,-1)">−</button>'
      + '<input type="number" inputmode="numeric" min="1" max="999" value="' + h[2] + '" aria-label="Cantidad de ' + esc(a.nombre) + '">'
      + '<button type="button" aria-label="Una más" onclick="habCant(this,1)">+</button></div>'
      + '<button type="button" class="hab-anadir" onclick="habAnadir(this)">Añadir</button></div></div>';
  }
  window.cargarHabituales = function () {
    var cont = document.getElementById('hab-lista');
    if (!cont || habCargado) return;
    habCargado = true;
    Promise.all(HAB_DEMO.map(function (h) {
      return rpc('web_publica_catalogo', { p_buscar: h[0], p_limite: 6 }).then(function (r) {
        var arts = (r.articulos || []);
        return { a: arts.filter(function (x) { return x.imagen; })[0] || arts[0], h: h };
      }).catch(function () { return null; });
    })).then(function (res) {
      var vistos = {};
      res = res.filter(function (x) { if (!x || !x.a || vistos[x.a.codigo]) return false; vistos[x.a.codigo] = 1; return true; });
      if (!res.length) { cont.innerHTML = '<p class="hab-cargando">Todavía no hay artículos habituales.</p>'; habCargado = false; return; }
      cont.innerHTML = res.map(function (x) { return filaHabitual(x.a, x.h); }).join('');
      var n = document.getElementById('hab-num'); if (n) n.textContent = res.length;
    });
  };

  /* ── buscador ───────────────────────────────────────────────── */
  var busq = { q: '', desde: 0, total: 0, timer: null, pet: 0 };
  var ORDEN = { rel: 'relevancia', price_asc: 'precio', price_desc: 'precio_desc', nuevo: 'novedad', name: 'alfabetico' };
  function tarjetaBusqueda(a) {
    return '<div class="search-card" onclick="closeSearchModal();openProductModal(\'' + esc(a.codigo) + '\')">'
      + '<div class="search-card-img"><img src="' + esc(imagen(a)) + '" alt="' + esc(a.nombre) + '" loading="lazy" onerror="this.src=\'' + SIN_FOTO + '\'"></div>'
      + '<div class="search-card-body"><div class="search-card-brand">' + esc(a.marca || '') + '</div>'
      + '<div class="search-card-name">' + esc(a.nombre) + '</div>' + lineaRef(a, 'search-card-ref')
      + '<div class="search-card-price">' + (enOferta(a) ? '<span class="search-card-orig">' + euros(a.precio) + '</span>' : '')
      + euros(precioFinal(a)) + notaIgic() + '</div></div></div>';
  }
  function buscar(masResultados) {
    var grid = document.getElementById('search-results-grid');
    var countEl = document.getElementById('search-count');
    if (!masResultados) busq.desde = 0;
    var pet = ++busq.pet;
    var cat = window._searchCat;
    rpc('web_publica_catalogo', {
      p_buscar: busq.q || null,
      p_familia: cat && cat !== 'all' ? cat : null,
      p_orden: ORDEN[window._searchSort] || 'relevancia',
      p_solo_ofertas: !!busq.ofertas,
      p_limite: 24, p_desde: busq.desde
    }).then(function (r) {
      if (pet !== busq.pet) return; // llegó tarde: el cliente ya escribió otra cosa
      var arts = r.articulos || [];
      busq.total = r.total || 0;
      countEl.innerHTML = '<strong>' + busq.total.toLocaleString('es-ES') + '</strong> resultado' + (busq.total !== 1 ? 's' : '')
        + (busq.q ? ' para "' + esc(r.corregido || busq.q) + '"' : '')
        + (r.corregido ? '<br><small style="opacity:.8">No había nada con «' + esc(busq.q) + '»: te enseñamos lo de «' + esc(r.corregido) + '».</small>' : '')
        + (busq.titulo ? ' en <strong>' + esc(busq.titulo) + '</strong>' : '');
      var mas = document.getElementById('web-mas-resultados');
      if (mas) mas.remove();
      if (!masResultados) grid.innerHTML = '';
      var irA = busq.ir && !masResultados; busq.ir = false;
      if (!arts.length && !masResultados) {
        grid.innerHTML = '<div class="search-no-results" style="grid-column:1/-1"><h3>Sin resultados</h3>'
          + '<p>Prueba con otra palabra, la referencia o el código de barras. También podemos buscártelo: '
          + '<a href="tel:+34922753520">922 753 520</a>.</p></div>';
        if (irA) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      grid.insertAdjacentHTML('beforeend', arts.map(tarjetaBusqueda).join(''));
      if (irA) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
      busq.desde += arts.length;
      if (busq.desde < busq.total) {
        grid.insertAdjacentHTML('afterend', '<div id="web-mas-resultados" style="text-align:center;margin:24px 0">'
          + '<button class="btn-glass" type="button">Ver más resultados</button></div>');
        document.querySelector('#web-mas-resultados button').onclick = function () { buscar(true); };
      }
    }).catch(function (e) {
      console.warn('[web]', e);
      countEl.innerHTML = 'No se ha podido buscar ahora mismo. Inténtalo de nuevo.';
    });
  }
  // «Buscar» en el teclado: se cierra el teclado, se busca ya (sin esperar) y se baja a los artículos al llegar.
  window.searchSubmit = function () {
    var inp = document.getElementById('search-modal-q');
    if (inp) { inp.blur(); busq.q = (inp.value || '').trim(); }
    clearTimeout(busq.timer);
    busq.ir = true;
    buscar(false);
  };
  window.searchModalQuery = function (q) {
    busq.q = (q || '').trim();
    clearTimeout(busq.timer);
    busq.timer = setTimeout(function () { buscar(false); }, 250);
  };
  function pintarFiltrosFamilia(familias) {
    var cont = document.getElementById('search-filters');
    if (!cont || !familias || !familias.length) return;
    cont.innerHTML = '<span class="search-filter-pill active" onclick="searchFilterCat(this,\'all\')">Todos</span>'
      + familias.map(function (f) {
        return '<span class="search-filter-pill" onclick="searchFilterCat(this,\'' + esc(f.codigo) + '\')">' + esc(capital(f.nombre)) + '</span>';
      }).join('')
      + '<span class="search-filter-pill clear" onclick="searchFilterCat(this,\'all\')">✕ Limpiar</span>';
  }
  function capital(t) { t = String(t || '').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); }

  /* ── bloques de contenido (ERP → Web → Contenidos) ──────────── */
  function bloques(tipo) {
    return (ESTADO.portada.bloques || []).filter(function (b) { return b.tipo === tipo; });
  }
  function poner(el, html) {
    if (!el || !html) return;
    // Se compara el TEXTO: si dice lo mismo, se queda el de la página (que puede llevar resaltes propios).
    var t = document.createElement('div'); t.innerHTML = html;
    var norm = function (x) { return x.replace(/\s+/g, ' ').trim(); };
    if (norm(t.textContent) !== norm(el.textContent)) el.innerHTML = html;
  }
  function aplicarHero() {
    var h = bloques('hero')[0];
    if (!h) return;
    var copia = document.querySelector('#inicio .hero-copy');
    if (!copia) return;
    // Solo si cambia: reescribir el mismo título hace que Google lo cuente como pintado tarde (velocidad, 6/12/2026).
    poner(copia.querySelector('h1'), h.titulo && conResalte(h.titulo));
    poner(copia.querySelector('.hero-sub'), (h.subtitulo || h.texto) && conResalte(h.subtitulo || h.texto));
    var btns = copia.querySelectorAll('.hero-btns a');
    if (btns[0] && h.enlace_texto) { btns[0].textContent = h.enlace_texto; btns[0].href = urlSegura(h.enlace_url); }
    var d = h.datos || {};
    if (btns[1] && d.boton2_texto) { btns[1].textContent = d.boton2_texto; btns[1].href = urlSegura(d.boton2_url); btns[1].onclick = null; }
    if (h.imagen_url) {
      document.getElementById('inicio').style.background =
        'linear-gradient(90deg,rgba(10,43,14,.85),rgba(10,43,14,.35)),url("' + encodeURI(h.imagen_url) + '") center/cover';
    }
    if (d.variante) document.getElementById('inicio').dataset.variante = d.variante; // p. ej. «comando-central-v2»
  }
  function aplicarBanners() {
    var bs = bloques('banner').filter(function (b) { return b.imagen_url; });
    if (!bs.length) return;
    var slider = document.getElementById('promo-slider');
    var dots = document.getElementById('promo-dots');
    slider.innerHTML = bs.map(function (b, i) {
      var img = '<img src="' + esc(b.imagen_url) + '" alt="' + esc(b.titulo || 'Promoción') + '"' + (i ? ' loading="lazy"' : '') + '>';
      return '<div class="promo-slide' + (i ? '' : ' active') + '">'
        + (b.enlace_url ? '<a href="' + esc(urlSegura(b.enlace_url)) + '">' + img + '</a>' : img) + '</div>';
    }).join('');
    if (dots) {
      var cls = (dots.firstElementChild && dots.firstElementChild.className.replace(/\bactive\b/, '').trim()) || 'promo-dot';
      dots.innerHTML = bs.map(function (b, i) {
        return '<button class="' + cls + (i ? '' : ' active') + '" onclick="promoGoTo(' + i + ')" aria-label="Banner ' + (i + 1) + '"></button>';
      }).join('');
    }
  }
  function aplicarFaq() {
    var fs = bloques('faq');
    if (!fs.length) return;
    var cont = document.querySelector('#modal-faq .faq-content');
    if (!cont) return;
    var html = '', seccion = null;
    fs.forEach(function (f) {
      var s = (f.datos && f.datos.seccion) || 'Preguntas frecuentes';
      if (s !== seccion) { html += '<div class="faq-section-title">' + esc(s) + '</div>'; seccion = s; }
      html += '<div class="faq-item"><button class="faq-q" onclick="toggleFaq(this)">' + esc(f.titulo)
        + '<span class="faq-q-icon">+</span></button><div class="faq-a"><div class="faq-a-inner">' + texto(f.texto) + '</div></div></div>';
    });
    cont.innerHTML = html;
  }
  /* Catálogos (ERP → Web → Contenidos → «Catálogo»): si hay alguno publicado, sustituyen a los de la plantilla.
     El PDF solo se descarga cuando el cliente pulsa: no pesa en la carga de la portada. */
  function aplicarCatalogos() {
    var cs = bloques('catalogo');
    var grid = document.getElementById('cf-cat-grid');
    if (!cs.length || !grid) return;
    var ojo = '<svg class="ico" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
    var baja = '<svg class="ico" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></svg>';
    grid.innerHTML = cs.map(function (c) {
      var url = String(c.enlace || '');
      if (!/^(https:\/\/|catalogos\/)/.test(url)) return '';
      var pdf = /\.pdf(\?|$)/i.test(url);
      var etiqueta = (c.datos && c.datos.etiqueta) || '';
      return '<div class="cf-cat-card">'
        + (c.imagen ? '<img src="' + esc(c.imagen) + '" alt="' + esc(c.titulo) + '" loading="lazy">' : '')
        + '<div class="cf-cat-card-body">'
        + (etiqueta ? '<span class="cf-cat-card-badge">' + esc(etiqueta) + '</span>' : '')
        + '<div class="cf-cat-card-name">' + esc(c.titulo) + '</div>'
        + '<div class="cf-cat-card-meta">' + esc(c.subtitulo || '') + '</div>'
        + '<div class="cf-cat-card-btns">'
        + '<a class="cf-cat-card-btn online" href="' + esc(url) + '" target="_blank" rel="noopener">' + ojo + ' Ver online</a>'
        + (pdf ? '<a class="cf-cat-card-btn download" href="' + esc(url) + '" download>' + baja + ' Descargar</a>' : '')
        + '</div></div></div>';
    }).join('');
  }
  function aplicarTestimonios() {
    var sec = document.querySelector('.testi-section');
    if (!sec) return;
    var ts = bloques('testimonio');
    // Las opiniones de la plantilla son inventadas: con datos reales no se enseñan.
    if (!ts.length) { sec.hidden = true; return; }
    sec.hidden = false;
    var card = function (t) {
      var d = t.datos || {};
      var ini = (t.titulo || '?').split(/\s+/).map(function (p) { return p.charAt(0); }).join('').slice(0, 2).toUpperCase();
      var est = Math.max(1, Math.min(5, parseInt(d.estrellas || 5, 10)));
      return '<div class="testi-card"><div class="testi-stars">' + '&#9733;'.repeat(est) + '</div>'
        + '<p class="testi-text" title="' + esc(t.texto) + '">"' + esc(t.texto) + '"</p><div class="testi-author">'
        + '<div class="testi-avatar" style="background:linear-gradient(135deg,var(--gd),var(--g))">' + esc(ini) + '</div>'
        + '<div><div class="testi-name">' + esc(t.titulo) + '</div><div class="testi-role">' + esc(t.subtitulo || '') + '</div></div></div></div>';
    };
    // Dos filas con opiniones distintas (una sí, otra no); con menos de 6, una sola fila.
    var filas = ts.length < 6 ? [ts, []] : [ts.filter(function (_, i) { return i % 2 === 0; }), ts.filter(function (_, i) { return i % 2 === 1; })];
    var pistas = sec.querySelectorAll('.reel-track');
    pistas.forEach(function (tr, i) {
      var lista = filas[i] || [];
      var fila = tr.closest('.reel-row');
      if (!lista.length) { if (fila) fila.style.display = 'none'; return; }
      // Cada mitad tiene que ser más ancha que la pantalla, o el bucle deja un hueco: se repite lo que haga falta.
      var base = lista.map(card).join(''), mitad = base, veces = Math.ceil(1800 / (lista.length * 336));
      for (var k = 1; k < veces; k++) mitad += base;
      tr.innerHTML = mitad + mitad.replace(/<div class="testi-card">/g, '<div class="testi-card" aria-hidden="true">');
    });
    // Nota de Google: solo si está puesta en el ERP (ajustes.valoracion_google = {nota, total}); nunca inventada.
    var vg = (ESTADO.portada.ajustes || {}).valoracion_google;
    var num = sec.querySelector('.testi-score-num'), score = sec.querySelector('.testi-score');
    if (vg && vg.nota && num) {
      num.textContent = String(vg.nota).replace('.', ',');
      var pie = score.querySelector('div > div:last-child');
      if (pie) pie.textContent = vg.total ? 'Basado en ' + vg.total + ' opiniones en Google' : 'Valoración en Google';
    } else if (score) score.style.visibility = 'hidden';
    velocidadReel();
  }
  // Velocidad moderada y la misma en las dos filas, tengan las tarjetas que tengan.
  var REEL_PX_S = 28;
  function velocidadReel() {
    document.querySelectorAll('.reel-track').forEach(function (tr) {
      var mitad = tr.scrollWidth / 2;
      if (mitad > 0) tr.style.setProperty('--reel-dur', Math.round(mitad / REEL_PX_S) + 's');
    });
  }
  var reelTimer;
  window.addEventListener('resize', function () { clearTimeout(reelTimer); reelTimer = setTimeout(velocidadReel, 200); });
  function aplicarAviso() {
    var a = (ESTADO.portada.ajustes || {}).aviso_superior;
    if (!a || !a.publicado || !a.texto) return;
    var barra = document.createElement('div');
    barra.setAttribute('role', 'note');
    barra.style.cssText = 'background:var(--lime,#c6f432);color:#0a2b0e;text-align:center;font:600 .85rem Inter,sans-serif;padding:8px 16px;position:relative;z-index:50';
    barra.innerHTML = a.enlace ? '<a href="' + esc(urlSegura(a.enlace)) + '" style="color:inherit">' + esc(a.texto) + '</a>' : esc(a.texto);
    document.body.insertBefore(barra, document.body.firstChild);
  }

  /* ── categorías (árbol real de familias de GeminisWin) ─────────
     nivel 1 (65 Clasificación y archivo) → nivel 2 (6501 Archivadores) → familia del artículo.
     Las tarjetas de la plantilla se quedan con su diseño (nombre bonito, color, icono) y se enlazan
     a su código; la que no tiene artículos se esconde. */
  var CODIGO_CAT = { archivo: '65', papel: '55', escritura: '35', informatica: '83', mobiliario: '90', embalaje: '57',
    escolar: '20', blocs: '58', generales: '45', ofimatica: '70', servicios: '80', cintas: '50', visual: '75',
    dibujo: '15', entretenimiento: '12', actiu: '96', sobres: '56' };
  var ID_DE_CODIGO = {};
  Object.keys(CODIGO_CAT).forEach(function (k) { ID_DE_CODIGO[CODIGO_CAT[k]] = k; });
  function datosPlantilla(codigo) {
    var id = ID_DE_CODIGO[codigo];
    return (id && window.CATS_DATA && window.CATS_DATA[id]) || null;
  }
  function nombreCat(c) { var d = datosPlantilla(c.c); return (d && d.name) || c.n; }
  function catPorCodigo(codigo) {
    return (ESTADO.cats || []).filter(function (c) { return c.c === codigo; })[0] || null;
  }
  function plural(n) { return Number(n).toLocaleString('es-ES') + ' artículo' + (n === 1 ? '' : 's'); }

  // Abre el buscador con los artículos de una categoría o subcategoría (o con las ofertas).
  window.abrirCategoriaWeb = function (codigos, titulo, ofertas) {
    if (typeof closeCategoryPage === 'function') try { closeCategoryPage(); } catch (e) { /* no estaba abierta */ }
    window._searchCat = codigos || 'all';
    busq.titulo = titulo || '';
    busq.ofertas = !!ofertas;
    document.querySelectorAll('.search-filter-pill').forEach(function (p) {
      // Se marca la categoría exacta o, si es una subcategoría (p. ej. 6501), su categoría madre (65).
      var pc = p.getAttribute('data-codigo'), primero = String(codigos || 'all').split(',')[0];
      p.classList.toggle('active', pc === (codigos || 'all') || (pc && pc !== 'all' && primero.indexOf(pc) === 0));
    });
    var inp = document.getElementById('search-modal-q');
    if (inp) inp.value = '';
    openSearchModal('');
  };
  // Al cerrar el buscador se quita el filtro, para que la siguiente búsqueda sea en todo el catálogo.
  var cerrarBuscadorPlantilla = window.closeSearchModal;
  window.closeSearchModal = function () {
    window._searchCat = 'all'; busq.titulo = ''; busq.ofertas = false;
    document.querySelectorAll('.search-filter-pill').forEach(function (p) { p.classList.toggle('active', p.getAttribute('data-codigo') === 'all'); });
    return cerrarBuscadorPlantilla.apply(this, arguments);
  };
  var filtroPlantilla = window.searchFilterCat;
  window.searchFilterCat = function (el, cat) { busq.titulo = ''; busq.ofertas = false; return filtroPlantilla(el, cat); };

  var paginaCategoriaDemo = window.openCategoryPage;
  window.openCategoryPage = function (id) {
    if (!ESTADO.cats) return paginaCategoriaDemo(id);
    if (id === 'az') return window.abrirCategoriaWeb('all', 'Ofertas', true);
    var c = catPorCodigo(CODIGO_CAT[id] || id);
    if (!c) return;
    var d = datosPlantilla(c.c) || {};
    var color = d.color || '#33B540';
    document.getElementById('cat-page-hero').innerHTML =
      '<div class="cat-page-pill" style="background:' + color + '22;border:1px solid ' + color + '66;color:' + color + '">' + plural(c.t) + '</div>'
      + '<h1>' + esc(nombreCat(c)) + '</h1>'
      + (d.desc ? '<p class="cat-page-desc">' + esc(d.desc) + '</p>' : '')
      + '<p style="margin-top:14px"><a href="#" class="btn-glass" data-todo="1">Ver todo ' + esc(nombreCat(c)) + '</a></p>';
    var flecha = '<svg class="subcat-card-arrow" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>';
    var grid = document.getElementById('cat-page-grid');
    grid.innerHTML = c.s.map(function (s, i) {
      // Con foto (subfamilia o un artículo suyo): recuadro con la foto; sin foto, el icono de siempre.
      var foto = /^https:\/\//.test(s.f || '') ? s.f : '';
      return '<a href="#" class="subcat-card' + (foto ? ' subcat-con-foto' : '') + '" data-i="' + i + '" style="--cc:' + color + '">'
        + (foto
          ? '<span class="subcat-foto"><img src="' + esc(foto) + '" alt="" loading="lazy" decoding="async" onerror="this.closest(\'.subcat-card\').classList.remove(\'subcat-con-foto\');this.parentNode.remove()"></span>'
          : '')
        + '<div class="subcat-card-icon" style="background:' + color + '1a;color:' + color + '"><svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg></div>'
        + '<span class="subcat-card-name">' + esc(s.n) + ' <small>(' + s.t + ')</small></span>' + flecha + '</a>';
    }).join('');
    grid.classList.toggle('con-fotos', c.s.some(function (s) { return /^https:\/\//.test(s.f || ''); }));
    grid.querySelectorAll('.subcat-card').forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); var s = c.s[+a.dataset.i]; window.abrirCategoriaWeb(s.c, s.n); };
    });
    document.querySelector('#cat-page-hero [data-todo]').onclick = function (e) { e.preventDefault(); window.abrirCategoriaWeb(c.c, nombreCat(c)); };
    document.getElementById('modal-category').classList.add('open');
    document.body.classList.add('cat-modal-open');
    document.body.style.overflow = 'hidden';
  };

  function pintarCategorias() {
    var cats = ESTADO.cats || [];
    // Tarjetas de portada: nº de artículos real; fuera las que no tienen ninguno.
    document.querySelectorAll('#categorias .cat-card').forEach(function (card) {
      var m = /openCategoryPage\('([^']+)'\)/.exec(card.getAttribute('onclick') || '');
      if (!m || m[1] === 'az') return;
      var c = catPorCodigo(CODIGO_CAT[m[1]]);
      if (!c) { card.style.display = 'none'; return; }
      var cuenta = card.querySelector('.cat-count');
      if (cuenta) cuenta.textContent = plural(c.t);
      // Se puede abrir con el teclado (Tab + Intro/Espacio) y el lector de pantalla lee nombre y nº de artículos.
      if (!card.hasAttribute('tabindex')) {
        card.setAttribute('tabindex', '0');
        card.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); card.click(); }
        });
      }
      var nom = card.querySelector('.cat-name');
      if (nom) card.setAttribute('aria-label', nom.textContent.trim() + ', ' + plural(c.t));
      // Foto real de la categoría (la elegida en el ERP o la de un artículo suyo). Sin foto, se ve el icono.
      var vieja = card.querySelector('.cat-foto');
      if (vieja) vieja.remove();
      if (c.f && /^https:\/\//.test(c.f)) {
        var img = document.createElement('img');
        img.className = 'cat-foto'; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
        img.onload = function () { card.classList.add('foto-lista'); };
        img.onerror = function () { this.remove(); card.classList.remove('con-foto', 'foto-lista'); };
        card.classList.remove('foto-lista');
        img.src = c.f;
        card.appendChild(img); card.classList.add('con-foto');
      } else card.classList.remove('con-foto');
    });
    // Menú «Todas las categorías» (ordenador).
    var izq = document.querySelector('#cat-flyout .cat-fly-left ul');
    var der = document.querySelector('#cat-flyout .cat-fly-right');
    if (izq && der && cats.length) {
      izq.innerHTML = '<li data-cat="of" class="active"><a href="#">Ofertas</a></li>' + cats.map(function (c) {
        return '<li data-cat="' + esc(c.c) + '"><a href="#">' + esc(nombreCat(c)) + '</a></li>';
      }).join('');
      der.innerHTML = '<div class="cat-fly-content active" data-cat="of"><div class="cat-fly-head">Ofertas</div><a href="#" data-ofertas="1">Ver todas las ofertas</a></div>'
        + cats.map(function (c) {
          return '<div class="cat-fly-content" data-cat="' + esc(c.c) + '"><div class="cat-fly-head">' + esc(nombreCat(c)) + '</div>'
            + '<a href="#" data-cod="' + esc(c.c) + '" data-tit="' + esc(nombreCat(c)) + '"><strong>Ver todo (' + c.t + ')</strong></a>'
            + c.s.map(function (s) { return '<a href="#" data-cod="' + esc(s.c) + '" data-tit="' + esc(s.n) + '">' + esc(s.n) + '</a>'; }).join('')
            + '</div>';
        }).join('');
      izq.querySelectorAll('li').forEach(function (li) {
        function activar() {
          izq.querySelectorAll('li').forEach(function (x) { x.classList.toggle('active', x === li); });
          der.querySelectorAll('.cat-fly-content').forEach(function (x) { x.classList.toggle('active', x.dataset.cat === li.dataset.cat); });
        }
        li.addEventListener('mouseenter', activar);
        li.addEventListener('click', function (e) { e.preventDefault(); activar(); });
      });
      der.addEventListener('click', function (e) {
        var a = e.target.closest('a');
        if (!a) return;
        e.preventDefault();
        document.getElementById('cat-flyout').classList.remove('open');
        if (a.dataset.ofertas) window.abrirCategoriaWeb('all', 'Ofertas', true);
        else window.abrirCategoriaWeb(a.dataset.cod, a.dataset.tit);
      });
    }
    // Menú de categorías del móvil.
    var mob = document.querySelector('.mob-cats');
    if (mob && cats.length) {
      // Cada categoría con su foto (o su inicial si aún no tiene), nombre, nº de productos y flecha.
      var CHEV = '<span class="mc-chev" aria-hidden="true"><svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg></span>';
      var miniatura = function (url, nombre, clase) {
        var ini = esc((nombre || '?').trim().charAt(0).toUpperCase());
        return /^https:\/\//.test(url || '')
          ? '<span class="' + clase + '"><img src="' + esc(url) + '" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'mc-ini\');this.parentNode.textContent=\'' + ini + '\'"></span>'
          : '<span class="' + clase + ' mc-ini">' + ini + '</span>';
      };
      mob.innerHTML = '<div class="mc-titulo">Categorías</div>'
        + '<div class="mob-cat-item mc-ofertas"><button class="mob-cat-head" data-ofertas="1">'
        + '<span class="mc-foto mc-ico" aria-hidden="true"><svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1.5"/></svg></span>'
        + '<span class="mc-txt"><b>Ofertas</b><small>Precios rebajados</small></span>' + CHEV + '</button></div>'
        + cats.map(function (c, i) {
          var n = nombreCat(c);
          return '<div class="mob-cat-item" style="--i:' + Math.min(i + 1, 14) + '"><button class="mob-cat-head" aria-expanded="false">'
            + miniatura(c.f, n, 'mc-foto')
            + '<span class="mc-txt"><b>' + esc(n) + '</b><small>' + (c.t || 0).toLocaleString('es-ES') + ' productos</small></span>' + CHEV
            + '</button><div class="mob-cat-body"><div class="mc-sub">'
            + '<a href="#" class="mc-todo" data-cod="' + esc(c.c) + '" data-tit="' + esc(n) + '">Ver todo<span>' + (c.t || 0).toLocaleString('es-ES') + '</span></a>'
            + c.s.map(function (s) { return '<a href="#" data-cod="' + esc(s.c) + '" data-tit="' + esc(s.n) + '">' + miniatura(s.f, s.n, 'mc-mini') + '<span class="mc-subn">' + esc(s.n) + '</span></a>'; }).join('')
            + '</div></div></div>';
        }).join('');
      mob.addEventListener('click', function (e) {
        var head = e.target.closest('.mob-cat-head');
        if (head && head.dataset.ofertas) { cerrarMenuMovil(); window.abrirCategoriaWeb('all', 'Ofertas', true); return; }
        if (head) {
          var body = head.nextElementSibling, abierto = body.classList.contains('open');
          mob.querySelectorAll('.mob-cat-body,.mob-cat-head').forEach(function (b) { b.classList.remove('open'); if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false'); });
          if (!abierto) { body.classList.add('open'); head.classList.add('open'); head.setAttribute('aria-expanded', 'true'); }
          return;
        }
        var a = e.target.closest('a[data-cod]');
        if (a) { e.preventDefault(); cerrarMenuMovil(); window.abrirCategoriaWeb(a.dataset.cod, a.dataset.tit); }
      });
    }
    // Filtros del buscador: las categorías principales.
    var filtros = document.getElementById('search-filters');
    if (filtros && cats.length) {
      filtros.innerHTML = '<span class="search-filter-pill active" data-codigo="all" onclick="searchFilterCat(this,\'all\')">Todos</span>'
        + cats.map(function (c) {
          return '<span class="search-filter-pill" data-codigo="' + esc(c.c) + '" onclick="searchFilterCat(this,\'' + esc(c.c) + '\')">' + esc(nombreCat(c)) + '</span>';
        }).join('');
    }
  }
  function cerrarMenuMovil() {
    ['mob-panel', 'mob-overlay'].forEach(function (id) { var el = document.getElementById(id); if (el) el.classList.remove('open'); });
  }

  /* ── arranque ───────────────────────────────────────────────── */
  function arrancar() {
    // Enlace directo a un artículo (/?p=CÓDIGO): lo usan las páginas estáticas de producto (seo/).
    var pDirecto = new URLSearchParams(location.search).get('p');
    if (pDirecto && /^[\w.\-]{1,30}$/.test(pDirecto)) {
      setTimeout(function () { try { window.openProductModal(pDirecto); } catch (e) { console.warn('[web] ?p=', e); } }, 0);
    }
    rpc('web_publica_portada').then(function (p) {
      ESTADO.portada = p || {};
      ESTADO.conIgic = !!(p.ajustes && p.ajustes.precio_con_igic);
      var tabs = document.querySelectorAll('.ptab-tab');
      if (tabs[1]) tabs[1].textContent = 'Destacados';
      rellenarCarrusel(0, p.novedades || [], 'NUEVO', 'Pronto habrá novedades.');
      rellenarCarrusel(1, p.destacados || [], null, 'Pronto habrá artículos destacados.');
      pintarFiltrosFamilia(p.familias);
      rpc('web_publica_categorias').then(function (c) {
        ESTADO.cats = c || [];
        try { pintarCategorias(); } catch (e) { console.warn('[web] categorías', e); }
      }).catch(function (e) { console.warn('[web] categorías', e); });
      [aplicarHero, aplicarBanners, aplicarFaq, aplicarTestimonios, aplicarCatalogos, aplicarAviso].forEach(function (f) {
        try { f(); } catch (e) { console.warn('[web]', f.name, e); }
      });
      return rpc('web_publica_catalogo', { p_solo_ofertas: true, p_limite: 12, p_orden: 'novedad' });
    }).then(function (r) {
      rellenarCarrusel(2, (r && r.articulos) || [], 'OFERTA', 'Este mes no hay promociones activas.');
    }).catch(function (e) {
      console.warn('[web] No se han podido cargar los datos; se queda la demostración.', e);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { velocidadReel(); arrancar(); });
  else { velocidadReel(); arrancar(); }
})();
