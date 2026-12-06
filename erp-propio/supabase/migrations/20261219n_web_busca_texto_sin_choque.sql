-- Buscador web: el rehacer del texto de búsqueda ya no choca si dos tandas de la IA guardan a la vez (6/12/2026).
-- El 6/12 a las 20:06 una tanda de web-buscador-ia paró con «duplicate key web_busca_texto_pkey»: dos cadenas de la
-- función rehacían a la vez los mismos artículos (borrar e insertar no es atómico entre ellas). Ahora inserta con
-- on conflict do update, así que la segunda simplemente pisa con el mismo dato.
create or replace function public.fn_web_busca_texto_rehacer(p_codigos text[] default null::text[])
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare n int;
begin
  if p_codigos is null then delete from web_busca_texto;
  else delete from web_busca_texto where codigo = any(p_codigos); end if;
  insert into web_busca_texto (codigo, todo, n, f, m, cods, tipo, busca)
  select distinct on (v.codigo) v.codigo,
         web_busca_texto_de(v) || ' ' || web_busca_norm(coalesce(i.tipo, '') || ' ' || coalesce(i.busca, '')),
         web_busca_norm(v.nombre), web_busca_norm(coalesce(v.familia_nombre, '')), web_busca_norm(coalesce(v.marca, '')),
         array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null),
         web_busca_norm(coalesce(i.tipo, '')), web_busca_norm(coalesce(i.busca, ''))
  from v_web_articulo_publico v
  left join web_articulo_ia i on i.articulo_codigo = v.codigo and i.nombre_base = v.nombre
  where p_codigos is null or v.codigo = any(p_codigos)
  on conflict (codigo) do update set todo = excluded.todo, n = excluded.n, f = excluded.f, m = excluded.m,
    cods = excluded.cods, tipo = excluded.tipo, busca = excluded.busca;
  get diagnostics n = row_count;
  return n;
end $function$;
