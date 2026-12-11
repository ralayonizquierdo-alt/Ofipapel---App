-- Buscador de la web con sentido (Rober, 6/12/2026: «si busco grapas deben salir las grapas, no las destructoras que
-- contienen la palabra grapa… tiene que fijarse primero en lo que busca el cliente»).
--
-- Antes: cada palabra tenía que aparecer como TROZO de texto en cualquier sitio y se ordenaba por nombre. «grapas»
-- sacaba primero «DESTRUCTORA … +Grapas/Clips» y «SACAGRAPAS»; «grapa» sacaba todas las grapadoras.
-- Ahora cada artículo se puntúa por palabra buscada:
--   · código interno / EAN / ref. del proveedor exactos ............ 300 (el que sabe la referencia va directo)
--     empiezan por lo escrito (3+ caracteres) ....................... 50
--   · palabra entera en el nombre (singular o plural) ............... 10
--       y además es la PRIMERA palabra del nombre (lo que el artículo ES: «GRAPAS Petrus…») +30
--   · palabra que empieza por lo escrito (aún tecleando: «grap») ...... 4  (+8 si es la primera)
--   · trozo dentro de otra palabra («sacaGRAPAS») ..................... 1
--   · en el nombre de la familia ............ 15 entera / 3 empieza; marca ........ 8
--   · el nombre empieza por la búsqueda entera ........................ +20
-- Todas las palabras tienen que encajar en algo. Si con eso no sale nada (faltas de ortografía: «grpas», «boligarfo»),
-- se busca lo más parecido (pg_trgm). Palabras vacías («de», «para», «con»…) no cuentan.
-- Con búsqueda, el orden «nombre» (Relevancia en la web) pasa a ser por puntos; los demás órdenes (precio, novedad)
-- siguen igual, pero solo entre los que encajan.

create or replace function public.web_busca_palabras(p_texto text)
returns text[] language sql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
  select coalesce(array_agg(t order by o), '{}') from (
    select btrim(x, './-') t, o
    from unnest(regexp_split_to_array(web_norm(left(coalesce(p_texto, ''), 80)), '[^a-z0-9/.\-]+')) with ordinality u(x, o)
  ) w
  where t <> '' and (t ~ '^[0-9]' or length(t) >= 2)
    and t not in ('de','del','la','el','los','las','lo','para','con','y','e','o','u','en','a','al','un','una','unos','unas','por','que','mi','tu','su')
    and o <= 12
$function$;

-- Raíz de una palabra para singular/plural sencillo: grapas→grapa, colores→color, sobres→sobr(e|es), lápices↔lápiz.
create or replace function public.web_busca_raiz(p_t text)
returns text language sql immutable parallel safe as $function$
  select case when p_t ~ '^[0-9]' or length(p_t) <= 3 then p_t
              when p_t ~ 'ces$' then left(p_t, -3)
              when p_t ~ 'z$' then left(p_t, -1)
              when p_t ~ '[^aeiou]es$' and length(p_t) > 4 then left(p_t, -2)
              when p_t ~ 's$' then left(p_t, -1)
              else p_t end
$function$;

-- Puntos de UNA palabra buscada en un artículo (0 = no encaja).
create or replace function public.web_busca_puntos(p_nombre text, p_familia text, p_marca text, p_codigos text[], p_t text)
returns int language plpgsql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
declare
  b text; suf text := '(e|es|s)?'; pe text; pp text; e text; primera text; s int := 0;
begin
  if p_t = any(p_codigos) then return 300; end if;
  if length(p_t) >= 3 and exists (select 1 from unnest(p_codigos) c where starts_with(c, p_t)) then s := 50; end if;
  b := web_busca_raiz(p_t);
  if length(p_t) > 3 and p_t !~ '^[0-9]' and p_t ~ '(ces|z)$' then suf := '(z|ces)'; end if;
  e := regexp_replace(b, '([.\-+*?()\[\]{}|^$\\])', '\\\1', 'g');
  pe := '\m' || e || suf || '\M';
  pp := '\m' || regexp_replace(p_t, '([.\-+*?()\[\]{}|^$\\])', '\\\1', 'g');
  primera := substring(p_nombre from '^[^a-z0-9]*([a-z0-9]+)');
  if p_nombre ~ pe then
    s := s + 10 + case when primera ~ ('^' || e || suf || '$') then 30 else 0 end;
  elsif p_nombre ~ pp then
    s := s + 4 + case when starts_with(coalesce(primera, ''), p_t) then 8 else 0 end;
  elsif position(p_t in p_nombre) > 0 then
    s := s + 1;
  end if;
  if p_familia ~ pe then s := s + 15; elsif p_familia ~ pp then s := s + 3; end if;
  if p_marca ~ pe or p_marca = p_t then s := s + 8; end if;
  return s;
end $function$;

create or replace function public.web_publica_catalogo(p_buscar text default null, p_familia text default null, p_marca text default null,
  p_orden text default 'nombre', p_limite integer default 24, p_desde integer default 0, p_solo_ofertas boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'extensions' as $function$
declare
  v_lim int := least(greatest(coalesce(p_limite, 24), 1), 60);
  v_desde int := least(greatest(coalesce(p_desde, 0), 0), 20000);
  v_pal text[] := web_busca_palabras(p_buscar);
  v_raiz text[];
  v_q text := btrim(regexp_replace(web_norm(left(coalesce(p_buscar, ''), 80)), '\s+', ' ', 'g'));
  v_modo int;
  r jsonb;
begin
  v_raiz := array(select web_busca_raiz(t) from unnest(v_pal) t);
  -- modo 0: sin búsqueda · 1: por puntos · 2: lo más parecido (si por puntos no sale nada)
  for v_modo in select unnest(case when cardinality(v_pal) = 0 then array[0] else array[1, 2] end) loop
    if v_modo = 2 and length(v_q) < 3 then exit; end if;
    with base as (
      select v as fila, v.codigo, v.nombre, v.precio, v.precio_oferta, v.fecha_alta, v.imagen, v.disponible,
        case v_modo
          when 0 then 0
          when 1 then (select case when bool_and(p > 0) then sum(p) else 0 end
                       from (select web_busca_puntos(x.n, x.f, x.m, x.cods, t) p from unnest(v_pal) t) q)
                      + case when starts_with(x.n, v_q) then 20 else 0 end
          else case when word_similarity(v_q, x.n || ' ' || x.f || ' ' || x.m) >= 0.45
                    then round(word_similarity(v_q, x.n || ' ' || x.f || ' ' || x.m) * 100) else 0 end
        end puntos
      from v_web_articulo_publico v
      cross join lateral (select web_norm(v.nombre) n, web_norm(coalesce(v.familia_nombre, '')) f, web_norm(coalesce(v.marca, '')) m,
                                 array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null) cods,
                                 web_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '') || ' ' || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.ref_proveedor, '')) todo) x
      where (p_familia is null or exists (select 1 from unnest(string_to_array(left(p_familia, 400), ',')) pf where pf <> '' and starts_with(v.familia, btrim(pf))))
        and (p_marca is null or v.marca = p_marca)
        and (not coalesce(p_solo_ofertas, false) or v.precio_oferta is not null)
        -- filtro rápido antes de puntuar: cada raíz tiene que estar en algún sitio
        and (v_modo <> 1 or not exists (select 1 from unnest(v_raiz) rz where position(rz in x.todo) = 0))
    ), ok as (
      select * from base where v_modo = 0 or puntos > 0
    ), pag as (
      select fila, row_number() over (order by
               case when p_orden = 'precio' then coalesce(precio_oferta, precio) end asc nulls last,
               case when p_orden = 'precio_desc' then coalesce(precio_oferta, precio) end desc nulls last,
               case when p_orden = 'novedad' then fecha_alta end desc nulls last,
               case when p_orden in ('nombre', 'relevancia') then puntos end desc nulls last,
               (imagen is null), (not disponible), nombre, codigo) rn
      from ok
    )
    select jsonb_build_object('total', (select count(*) from ok), 'desde', v_desde, 'limite', v_lim, 'parecidos', v_modo = 2,
      'articulos', coalesce((select jsonb_agg(web_articulo_json(fila) order by rn) from pag where rn > v_desde and rn <= v_desde + v_lim), '[]'::jsonb))
      into r;
    exit when (r ->> 'total')::int > 0;
  end loop;
  return r;
end $function$;

-- Las auxiliares no tocan datos, pero no hace falta que nadie las llame desde fuera.
revoke all on function public.web_busca_puntos(text, text, text, text[], text) from public, anon, authenticated;
revoke all on function public.web_busca_palabras(text) from public, anon, authenticated;
revoke all on function public.web_busca_raiz(text) from public, anon, authenticated;
