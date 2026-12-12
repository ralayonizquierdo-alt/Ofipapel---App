-- Fotos de categorías de la web nueva (Rober, 12/12/2026: «las fotos de categorías no salen»). Causa: web_publica_categorias
-- tardaba ~4 s (recorre v_web_articulo_publico, 8.194 artículos, varias veces) y la web la llama sin sesión (anon), que corta a los
-- 3 s: la web no recibía nada y se quedaban los iconos y los textos fijos, sin fotos ni número de artículos.
-- Ahora el cálculo se guarda en web_cache y se rehace cada 10 minutos (pg_cron); la web lee lo guardado al instante.
-- Un cambio de foto de familia en el ERP tarda como mucho 10 minutos en verse.

create table if not exists public.web_cache (
  clave text primary key,
  valor jsonb not null,
  calculado_en timestamptz not null default now()
);
comment on table public.web_cache is 'Resultados ya calculados para la web pública (los rehace pg_cron). Solo se lee desde funciones security definer.';
alter table public.web_cache enable row level security; -- sin políticas: nadie la lee directamente
revoke all on public.web_cache from anon, authenticated;

-- El cálculo de siempre, ahora aparte.
create or replace function public.web_publica_categorias_calcular()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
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
revoke all on function public.web_publica_categorias_calcular() from public, anon, authenticated;

create or replace function public.web_categorias_rehacer()
returns void language sql security definer set search_path to 'public' as $function$
  insert into web_cache (clave, valor, calculado_en) values ('categorias', web_publica_categorias_calcular(), now())
  on conflict (clave) do update set valor = excluded.valor, calculado_en = excluded.calculado_en;
$function$;
revoke all on function public.web_categorias_rehacer() from public, anon, authenticated;

-- Lo que llama la web: lo guardado; si aún no hay nada guardado, lo calcula (y lo guarda la próxima pasada).
create or replace function public.web_publica_categorias()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select valor from web_cache where clave = 'categorias'), web_publica_categorias_calcular());
$function$;

select public.web_categorias_rehacer();
select cron.schedule('web_categorias_cache', '*/10 * * * *', 'select public.web_categorias_rehacer()');
