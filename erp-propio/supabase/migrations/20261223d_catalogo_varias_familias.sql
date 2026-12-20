-- Catálogos de familia con VARIAS familias (Rober, 20/12/2026: «que puedas seleccionar las que quieras» y «el número de
-- artículos que hay dentro de cada familia»). catalogo_impreso.familia_codigo pasa a admitir varios códigos separados
-- por comas («0510,052510»); uno solo sigue valiendo igual que antes. Cada código cubre también sus subfamilias.

create or replace function public.fn_catalogo_familias(p_lista text)
returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct btrim(x)), '{}') from unnest(string_to_array(coalesce(p_lista, ''), ',')) x where btrim(x) ~ '^[0-9A-Za-z ]+$'
$$;

create or replace function public.fn_articulo_en_catalogo(p_codigo text, p_familia text)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from catalogo_impreso_linea l where l.articulo_codigo = p_codigo)
      or exists (select 1 from catalogo_impreso c, unnest(fn_catalogo_familias(c.familia_codigo)) fam
                  where c.tipo = 'familia' and p_familia like fam || '%')
$function$;

create or replace function public.fn_catalogo_datos(p_id bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare c record; fams text[];
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para Catálogos y ofertas.' using errcode = '42501'; end if;
  select tipo, familia_codigo, nivel_tarifa, solo_con_foto into c from catalogo_impreso where id = p_id;
  if not found then return '[]'::jsonb; end if;
  if c.tipo = 'familia' then
    fams := fn_catalogo_familias(c.familia_codigo);
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', x.orden, 'codigo', x.codigo, 'precio', x.precio, 'precio_oferta', null, 'nombre', x.nombre,
        'encontrado', true, 'de_baja', false, 'imagen', x.imagen, 'seccion', x.seccion) order by x.orden)
      from (
        select row_number() over (order by a.familia_codigo, a.descripcion, a.codigo_interno) as orden,
               coalesce(nullif(btrim(a.codigo_venta), ''), a.codigo_interno) as codigo,
               coalesce(n.pvp, a.pvp) as precio, a.descripcion as nombre,
               case when a.imagen_url ~ '^https://' then a.imagen_url end as imagen,
               coalesce(nullif(btrim(f.web_descripcion), ''), f.descripcion) as seccion
          from articulo a
          left join articulo_precio_nivel n on n.articulo_codigo = a.codigo_interno and n.nivel_tarifa = c.nivel_tarifa
          left join familia f on f.codigo = a.familia_codigo
         where exists (select 1 from unnest(fams) fam where a.familia_codigo like fam || '%')
           and a.fecha_baja is null and coalesce(a.activo, true)
           and coalesce(n.pvp, a.pvp) > 0
           and (not c.solo_con_foto or a.imagen_url ~ '^https://')
         order by 1 limit 1500) x), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'orden', l.orden, 'codigo', l.codigo, 'precio', l.precio, 'precio_oferta', l.precio_oferta,
      'nombre', coalesce(nullif(btrim(a.descripcion), ''), l.descripcion),
      'encontrado', a.codigo_interno is not null,
      'de_baja', a.fecha_baja is not null,
      'imagen', nullif(a.imagen_url, '')
    ) order by l.orden)
    from catalogo_impreso_linea l
    left join articulo a on a.codigo_interno = l.articulo_codigo
    where l.catalogo_id = p_id), '[]'::jsonb);
end $function$;

-- Cuántos artículos vendibles (activos, sin baja, con precio) hay en cada familia, y cuántos de ellos con foto.
-- Solo cuenta: no devuelve artículos. La pantalla suma cada familia con sus subfamilias.
create or replace function public.fn_catalogo_familias_conteo()
returns table (familia text, articulos integer, con_foto integer)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para Catálogos y ofertas.' using errcode = '42501'; end if;
  return query
    select a.familia_codigo::text, count(*)::int, (count(*) filter (where a.imagen_url ~ '^https://'))::int
      from articulo a
     where a.familia_codigo is not null and a.fecha_baja is null and coalesce(a.activo, true) and a.pvp > 0
     group by a.familia_codigo;
end $function$;
revoke all on function public.fn_catalogo_familias_conteo() from public, anon;
grant execute on function public.fn_catalogo_familias_conteo() to authenticated, service_role;
