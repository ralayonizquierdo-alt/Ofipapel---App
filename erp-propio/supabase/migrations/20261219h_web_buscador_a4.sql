-- Buscador de la web: «a4», «a-4» y «a 4» son lo mismo (los nombres dicen «PAPEL Fotocopia A-4…» y «papel a4» solo
-- encontraba 4 artículos). Letra suelta + guion/espacio + número se junta, igual en lo que se busca y en el catálogo.

create or replace function public.web_busca_norm(t text)
returns text language sql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
  select regexp_replace(web_norm(t), '\m([a-z])[- ]([0-9])', '\1\2', 'g')
$function$;
revoke all on function public.web_busca_norm(text) from public, anon, authenticated;

create or replace function public.web_busca_palabras(p_texto text)
returns text[] language sql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
  select coalesce(array_agg(t order by o), '{}') from (
    select btrim(x, './-') t, o
    from unnest(regexp_split_to_array(web_busca_norm(left(coalesce(p_texto, ''), 80)), '[^a-z0-9/.\-]+')) with ordinality u(x, o)
  ) w
  where t <> '' and (t ~ '^[0-9]' or length(t) >= 2)
    and t not in ('de','del','la','el','los','las','lo','para','con','y','e','o','u','en','a','al','un','una','unos','unas','por','que','mi','tu','su')
    and o <= 12
$function$;

create or replace function public.fn_web_vocabulario_rehacer()
returns int language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  delete from web_vocabulario;
  insert into web_vocabulario (palabra, veces)
  select w, count(*)
  from v_web_articulo_publico v,
       regexp_split_to_table(web_busca_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '')), '[^a-z0-9]+') w
  where length(w) >= 3 and w !~ '^[0-9]+$'
  group by w;
  get diagnostics n = row_count;

  delete from web_popularidad;
  insert into web_popularidad (articulo_codigo, tickets)
  select articulo_codigo, count(distinct (oficina, id_venta))
  from gw_venta_linea
  where fecha >= current_date - 365 and cantidad > 0 and articulo_codigo is not null
  group by articulo_codigo;
  return n;
end $function$;

select fn_web_vocabulario_rehacer();

create or replace function public.web_publica_catalogo(p_buscar text default null, p_familia text default null, p_marca text default null,
  p_orden text default 'nombre', p_limite integer default 24, p_desde integer default 0, p_solo_ofertas boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to 'public', 'extensions' as $function$
declare
  v_lim int := least(greatest(coalesce(p_limite, 24), 1), 60);
  v_desde int := least(greatest(coalesce(p_desde, 0), 0), 20000);
  v_pal text[] := web_busca_palabras(p_buscar);
  v_corr text[];
  v_raiz text[];
  v_q text := btrim(regexp_replace(web_busca_norm(left(coalesce(p_buscar, ''), 80)), '\s+', ' ', 'g'));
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
      select v as fila, v.codigo, v.nombre, v.precio, v.precio_oferta, v.fecha_alta, v.imagen, v.disponible, coalesce(pop.tickets, 0) tickets,
        case when not v_hay then 0
             else (select case when bool_and(p > 0) then sum(p) else 0 end
                   from (select web_busca_puntos(x.n, x.f, x.m, x.cods, t) p from unnest(v_pal) t) q)
                  + case when starts_with(x.n, v_q) then 20 else 0 end
        end puntos
      from v_web_articulo_publico v
      left join web_popularidad pop on pop.articulo_codigo = v.codigo
      cross join lateral (select web_busca_norm(v.nombre) n, web_busca_norm(coalesce(v.familia_nombre, '')) f, web_busca_norm(coalesce(v.marca, '')) m,
                                 array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null) cods,
                                 web_busca_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '') || ' ' || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.ref_proveedor, '')) todo) x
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
               case when p_orden = 'alfabetico' then nombre end asc nulls last,
               case when p_orden in ('nombre', 'relevancia') then puntos end desc nulls last,
               (imagen is null),
               case when p_orden in ('nombre', 'relevancia') then tickets end desc nulls last,
               (not disponible), nombre, codigo) rn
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
