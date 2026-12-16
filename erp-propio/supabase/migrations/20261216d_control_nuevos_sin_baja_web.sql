-- Control de artículos nuevos: un artículo con «fecha de baja web» de GeminisWin ya pasada no debe estar en ninguna
-- web (Rober, 16/12/2026), así que no se le pide foto ni web: deja de salir en el control. La web nueva ya lo oculta.
do $$
declare d text := pg_get_functiondef('public.fn_compras_control_nuevos(integer)'::regprocedure);
  antes text := 'and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))
  union all';
begin
  if position('a.web_fecha_baja' in d) > 0 then return; end if;
  if position(antes in d) = 0 then raise exception 'No encuentro dónde filtrar en fn_compras_control_nuevos.'; end if;
  execute replace(d, antes, 'and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))
     and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
  union all');
end $$;
