-- La foto puede venir de la web actual (ofipapel.net), solo lectura (Rober, 8/12/2026: «descárgalas de mi web»).
alter table foto_articulo_nuevo drop constraint foto_articulo_nuevo_foto_fuente_check;
alter table foto_articulo_nuevo add constraint foto_articulo_nuevo_foto_fuente_check
  check (foto_fuente = any (array['icecat', 'corenet', 'buscador', 'manual', 'fabricante', 'web']));
-- Las fotos principales que faltan en la carpeta del servidor vuelven a la cola: primero se mira ofipapel.net.
update foto_articulo_nuevo set icecat_buscado_en = null, tomada_en = null, aviso = 'En cola: buscando en ofipapel.net.', actualizado_en = now()
 where estado = 'sin_foto' and tipo = 'sustituir' and calidad_actual = 'sin foto' and fichero !~ '/';
