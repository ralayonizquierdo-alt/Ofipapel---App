-- Segunda vuelta: la web corta a ratos al robot (ya reintenta). Vuelven a la cola las fotos principales que siguen sin foto.
update foto_articulo_nuevo set icecat_buscado_en = null, tomada_en = null,
  aviso = 'En cola: cogiendo la foto de ofipapel.net.', actualizado_en = now()
 where estado = 'sin_foto' and tipo = 'sustituir' and coalesce(calidad_actual, 'sin foto') in ('sin foto', 'vacia') and fichero !~ '/';
