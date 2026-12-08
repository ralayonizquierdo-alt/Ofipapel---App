-- Fotógrafo: las fotos que la segunda pasada ya había buscado sin la referencia del proveedor (antes de la función v16)
-- vuelven a la cola para buscarse con ella. Se aplicó el 8/12/2026 (13 filas).
update public.foto_articulo_nuevo
   set google_buscado_en = null, aviso = null, tomada_en = null, actualizado_en = now()
 where google_repaso and foto_ruta is null and estado = 'sin_foto' and google_buscado_en is not null
   and aviso like '%(2 veces)%' and actualizado_en < '2026-12-08 16:00+00';
