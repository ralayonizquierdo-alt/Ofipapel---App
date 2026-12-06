/* Aviso de cookies "¡Hola! Somos las cookies" — en todas las páginas.
   - Hasta que la persona elige, NO se carga nada de terceros: ni Google Analytics ni los mapas de Google.
   - Aceptar y Rechazar pesan lo mismo, como pide la Agencia de Protección de Datos (guía de cookies 2023).
   - La elección se guarda 12 meses en este navegador (clave "ofipapel_cookies") y se cambia cuando se
     quiera desde "Configurar cookies" (pie de página). Retirar el permiso borra las cookies de Analytics.
   - Analytics solo existe si el despliegue define WEB_GA_ID (js/ga-id.js, ver generar-config.sh).
     Sin él, el aviso no menciona estadísticas.
   - Un mapa concreto se puede ver aunque se haya rechazado, pulsando su botón "Ver mapa". */
(function () {
  'use strict';
  var CLAVE = 'ofipapel_cookies', VERSION = 2, VIGENCIA_MS = 365 * 24 * 3600 * 1000;
  var GA_ID = /^G-[A-Z0-9]{4,20}$/.test(window.WEB_GA_ID || '') ? window.WEB_GA_ID : '';

  function leer() {
    try {
      var d = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (!d || d.v !== VERSION || !d.fecha || Date.now() - new Date(d.fecha).getTime() > VIGENCIA_MS) return null;
      return d;
    } catch (e) { return null; }
  }
  function guardar(mapas, estadisticas) {
    var antes = leer();
    var d = { v: VERSION, mapas: !!mapas, estadisticas: !!(estadisticas && GA_ID), fecha: new Date().toISOString() };
    try { localStorage.setItem(CLAVE, JSON.stringify(d)); } catch (e) { /* modo privado: vale para esta visita */ }
    if (antes && antes.estadisticas && !d.estadisticas) retirarAnalytics();
    aplicar(d);
    cerrar();
  }

  // ── Google Analytics 4 (solo con permiso) ────────────────────────────────
  var gaCargado = false;
  function cargarAnalytics() {
    if (!GA_ID || gaCargado) return;
    gaCargado = true;
    window['ga-disable-' + GA_ID] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
  }
  function retirarAnalytics() {
    if (!GA_ID) return;
    window['ga-disable-' + GA_ID] = true;
    if (window.gtag) window.gtag('consent', 'update', { analytics_storage: 'denied' });
    // Borra _ga y _ga_XXXX en este dominio y en el dominio "padre" (.ofipapel.net)
    var partes = location.hostname.split('.'), dominios = [location.hostname];
    for (var i = 1; i < partes.length - 1; i++) dominios.push('.' + partes.slice(i).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (/^_ga(_|$)|^_gid$|^_gat/.test(n)) {
        dominios.forEach(function (dm) { document.cookie = n + '=; Max-Age=0; path=/; domain=' + dm; });
        document.cookie = n + '=; Max-Age=0; path=/';
      }
    });
  }
  // Para que otras partes de la web puedan medir acciones (añadir al carrito, etc.) sin saltarse el permiso.
  window.medirEvento = function (nombre, datos) {
    var d = leer();
    if (gaCargado && d && d.estadisticas && window.gtag) window.gtag('event', nombre, datos || {});
  };

  // ── Mapas ────────────────────────────────────────────────────────────────
  function cargarMapa(ifr) {
    if (ifr.getAttribute('src')) return;
    ifr.setAttribute('src', ifr.getAttribute('data-cookie-src'));
    var tapa = ifr.parentNode.querySelector('.cookie-mapa');
    if (tapa) tapa.remove();
  }
  function prepararMapas() {
    document.querySelectorAll('iframe[data-cookie-src]').forEach(function (ifr) {
      var padre = ifr.parentNode;
      if (padre.querySelector('.cookie-mapa')) return;
      if (getComputedStyle(padre).position === 'static') padre.style.position = 'relative';
      var tapa = document.createElement('div');
      tapa.className = 'cookie-mapa';
      tapa.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>'
        + '<button type="button">Ver mapa</button><small>Lo muestra Google, que usa sus propias cookies</small>';
      tapa.querySelector('button').addEventListener('click', function (e) { e.stopPropagation(); cargarMapa(ifr); });
      padre.appendChild(tapa);
    });
  }
  function aplicar(d) {
    if (!d) return;
    if (d.mapas) document.querySelectorAll('iframe[data-cookie-src]').forEach(cargarMapa);
    if (d.estadisticas) cargarAnalytics();
  }

  // ── Aviso ────────────────────────────────────────────────────────────────
  var GALLETA = '<svg class="ck-galleta" viewBox="0 0 64 64" aria-hidden="true">'
    + '<path d="M32 4a28 28 0 1 0 28 28 8 8 0 0 1-8-8 8 8 0 0 1-8-8 8 8 0 0 1-4-8 8 8 0 0 1-8-4z" fill="#E0A85A"/>'
    + '<path d="M32 4a28 28 0 1 0 28 28 8 8 0 0 1-8-8 8 8 0 0 1-8-8 8 8 0 0 1-4-8 8 8 0 0 1-8-4z" fill="none" stroke="#B9782F" stroke-width="2.5"/>'
    + '<circle cx="21" cy="24" r="3.6" fill="#5B3A1A"/><circle cx="18" cy="40" r="3" fill="#5B3A1A"/><circle cx="31" cy="34" r="3.4" fill="#5B3A1A"/>'
    + '<circle cx="30" cy="50" r="3" fill="#5B3A1A"/><circle cx="44" cy="44" r="3.6" fill="#5B3A1A"/><circle cx="34" cy="17" r="2.4" fill="#5B3A1A"/>'
    + '<circle cx="26" cy="29" r="1" fill="#F4D29C"/><circle cx="40" cy="36" r="1" fill="#F4D29C"/></svg>';
  var caja = null;

  function fila(id, titulo, texto, fija) {
    return '<label class="ck-fila"><span><b>' + titulo + '</b><small>' + texto + '</small></span>'
      + '<input type="checkbox"' + (fija ? ' checked disabled' : ' id="' + id + '"') + '><i class="ck-sw" aria-hidden="true"></i></label>';
  }
  function crear() {
    var texto = GA_ID
      ? 'Usamos las imprescindibles para que la web funcione. Si nos dejas, también usamos <strong>estadísticas</strong> (Google Analytics) para saber qué se visita y mejorar, y mostramos los <strong>mapas de Google</strong> de nuestras tiendas. '
      : 'Usamos solo las imprescindibles para que la web funcione. Si nos dejas, también mostramos los <strong>mapas de Google</strong> de nuestras tiendas, que ponen sus propias cookies. ';
    caja = document.createElement('div');
    caja.id = 'aviso-cookies';
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-labelledby', 'ck-titulo');
    caja.setAttribute('aria-describedby', 'ck-texto');
    caja.innerHTML =
      '<div class="ck-cabeza">' + GALLETA + '<div><div class="ck-titulo" id="ck-titulo">¡Hola! Somos las cookies</div>'
      + '<p class="ck-texto" id="ck-texto">' + texto + '<a href="cookies.html" data-ck="politica">Más información</a></p></div></div>'
      + '<div class="ck-ajustes" hidden>'
      + fila('', 'Imprescindibles', 'Recuerdan tu idioma y esta elección. Siempre activas.', true)
      + (GA_ID ? fila('ck-estadisticas', 'Estadísticas', 'Google Analytics: cuántas visitas hay y qué se mira. Sin publicidad.', false) : '')
      + fila('ck-mapas', 'Mapas de Google', 'Para ver dónde están nuestras tiendas.', false)
      + '</div>'
      + '<div class="ck-botones">'
      + '  <button type="button" class="ck-btn" data-ck="rechazar">Rechazar</button>'
      + '  <button type="button" class="ck-btn" data-ck="aceptar">Aceptar</button>'
      + '  <button type="button" class="ck-btn" data-ck="guardar" hidden>Guardar mi elección</button>'
      + '</div>'
      + '<button type="button" class="ck-config" data-ck="configurar">Configurar</button>';
    caja.addEventListener('click', function (e) {
      var a = e.target.closest('[data-ck]'); if (!a) return;
      var q = a.getAttribute('data-ck');
      if (q === 'aceptar') guardar(true, true);
      else if (q === 'rechazar') guardar(false, false);
      else if (q === 'guardar') {
        var est = document.getElementById('ck-estadisticas');
        guardar(document.getElementById('ck-mapas').checked, est && est.checked);
      }
      else if (q === 'configurar') modoAjustes(true);
      else if (q === 'politica' && typeof window.openLegalModal === 'function' && document.getElementById('modal-cookies')) {
        e.preventDefault(); window.openLegalModal('modal-cookies');
      }
    });
    document.body.appendChild(caja);
  }
  function modoAjustes(si) {
    caja.querySelector('.ck-ajustes').hidden = !si;
    caja.querySelector('[data-ck="guardar"]').hidden = !si;
    caja.querySelector('[data-ck="configurar"]').hidden = si;
    caja.classList.toggle('ck-abierto', si);
  }
  function abrir(ajustes) {
    if (!caja) crear();
    var d = leer(), est = document.getElementById('ck-estadisticas');
    document.getElementById('ck-mapas').checked = !!(d && d.mapas);
    if (est) est.checked = !!(d && d.estadisticas);
    modoAjustes(!!ajustes);
    caja.classList.remove('ck-fuera');
    requestAnimationFrame(function () { caja.classList.add('ck-visible'); });
  }
  function cerrar() {
    if (!caja) return;
    caja.classList.remove('ck-visible'); caja.classList.add('ck-fuera');
  }
  window.abrirAjustesCookies = function () { abrir(true); };

  function enlacePie() {
    // Páginas sin el enlace "Configurar cookies" en el pie: se añade junto a "Política de Cookies".
    if (document.querySelector('[onclick*="abrirAjustesCookies"]')) return;
    var pol = Array.prototype.find.call(document.querySelectorAll('footer a'), function (a) { return /cookies/i.test(a.textContent); });
    if (!pol) return;
    var a = document.createElement('a');
    a.href = '#'; a.textContent = 'Configurar cookies';
    a.addEventListener('click', function (e) { e.preventDefault(); abrir(true); });
    var li = pol.closest('li');
    if (li) { var nuevo = document.createElement('li'); nuevo.appendChild(a); li.after(nuevo); }
    else { a.className = pol.className; pol.after(document.createTextNode(' · '), a); }
  }

  function arrancar() {
    if (!document.querySelector('.mob-bottom-nav')) document.documentElement.classList.add('ck-sin-barra');
    prepararMapas();
    enlacePie();
    var d = leer();
    if (d) aplicar(d); else setTimeout(function () { abrir(false); }, 900);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
