-- El Fotógrafo mira ahora la web del fabricante por referencia (Apli, función «fotografo» commit 39d9fbbc).
-- Vuelven a la cola las fotos de Apli que seguían sin foto buena (menos la 93193, que es Multi-3, no Apli).
update foto_articulo_nuevo f
   set icecat_buscado_en = null, tomada_en = null, aviso = 'En cola: buscando en la web de Apli.', actualizado_en = now()
  from articulo a
 where a.codigo_interno = f.articulo_codigo and a.marca_codigo ilike 'apli%'
   and f.estado = 'sin_foto' and f.articulo_codigo <> '93193';
