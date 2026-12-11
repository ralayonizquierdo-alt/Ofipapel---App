/* Medición de acciones en Google Analytics 4.
   No envía NADA por sí mismo: todo pasa por window.medirEvento (js/cookies.js), que solo manda el
   evento si la persona aceptó «Estadísticas» y si el sitio tiene WEB_GA_ID. Nunca se mide texto
   que pueda identificar a alguien (ni nombres, ni teléfonos, ni correos escritos en formularios).

   Eventos (nombres recomendados de GA4 donde existen):
     view_item          · abre la ficha de un artículo            {item_id}
     view_item_list     · abre una categoría / subcategoría        {item_list_name}
     search             · busca algo (tras dejar de escribir)      {search_term}
     begin_checkout     · pulsa «Comprar»
     abrir_presupuesto  · abre el formulario de presupuesto
     generate_lead      · envía presupuesto o contacto             {tipo}
     contacto_whatsapp / contacto_telefono / contacto_email · pulsa un enlace de WhatsApp, teléfono o correo
     como_llegar        · pulsa «Cómo llegar» de una tienda
     descarga_catalogo  · descarga un PDF                          {archivo} */
(function () {
  'use strict';
  function medir(n, d) { if (typeof window.medirEvento === 'function') window.medirEvento(n, d); }

  // Envuelve una función global sin cambiar lo que hace. Si no existe en esta página, no pasa nada.
  function envolver(nombre, antes) {
    var orig = window[nombre];
    if (typeof orig !== 'function' || orig._medida) return;
    var nueva = function () {
      try { antes.apply(this, arguments); } catch (e) { /* medir nunca rompe la web */ }
      return orig.apply(this, arguments);
    };
    nueva._medida = true;
    window[nombre] = nueva;
  }

  var tBusqueda = null, ultima = '';
  function preparar() {
    envolver('openProductModal', function (dato) {
      if (typeof dato === 'string') medir('view_item', { item_id: dato });
      else if (dato && dato.id) medir('view_item', { item_id: String(dato.id) });
    });
    envolver('abrirCategoriaWeb', function (codigos, titulo, ofertas) {
      medir('view_item_list', { item_list_name: ofertas ? 'Ofertas' : String(titulo || codigos || 'Todo').slice(0, 80) });
    });
    envolver('searchModalQuery', function (q) {
      q = String(q || '').trim().toLowerCase();
      clearTimeout(tBusqueda);
      if (q.length < 3) return;
      // Solo cuando deja de escribir 1,5 s; y no se repite la misma búsqueda.
      tBusqueda = setTimeout(function () {
        if (q !== ultima && !/@|\d{6,}/.test(q)) { ultima = q; medir('search', { search_term: q.slice(0, 60) }); }
      }, 1500);
    });
    envolver('coOpen', function () { medir('begin_checkout'); });
    envolver('openPresupuestoModal', function () { medir('abrir_presupuesto'); });
    envolver('presSubmit', function () {
      var chk = document.getElementById('pres-privacy-chk');
      if (chk && chk.checked) medir('generate_lead', { tipo: 'presupuesto' });
    });
    envolver('submitContactForm', function () { medir('generate_lead', { tipo: 'contacto' }); });
  }

  // Enlaces: un solo escuchador para toda la página (sirve también para lo que se pinta después).
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    var donde = (a.closest('[id]') || {}).id || '';
    if (/^https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)/i.test(h)) medir('contacto_whatsapp', { ubicacion: donde });
    else if (/^tel:/i.test(h)) medir('contacto_telefono', { ubicacion: donde });
    else if (/^mailto:/i.test(h)) medir('contacto_email', { ubicacion: donde });
    else if (/google\.[a-z.]+\/maps|maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(h)) { var m = /[?&]q=([^&]+)/.exec(h); medir('como_llegar', { tienda: m ? decodeURIComponent(m[1].replace(/\+/g, ' ')).slice(0, 60) : donde }); }
    else if (/\.pdf(\?|#|$)/i.test(h)) medir('descarga_catalogo', { archivo: h.split('/').pop().split('?')[0].slice(0, 80) });
  }, true);

  // datos.js redefine algunas funciones al cargar: se envuelve cuando ya está todo.
  if (document.readyState === 'complete') preparar(); else window.addEventListener('load', preparar);
})();
