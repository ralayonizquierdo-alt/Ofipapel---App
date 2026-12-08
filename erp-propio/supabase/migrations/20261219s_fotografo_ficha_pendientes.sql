-- Ficha del Fotógrafo en el hub: «388 artículos sin foto todavía» confundía (8/12/2026, Rober). Casi todas ya estaban
-- buscadas y sin resultado. Ahora se separan:
--   sin_foto  las que el Fotógrafo todavía va a buscar (Icecat o Google pendiente)
--   a_mano    las que ya buscó sin encontrar: hay que buscarlas a mano o ponerles «buscar como»
-- Se cambia solo ese trozo de fn_agente_resumen_publico (el resto de agentes queda igual).
do $mig$
declare
  d text := pg_get_functiondef('public.fn_agente_resumen_publico(text)'::regprocedure);
  viejo text := $v$jsonb_build_object('sin_foto', count(*) filter (where f.estado = 'sin_foto'),$v$;
  nuevo text := $n$jsonb_build_object('sin_foto', count(*) filter (where f.estado = 'sin_foto' and f.foto_ruta is null and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_disponible()))), 'a_mano', count(*) filter (where f.estado = 'sin_foto' and f.foto_ruta is null and f.icecat_buscado_en is not null and (f.google_buscado_en is not null or not fn_fotografo_google_disponible())),$n$;
begin
  if position(nuevo in d) > 0 then return; end if;
  if position(viejo in d) = 0 then raise exception 'fn_agente_resumen_publico no tiene el trozo esperado del Fotógrafo.'; end if;
  execute replace(d, viejo, nuevo);
end $mig$;
