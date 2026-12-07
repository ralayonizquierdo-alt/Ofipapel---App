-- Buscador de la web: corrector de faltas de ortografía (sigue a 20261219b/c).
-- La primera versión, cuando nada encajaba, buscaba «lo más parecido» con trigramas sobre el texto entero, y con
-- «grpas» salían cajoneras y fundas. Ahora se corrige PALABRA a PALABRA contra las palabras que existen de verdad en
-- el catálogo (nombres y familias publicados), con distancia de edición (1 letra en palabras cortas, 2 en largas) y,
-- a igualdad, la más frecuente: «grpas»→«grapas», «boligarfo»→«boligrafo». Se vuelve a buscar con lo corregido y la
-- web enseña «Mostrando resultados de …» (campo «corregido»).

create extension if not exists fuzzystrmatch with schema extensions;

create or replace function public.web_busca_corregir(p_pal text[])
returns text[] language sql stable set search_path to 'public', 'extensions' as $function$
  with voc as (
    select w, count(*) c
    from v_web_articulo_publico v,
         regexp_split_to_table(web_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '')), '[^a-z0-9]+') w
    where length(w) >= 3
    group by w
  )
  select coalesce(array_agg(coalesce(m.w, t) order by o), '{}')
  from unnest(p_pal) with ordinality u(t, o)
  left join lateral (
    select voc.w from voc
    where t !~ '[0-9]' and length(t) >= 3
      and not exists (select 1 from voc v2 where starts_with(v2.w, web_busca_raiz(t)))
      and abs(length(voc.w) - length(t)) <= 2
      and levenshtein(t, voc.w) <= case when length(t) <= 5 then 1 else 2 end
    order by levenshtein(t, voc.w), voc.c desc, voc.w
    limit 1
  ) m on true
$function$;

revoke all on function public.web_busca_corregir(text[]) from public, anon, authenticated;

create or replace function public.web_publica_catalogo(p_buscar text default null, p_familia text default null, p_marca text default null,
  p_orden text default 'nombre', p_limite integer default 24, p_desde integer default 0, p_solo_ofertas boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'extensions' as $function$
declare
  v_lim int := least(greatest(coalesce(p_limite, 24), 1), 60);
  v_desde int := least(greatest(coalesce(p_desde, 0), 0), 20000);
  v_pal text[] := web_busca_palabras(p_buscar);
  v_corr text[];
  v_raiz text[];
  v_q text := btrim(regexp_replace(web_norm(left(coalesce(p_buscar, ''), 80)), '\s+', ' ', 'g'));
  v_hay boolean := cardinality(web_busca_palabras(p_buscar)) > 0;
  r jsonb;
begin
  for v_intento in 1..2 loop
    if v_intento = 2 then
      -- Nada encaja: se corrigen las faltas y se vuelve a buscar.
      exit when not v_hay;
      v_corr := web_busca_corregir(v_pal);
      exit when v_corr = v_pal;
      v_pal := v_corr;
      v_q := array_to_string(v_pal, ' ');
    end if;
    v_raiz := array(select web_busca_raiz(t) from unnest(v_pal) t);
    with base as (
      select v as fila, v.codigo, v.nombre, v.precio, v.precio_oferta, v.fecha_alta, v.imagen, v.disponible,
        case when not v_hay then 0
             else (select case when bool_and(p > 0) then sum(p) else 0 end
                   from (select web_busca_puntos(x.n, x.f, x.m, x.cods, t) p from unnest(v_pal) t) q)
                  + case when starts_with(x.n, v_q) then 20 else 0 end
        end puntos
      from v_web_articulo_publico v
      cross join lateral (select web_norm(v.nombre) n, web_norm(coalesce(v.familia_nombre, '')) f, web_norm(coalesce(v.marca, '')) m,
                                 array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null) cods,
                                 web_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '') || ' ' || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.ref_proveedor, '')) todo) x
      where (p_familia is null or exists (select 1 from unnest(string_to_array(left(p_familia, 400), ',')) pf where pf <> '' and starts_with(v.familia, btrim(pf))))
        and (p_marca is null or v.marca = p_marca)
        and (not coalesce(p_solo_ofertas, false) or v.precio_oferta is not null)
        -- filtro rápido antes de puntuar: cada raíz tiene que estar en algún sitio
        and (not v_hay or not exists (select 1 from unnest(v_raiz) rz where position(rz in x.todo) = 0))
    ), ok as (
      select * from base where not v_hay or puntos > 0
    ), pag as (
      select fila, row_number() over (order by
               case when p_orden = 'precio' then coalesce(precio_oferta, precio) end asc nulls last,
               case when p_orden = 'precio_desc' then coalesce(precio_oferta, precio) end desc nulls last,
               case when p_orden = 'novedad' then fecha_alta end desc nulls last,
               case when p_orden in ('nombre', 'relevancia') then puntos end desc nulls last,
               (imagen is null), (not disponible), nombre, codigo) rn
      from ok
    )
    select jsonb_strip_nulls(jsonb_build_object('total', (select count(*) from ok), 'desde', v_desde, 'limite', v_lim,
      'corregido', case when v_intento = 2 then v_q end,
      'articulos', coalesce((select jsonb_agg(web_articulo_json(fila) order by rn) from pag where rn > v_desde and rn <= v_desde + v_lim), '[]'::jsonb)))
      into r;
    exit when (r ->> 'total')::int > 0;
  end loop;
  return r;
end $function$;
