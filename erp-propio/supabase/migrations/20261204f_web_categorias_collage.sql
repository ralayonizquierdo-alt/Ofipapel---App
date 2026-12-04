-- Web nueva: hasta 4 fotos por categoría ('fs') para probar la portada en COLLAGE.
-- Para que haya variedad, se coge una foto de cada subfamilia distinta (la más destacada/nueva
-- de cada una) y luego las 4 primeras. Si la categoría tiene foto propia en el ERP
-- (familia.imagen_url), va la primera. 'f' (una foto) sigue igual que en 20261204e.
-- Misma seguridad que antes: SECURITY DEFINER, solo lectura, solo datos ya públicos en la web.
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
  ), foto_n2 as (
    select distinct on (f.nivel2) f.nivel1, f.nivel2, v.imagen, v.destacado, v.fecha_alta
    from v_web_articulo_publico v join familia f on f.codigo = v.familia
    where v.imagen ~ '^https://'
    order by f.nivel2, v.destacado desc nulls last, v.fecha_alta desc nulls last, v.codigo
  ), collage as (
    select nivel1, jsonb_agg(imagen order by rn) fotos
    from (select nivel1, imagen,
                 row_number() over (partition by nivel1 order by destacado desc nulls last, fecha_alta desc nulls last, nivel2) rn
          from foto_n2) x
    where rn <= 4
    group by nivel1
  ), n1 as (
    select f.codigo, web_nombre_bonito(coalesce(nullif(f.web_descripcion, ''), f.descripcion)) nombre,
           case when f.imagen_url ~ '^https://' then f.imagen_url end foto_familia
    from familia f where f.codigo = f.nivel1 and coalesce(f.web_publicada, false)
  ), n2 as (
    select fam.nivel1, web_nombre_bonito(coalesce(nullif(g.web_descripcion, ''), g.descripcion, fam.nivel2)) nombre,
           string_agg(distinct fam.nivel2, ',' order by fam.nivel2) codigos, sum(fam.n)::int total,
           coalesce(min(case when g.imagen_url ~ '^https://' then g.imagen_url end), min(fo.imagen)) foto
    from fam left join familia g on g.codigo = fam.nivel2
             left join foto_n2 fo on fo.nivel2 = fam.nivel2
    group by fam.nivel1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('c', n1.codigo, 'n', n1.nombre, 't', t.total, 's', t.subs,
           'f', coalesce(n1.foto_familia, ft.imagen),
           'fs', case when n1.foto_familia is not null
                      then jsonb_build_array(n1.foto_familia) || coalesce(co.fotos, '[]'::jsonb)
                      else coalesce(co.fotos, '[]'::jsonb) end
         ) order by n1.nombre), '[]'::jsonb)
  from n1
  join lateral (
    select sum(n2.total)::int total,
           jsonb_agg(jsonb_build_object('c', n2.codigos, 'n', n2.nombre, 't', n2.total, 'f', n2.foto) order by n2.nombre) subs
    from n2 where n2.nivel1 = n1.codigo
  ) t on t.total > 0
  left join lateral (
    select v.imagen from v_web_articulo_publico v
    where n1.foto_familia is null and v.familia like n1.codigo || '%' and v.imagen ~ '^https://'
    order by v.destacado desc nulls last, v.fecha_alta desc nulls last, v.codigo
    limit 1
  ) ft on true
  left join collage co on co.nivel1 = n1.codigo
  where n1.nombre !~ '^[<\-_*]'
$function$;

grant execute on function public.web_publica_categorias() to anon, authenticated;
