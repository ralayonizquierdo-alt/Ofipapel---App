/* Páginas legales y corporativas: si en el ERP (Web → Contenidos → Páginas) hay una
   versión publicada de esta página, sustituye al texto de la plantilla. Si no la hay,
   o no hay conexión, se queda el texto que trae el fichero. */
(function () {
  'use strict';
  var CFG = window.WEB_CONFIG || {}, slug = window.WEB_PAGINA;
  if (!CFG.url || !CFG.key || !slug) return;
  /* El HTML lo escribe el personal desde el ERP; aun así se limpia lo que no es texto. */
  function limpiar(html) {
    var doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    doc.querySelectorAll('script,iframe,object,embed,style,link,meta,form').forEach(function (n) { n.remove(); });
    doc.querySelectorAll('*').forEach(function (n) {
      Array.from(n.attributes).forEach(function (a) {
        if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
      });
    });
    return doc.body.firstChild.innerHTML;
  }
  fetch(CFG.url + '/rest/v1/rpc/web_publica_pagina', {
    method: 'POST',
    headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_slug: slug })
  }).then(function (r) { return r.ok ? r.json() : null; }).then(function (p) {
    if (!p || !p.html) return;
    var cont = document.querySelector('main .container');
    if (!cont) return;
    cont.querySelectorAll('.glass-card').forEach(function (n) { n.remove(); });
    cont.insertAdjacentHTML('beforeend', limpiar(p.html));
    if (p.titulo) document.title = p.titulo + ' — Ofipapel';
  }).catch(function () {});
})();
