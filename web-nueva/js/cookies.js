/* Aviso de cookies "¡Hola! Somos las cookies".
   - Hasta que la persona elige, NO se carga nada de terceros (los mapas de Google ponen cookies).
   - Aceptar y Rechazar pesan lo mismo, como pide la Agencia de Protección de Datos.
   - La elección se guarda 12 meses en este navegador (clave "ofipapel_cookies") y se puede
     cambiar cuando se quiera desde "Configurar cookies" (pie de página).
   - Un mapa concreto se puede ver aunque se haya rechazado, pulsando su botón "Ver mapa". */
(function () {
  'use strict';
  var CLAVE = 'ofipapel_cookies', VERSION = 1, VIGENCIA_MS = 365 * 24 * 3600 * 1000;

  function leer() {
    try {
      var d = JSON.parse(localStorage.getItem(CLAVE) || 'null');
      if (!d || d.v !== VERSION || !d.fecha || Date.now() - new Date(d.fecha).getTime() > VIGENCIA_MS) return null;
      return d;
    } catch (e) { return null; }
  }
  function guardar(mapas) {
    var d = { v: VERSION, mapas: !!mapas, fecha: new Date().toISOString() };
    try { localStorage.setItem(CLAVE, JSON.stringify(d)); } catch (e) { /* modo privado: vale para esta visita */ }
    aplicar(d);
    cerrar();
  }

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
    if (d && d.mapas) document.querySelectorAll('iframe[data-cookie-src]').forEach(cargarMapa);
  }

  // ── Aviso ────────────────────────────────────────────────────────────────
  var GALLETA = '<svg class="ck-galleta" viewBox="0 0 64 64" aria-hidden="true">'
    + '<path d="M32 4a28 28 0 1 0 28 28 8 8 0 0 1-8-8 8 8 0 0 1-8-8 8 8 0 0 1-4-8 8 8 0 0 1-8-4z" fill="#E0A85A"/>'
    + '<path d="M32 4a28 28 0 1 0 28 28 8 8 0 0 1-8-8 8 8 0 0 1-8-8 8 8 0 0 1-4-8 8 8 0 0 1-8-4z" fill="none" stroke="#B9782F" stroke-width="2.5"/>'
    + '<circle cx="21" cy="24" r="3.6" fill="#5B3A1A"/><circle cx="18" cy="40" r="3" fill="#5B3A1A"/><circle cx="31" cy="34" r="3.4" fill="#5B3A1A"/>'
    + '<circle cx="30" cy="50" r="3" fill="#5B3A1A"/><circle cx="44" cy="44" r="3.6" fill="#5B3A1A"/><circle cx="34" cy="17" r="2.4" fill="#5B3A1A"/>'
    + '<circle cx="26" cy="29" r="1" fill="#F4D29C"/><circle cx="40" cy="36" r="1" fill="#F4D29C"/></svg>';
  var caja = null;

  function crear() {
    caja = document.createElement('div');
    caja.id = 'aviso-cookies';
    caja.setAttribute('role', 'dialog');
    caja.setAttribute('aria-labelledby', 'ck-titulo');
    caja.setAttribute('aria-describedby', 'ck-texto');
    caja.innerHTML =
      '<div class="ck-cabeza">' + GALLETA + '<div><div class="ck-titulo" id="ck-titulo">¡Hola! Somos las cookies</div>'
      + '<p class="ck-texto" id="ck-texto">Usamos solo las imprescindibles para que la web funcione. Si nos dejas, también '
      + 'mostramos los <strong>mapas de Google</strong> de nuestras tiendas, que ponen sus propias cookies. '
      + '<a href="#" data-ck="politica">Más información</a></p></div></div>'
      + '<div class="ck-ajustes" hidden>'
      + '  <label class="ck-fila"><span><b>Imprescindibles</b><small>Recuerdan tu idioma y esta elección. Siempre activas.</small></span>'
      + '    <input type="checkbox" checked disabled><i class="ck-sw" aria-hidden="true"></i></label>'
      + '  <label class="ck-fila"><span><b>Mapas de Google</b><small>Para ver dónde están nuestras tiendas.</small></span>'
      + '    <input type="checkbox" id="ck-mapas"><i class="ck-sw" aria-hidden="true"></i></label>'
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
      if (q === 'aceptar') guardar(true);
      else if (q === 'rechazar') guardar(false);
      else if (q === 'guardar') guardar(document.getElementById('ck-mapas').checked);
      else if (q === 'configurar') modoAjustes(true);
      else if (q === 'politica') { e.preventDefault(); if (typeof window.openLegalModal === 'function') window.openLegalModal('modal-cookies'); }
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
    var d = leer();
    document.getElementById('ck-mapas').checked = !!(d && d.mapas);
    modoAjustes(!!ajustes);
    caja.classList.remove('ck-fuera');
    requestAnimationFrame(function () { caja.classList.add('ck-visible'); });
  }
  function cerrar() {
    if (!caja) return;
    caja.classList.remove('ck-visible'); caja.classList.add('ck-fuera');
  }
  window.abrirAjustesCookies = function () { abrir(true); };

  function arrancar() {
    prepararMapas();
    var d = leer();
    if (d) aplicar(d); else setTimeout(function () { abrir(false); }, 900);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})();
