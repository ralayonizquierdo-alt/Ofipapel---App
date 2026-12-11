-- La foto puede venir de la web del fabricante (función «fotografo», paso 0). Sin esto el guardado fallaba con
-- «violates check constraint foto_articulo_nuevo_foto_fuente_check».
alter table foto_articulo_nuevo drop constraint foto_articulo_nuevo_foto_fuente_check;
alter table foto_articulo_nuevo add constraint foto_articulo_nuevo_foto_fuente_check
  check (foto_fuente = any (array['icecat', 'corenet', 'buscador', 'manual', 'fabricante']));
-- La que falló por eso vuelve a la cola.
update foto_articulo_nuevo set icecat_buscado_en = null, tomada_en = null, aviso = 'En cola: buscando en la web de Apli.', actualizado_en = now()
 where estado = 'sin_foto' and aviso like 'No se pudo guardar la foto: new row%foto_fuente%';
