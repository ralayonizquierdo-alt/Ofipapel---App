-- Fotógrafo: segunda pasada para las fotos que no encontró (8/12/2026, Rober: «321 a mano son demasiadas»).
-- La primera vez buscó con la descripción tal cual (con códigos y paréntesis) o con Lens sobre la foto mala, probó
-- solo 3 fotos y descartó las de gamas («del 031 al 061»). La segunda: texto limpio, una sola búsqueda, 5 fotos, y la IA
-- acepta una foto de la gama. Cada foto entra una sola vez en esta segunda pasada (google_repaso).
alter table public.foto_articulo_nuevo add column if not exists google_repaso boolean not null default false;

update public.foto_articulo_nuevo
   set google_repaso = true, google_buscado_en = null, aviso = null, tomada_en = null, actualizado_en = now()
 where estado = 'sin_foto' and foto_ruta is null and google_buscado_en is not null and not google_repaso
   and aviso like 'No la he encontrado ni en Icecat ni en Google%';
