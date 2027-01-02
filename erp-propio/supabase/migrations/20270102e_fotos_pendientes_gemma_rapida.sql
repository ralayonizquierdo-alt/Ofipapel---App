-- fn_espejo_gw_fotos_pendientes (la lista de fotos que pide Gemma) agotaba el tiempo: los artículos SIN fecha de alta pasaban por la
-- comprobación lenta de la familia (en SQL, «desconocido AND función» ejecuta la función). Se descartan antes.
do $mig$
declare v text := pg_get_functiondef('public.fn_espejo_gw_fotos_pendientes()'::regprocedure);
  a text := '(a.fecha_alta > current_date - 60 and a.fecha_alta >= date ''2026-12-30'' and fn_fotografo_familia_web(a.codigo_interno))';
begin
  if position('a.fecha_alta is not null and' in v) = 0 then
    if position(a in v) = 0 then raise exception 'fn_espejo_gw_fotos_pendientes no es la esperada.'; end if;
    execute replace(v, a, '(a.fecha_alta is not null and ' || substr(a, 2));
  end if;
end $mig$;
