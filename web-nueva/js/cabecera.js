/* Cabecera "Comando Central" — PRUEBA (solo con ?cabecera=comando).
   - El titular entra letra a letra y luego queda con un degradado que se mueve.
   - La "terminal" escribe búsquedas de ejemplo; al pulsarla abre el buscador de verdad.
   - Las cifras (total y por categoría) salen del ERP, nunca inventadas. */
(function () {
  'use strict';
  if (!document.documentElement.classList.contains('cab-comando')) return;
  var RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var h1 = document.getElementById('cc-h1');
  var fmt = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };

  // Titular
  var lineas = h1.querySelectorAll('.cc-ln');
  var total = 0;
  lineas.forEach(function (ln) {
    ln.textContent = '';
    Array.from(ln.dataset.t).forEach(function (ch) {
      var s = document.createElement('span');
      s.className = 'cc-ch'; s.setAttribute('aria-hidden', 'true');
      s.textContent = ch === ' ' ? ' ' : ch;
      ln.appendChild(s); total++;
    });
  });
  var activarDegradado = function () {
    lineas.forEach(function (ln) { ln.textContent = ln.dataset.t; ln.setAttribute('aria-hidden', 'true'); });
    h1.classList.add('cc-grad');
  };
  if (RM || !h1.animate) activarDegradado();
  else {
    var d = 0;
    h1.querySelectorAll('.cc-ch').forEach(function (ch) {
      ch.animate([{ opacity: 0, transform: 'translateY(46px) rotateX(-35deg)' }, { opacity: 1, transform: 'none' }],
        { duration: 600, delay: 250 + d, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
      d += 22;
    });
    setTimeout(activarDegradado, 250 + total * 22 + 650);
  }

  // Paneles
  setTimeout(function () {
    document.querySelectorAll('.cc-panel').forEach(function (p) { p.classList.add('cc-in'); });
  }, RM ? 0 : 50);

  // Terminal-buscador
  var BUSQUEDAS = ['tóner HP', 'folios A4', 'silla de oficina', 'cuadernos', 'archivadores', 'bolígrafos'];
  var txt = document.getElementById('cc-term-txt');
  var actual = BUSQUEDAS[0];
  document.getElementById('cc-term').addEventListener('click', function () {
    if (typeof window.openSearchModal === 'function') window.openSearchModal(actual);
  });
  if (RM) txt.textContent = 'buscar ' + actual;
  else {
    var i = 0, n = 0, borrando = false;
    (function teclea() {
      actual = BUSQUEDAS[i % BUSQUEDAS.length];
      var frase = 'buscar ' + actual;
      if (!borrando) {
        n++; txt.textContent = frase.slice(0, n);
        if (n === frase.length) { borrando = true; return setTimeout(teclea, 2200); }
        return setTimeout(teclea, 55);
      }
      n--; txt.textContent = frase.slice(0, n);
      if (n <= 7) { borrando = false; i++; return setTimeout(teclea, 300); }
      setTimeout(teclea, 22);
    })();
  }

  // Cifras reales del ERP
  var cuenta = function (el, objetivo) {
    if (RM) { el.textContent = fmt(objetivo); return; }
    var t0 = performance.now();
    (function paso(t) {
      var k = Math.min((t - t0) / 1400, 1), v = Math.round((1 - Math.pow(1 - k, 3)) * objetivo);
      el.textContent = fmt(v);
      if (k < 1) requestAnimationFrame(paso);
    })(t0);
  };
  document.addEventListener('web:categorias', function (e) {
    var cats = (e.detail && e.detail.cats) || [], cod = (e.detail && e.detail.codigos) || {};
    var suma = cats.reduce(function (a, c) { return a + (+c.t || 0); }, 0);
    if (suma) cuenta(document.getElementById('cc-total'), suma);
    document.querySelectorAll('.cc-cat').forEach(function (a) {
      var c = cats.filter(function (x) { return x.c === cod[a.dataset.cat]; })[0];
      var el = a.querySelector('[data-cuenta]');
      if (c && c.t) el.textContent = fmt(+c.t) + ' artículos';
      else a.style.display = 'none';
    });
  });

  // Borde que sigue al ratón en la barra de categorías
  if (!RM && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.querySelectorAll('.cc-cat').forEach(function (c) {
      c.addEventListener('pointermove', function (e) {
        var r = c.getBoundingClientRect();
        c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        c.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });
  }
})();
