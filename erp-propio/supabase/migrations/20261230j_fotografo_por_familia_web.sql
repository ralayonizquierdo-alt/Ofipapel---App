-- El Fotógrafo se guía por la FAMILIA (Rober, 30/12/2026): Gemma desmarca la casilla Web al dar el alta y Luis la marca al
-- final, cuando ve la foto. Así que, en las altas nuevas (60 días), si la familia va a la web se busca la foto aunque el
-- artículo no esté marcado. Una familia con fecha de baja web pasada no va a la web (Mándatelo, Artículos Diseño…).
create or replace function public.fn_fotografo_familia_web(p_articulo text, p_dias integer default 60)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from articulo a join familia m on m.codigo = a.familia_codigo
    where a.codigo_interno = p_articulo and a.fecha_baja is null
      and a.fecha_alta >= date '2026-12-30' -- solo artículos creados desde que se puso la regla (Rober)
      and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
      and (p_dias is null or a.fecha_alta > current_date - p_dias)
      and m.web_publicada and (m.web_fecha_baja is null or m.web_fecha_baja > current_date))
$$;
revoke all on function public.fn_fotografo_familia_web(text, integer) from public, anon;
grant execute on function public.fn_fotografo_familia_web(text, integer) to authenticated, service_role;

do $do$
declare v text;
begin
  -- A quién le toca
  v := pg_get_functiondef('public.fn_fotografo_le_toca(public.foto_articulo_nuevo)'::regprocedure);
  if v not like '%fn_fotografo_familia_web%' then
    v := replace(v, E'      or (f.tipo = \'nuevo\' and f.origen = \'compra\' and nullif(f.articulo_codigo, \'\') is null',
      E'      or (nullif(f.articulo_codigo, \'\') is not null and fn_fotografo_familia_web(f.articulo_codigo, case when f.estado = \'revisar\' then null else 60 end)\n'
      || E'          and not exists (select 1 from foto_articulo_nuevo g where g.articulo_codigo = f.articulo_codigo and g.id <> f.id\n'
      || E'                            and (g.estado in (\'emparejada\', \'escrita\', \'ya_tenia\') or (g.id > f.id and g.estado in (\'sin_foto\', \'revisar\')))))\n'
      || E'      or (f.tipo = \'nuevo\' and f.origen = \'compra\' and nullif(f.articulo_codigo, \'\') is null');
    if v not like '%fn_fotografo_familia_web%' then raise exception 'le_toca no ha cambiado'; end if;
    execute v;
  end if;
  -- Altas hechas a mano en GeminisWin
  v := pg_get_functiondef('public.fn_fotografo_recoger()'::regprocedure);
  if v not like '%fn_fotografo_familia_web%' then
    v := replace(v, 'and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))',
                    'and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false) or fn_fotografo_familia_web(a.codigo_interno))');
    v := replace(v, 'En cola: alta nueva marcada para la web sin foto.', 'En cola: alta nueva para la web sin foto.');
    if v not like '%fn_fotografo_familia_web%' then raise exception 'recoger no ha cambiado'; end if;
    execute v;
  end if;
  -- Motivo que se enseña
  v := pg_get_functiondef('public.fn_fotografo_en_espera()'::regprocedure);
  if v not like '%ni su familia%' then
    v := replace(v, 'No está marcado para la web', 'No está marcado para la web ni su familia va a la web');
    execute v;
  end if;
  -- La copia del ERP trae también la foto de esas altas: así se sabe si ya la tienen (no se publica nada: manda la casilla).
  v := pg_get_functiondef('public.fn_espejo_gw_fotos_pendientes()'::regprocedure);
  if v not like '%fn_fotografo_familia_web%' then
    v := replace(v, 'or a.codigo_interno in (select codigo from en_catalogo) )',
                    E'or a.codigo_interno in (select codigo from en_catalogo)\n       or (a.fecha_alta > current_date - 60 and fn_fotografo_familia_web(a.codigo_interno)) )');
    if v not like '%fn_fotografo_familia_web%' then raise exception 'fotos_pendientes no ha cambiado'; end if;
    execute v;
  end if;
  v := pg_get_functiondef('public.fn_espejo_gw_foto_guardada(text,text,text)'::regprocedure);
  if v not like '%fn_fotografo_familia_web%' then
    v := replace(v, 'fn_articulo_en_catalogo(codigo_interno, familia_codigo))',
                    'fn_articulo_en_catalogo(codigo_interno, familia_codigo) or fn_fotografo_familia_web(codigo_interno))');
    if v not like '%fn_fotografo_familia_web%' then raise exception 'foto_guardada no ha cambiado'; end if;
    execute v;
  end if;
end $do$;
