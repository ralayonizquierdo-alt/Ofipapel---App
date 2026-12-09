-- Rober, 9/12/2026: las fotos «mejorables» (tiene foto, el robot la ve mala) y las de galería «mejorables» le valen.
-- Se dan por buenas: salen de la cola del fotógrafo como «ya tenía foto». Solo quedan las que no tienen foto o está vacía.
update foto_articulo_nuevo set estado = 'ya_tenia'
 where tipo = 'sustituir' and calidad_actual = 'mala' and estado in ('sin_foto', 'revisar');
