-- Web nueva: foto para cada categoría de la portada (estilo "recuadro con foto real").
-- Orden: 1) la foto que se ponga a la familia en el ERP (familia.imagen_url),
--        2) si no, la foto de un artículo publicado de esa categoría (destacados primero),
--        3) si no hay ninguna, null y la web enseña el icono de siempre.
-- Solo se aceptan direcciones https. Misma seguridad que antes (SECURITY DEFINER, solo lectura).
create or replace function public.web_publica_categorias()
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  with arts as (
    select v.familia, count(*) n from v_web_articulo_publico v where v.familia is not null group by v.familia
  ), fam as (
    select f.nivel1, f.nivel2, a.n from arts a join familia f on f.codigo = a.familia
  ), n1 as (
    select f.codigo, web_nombre_bonito(coalesce(nullif(f.web_descripcion, ''), f.descripcion)) nombre,
           case when f.imagen_url ~ '^https://' then f.imagen_url end foto_familia
    from familia f where f.codigo = f.nivel1 and coalesce(f.web_publicada, false)
  ), n2 as (
    select fam.nivel1, web_nombre_bonito(coalesce(nullif(g.web_descripcion, ''), g.descripcion, fam.nivel2)) nombre,
           string_agg(distinct fam.nivel2, ',' order by fam.nivel2) codigos, sum(fam.n)::int total
    from fam left join familia g on g.codigo = fam.nivel2
    group by fam.nivel1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('c', n1.codigo, 'n', n1.nombre, 't', t.total, 's', t.subs,
           'f', coalesce(n1.foto_familia, ft.imagen)) order by n1.nombre), '[]'::jsonb)
  from n1
  join lateral (
    select sum(n2.total)::int total,
           jsonb_agg(jsonb_build_object('c', n2.codigos, 'n', n2.nombre, 't', n2.total) order by n2.nombre) subs
    from n2 where n2.nivel1 = n1.codigo
  ) t on t.total > 0
  left join lateral (
    select v.imagen from v_web_articulo_publico v
    where n1.foto_familia is null and v.familia like n1.codigo || '%' and v.imagen ~ '^https://'
    order by v.destacado desc nulls last, v.fecha_alta desc nulls last, v.codigo
    limit 1
  ) ft on true
  where n1.nombre !~ '^[<\-_*]'
$function$;

grant execute on function public.web_publica_categorias() to anon, authenticated;
