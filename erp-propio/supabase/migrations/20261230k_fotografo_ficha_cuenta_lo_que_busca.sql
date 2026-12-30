-- La ficha del Fotógrafo decía «20 artículos nuevos sin foto todavía» contando los que no va a buscar (sin alta o sin web).
do $do$
declare r record; v text; n int := 0;
begin
  for r in select oid from pg_proc where proname = 'fn_agente_resumen_publico' and pronamespace = 'public'::regnamespace loop
    v := pg_get_functiondef(r.oid);
    if v like '%fn_fotografo_le_toca%' then n := n + 1; continue; end if;
    v := replace(v, 'and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_disponible())))',
                    'and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_disponible())) and fn_fotografo_le_toca(f))');
    if v like '%fn_fotografo_le_toca%' then execute v; n := n + 1; end if;
  end loop;
  if n = 0 then raise exception 'no ha cambiado'; end if;
end $do$;
