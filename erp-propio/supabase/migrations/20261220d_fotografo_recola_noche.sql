-- 9/12/2026: ofipapel.net está cortando al robot (protección del hosting tras muchas peticiones). Las fotos principales
-- que tienen foto en la web y siguen sin coger vuelven a la cola para la pasada de la noche.
update foto_articulo_nuevo set icecat_buscado_en = null, tomada_en = null,
  aviso = 'En cola: cogiendo la foto de ofipapel.net (reintento de noche).', actualizado_en = now()
 where estado = 'sin_foto' and tipo = 'sustituir' and fichero !~ '/'
   and articulo_codigo in ('06315','00674','12723047056','34054003','39875339','39875006','02352','04159','00632');
