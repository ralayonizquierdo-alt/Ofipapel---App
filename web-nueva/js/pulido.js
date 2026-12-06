/* Pulido visual de la web nueva: luz que sigue al ratón en las tarjetas,
   botones "magnéticos" suaves y barra de progreso de lectura.
   Solo efectos visuales; no toca datos. Se apaga con "reducir movimiento". */
(function () {
  'use strict';
  var reducir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var raton = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // Barra de progreso de lectura
  if (!reducir) {
    var barra = document.createElement('div');
    barra.id = 'pulido-progreso';
    barra.setAttribute('aria-hidden', 'true');
    document.body.appendChild(barra);
    var pendiente = false;
    var pintar = function () {
      pendiente = false;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      barra.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, window.scrollY / max) : 0) + ')';
    };
    window.addEventListener('scroll', function () {
      if (!pendiente) { pendiente = true; requestAnimationFrame(pintar); }
    }, { passive: true });
    pintar();
  }

  if (reducir || !raton) return;

  // Luz que sigue al ratón (delegado: vale también para tarjetas que se pintan después)
  var TARJETAS = '.cat-card,.store-card,.prod-card';
  document.addEventListener('pointermove', function (e) {
    var t = e.target.closest && e.target.closest(TARJETAS);
    if (!t) return;
    var r = t.getBoundingClientRect();
    t.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    t.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });

  // Botones grandes "magnéticos": se acercan un poco al cursor
  var MAGNETICOS = '.hero-btns .btn-primary,.hero-btns .btn-glass,.cta-btn-primary,.cta-btn-glass,.cpc-btn';
  document.querySelectorAll(MAGNETICOS).forEach(function (b) {
    b.addEventListener('pointermove', function (e) {
      var r = b.getBoundingClientRect();
      var x = (e.clientX - r.left - r.width / 2) * 0.18;
      var y = (e.clientY - r.top - r.height / 2) * 0.28;
      b.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y - 2).toFixed(1) + 'px)';
    });
    b.addEventListener('pointerleave', function () { b.style.transform = ''; });
  });
})();
