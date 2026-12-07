-- Buscador de la web «con sentido» sin reglas a mano (Rober, 6/12/2026: «no me gustaría estar añadiendo reglas
-- continuamente al buscador»).
--
-- Cada artículo publicado lo lee UNA vez la IA (Edge Function «web-buscador-ia», Claude) y apunta:
--   · tipo:  qué ES el artículo, genérico («grapas», «destructoras de papel», «papel de fotocopia»).
--   · busca: cómo lo buscaría un cliente (sinónimos, nombre coloquial, para qué sirve: «folios», «grapar»…).
-- El buscador da mucho peso a «tipo» (por eso «grapas» saca grapas y no la destructora que «acepta grapas») y deja
-- que «busca» encuentre lo que el nombre no dice («folios» → papel de fotocopia). Se procesan solos los artículos
-- nuevos o que cambian de nombre (cada noche, y al acabar cada tanda si queda trabajo).
--
-- Además (velocidad): el texto de búsqueda de cada artículo se guarda ya preparado en web_busca_texto (se rehacía en
-- cada búsqueda: 2-3 s). Se pone al día cada hora y al guardar cada tanda de la IA. Un artículo publicado hace un rato
-- que aún no esté se prepara al vuelo: nunca se queda sin encontrar.
-- Tablas solo para el buscador: RLS sin políticas, solo las tocan funciones del servidor. No sale nada a la web.

-- ── lo que dice la IA de cada artículo ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.web_articulo_ia (
  articulo_codigo text primary key,
  nombre_base text not null,          -- nombre con el que se generó: si el artículo cambia de nombre, se rehace
  tipo text not null default '',
  busca text not null default '',
  generado_en timestamptz not null default now()
);
comment on table public.web_articulo_ia is 'Para el buscador de la web: qué es cada artículo (tipo) y cómo lo buscaría un cliente (busca), según la IA. Se rehace solo si el artículo cambia de nombre.';
alter table public.web_articulo_ia enable row level security;
revoke all on public.web_articulo_ia from anon, authenticated;

create or replace function public.fn_web_ia_pendientes(p_limite int default 40)
returns table(codigo text, nombre text, familia text, marca text)
language sql stable security definer set search_path to 'public' as $function$
  select v.codigo, v.nombre, v.familia_nombre, v.marca
  from v_web_articulo_publico v
  left join web_articulo_ia i on i.articulo_codigo = v.codigo
  where i.articulo_codigo is null or i.nombre_base is distinct from v.nombre
  order by (i.articulo_codigo is not null), v.codigo
  limit least(greatest(coalesce(p_limite, 40), 1), 100)
$function$;

-- ── texto de búsqueda ya preparado ───────────────────────────────────────────────────────────────────────────────
create table if not exists public.web_busca_texto (
  codigo text primary key,
  todo text not null,
  n text not null,
  f text not null,
  m text not null,
  cods text[] not null,
  tipo text not null default '',
  busca text not null default ''
);
comment on table public.web_busca_texto is 'Texto de búsqueda ya preparado de cada artículo publicado (nombre, familia, marca, códigos y lo de la IA, normalizados). Lo usa el buscador de la web.';
alter table public.web_busca_texto enable row level security;
revoke all on public.web_busca_texto from anon, authenticated;

create or replace function public.web_busca_texto_de(v v_web_articulo_publico)
returns text language sql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
  select web_busca_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '') || ' '
         || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.ref_proveedor, ''))
$function$;

-- Rehace el texto de todos (p_codigos null) o de unos pocos.
create or replace function public.fn_web_busca_texto_rehacer(p_codigos text[] default null)
returns int language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if p_codigos is null then delete from web_busca_texto;
  else delete from web_busca_texto where codigo = any(p_codigos); end if;
  insert into web_busca_texto (codigo, todo, n, f, m, cods, tipo, busca)
  select v.codigo,
         web_busca_texto_de(v) || ' ' || web_busca_norm(coalesce(i.tipo, '') || ' ' || coalesce(i.busca, '')),
         web_busca_norm(v.nombre), web_busca_norm(coalesce(v.familia_nombre, '')), web_busca_norm(coalesce(v.marca, '')),
         array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null),
         web_busca_norm(coalesce(i.tipo, '')), web_busca_norm(coalesce(i.busca, ''))
  from v_web_articulo_publico v
  left join web_articulo_ia i on i.articulo_codigo = v.codigo and i.nombre_base = v.nombre
  where p_codigos is null or v.codigo = any(p_codigos);
  get diagnostics n = row_count;
  return n;
end $function$;

-- Guarda una tanda de la IA: [{c, nombre, tipo, busca}] y pone al día su texto de búsqueda.
create or replace function public.fn_web_ia_guardar(p_filas jsonb)
returns int language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  insert into web_articulo_ia (articulo_codigo, nombre_base, tipo, busca, generado_en)
  select x.c, x.nombre, left(lower(btrim(coalesce(x.tipo, ''))), 80), left(lower(btrim(coalesce(x.busca, ''))), 400), now()
  from jsonb_to_recordset(p_filas) as x(c text, nombre text, tipo text, busca text)
  where x.c is not null and x.nombre is not null
  on conflict (articulo_codigo) do update set nombre_base = excluded.nombre_base, tipo = excluded.tipo, busca = excluded.busca,
    generado_en = excluded.generado_en;
  get diagnostics n = row_count;
  perform fn_web_busca_texto_rehacer(array(select x.c from jsonb_to_recordset(p_filas) as x(c text)));
  return n;
end $function$;

-- Despierta a la IA si quedan artículos por leer (llamada asíncrona, como el Fotógrafo).
create or replace function public.fn_web_ia_lanzar()
returns boolean language plpgsql security definer set search_path to 'public' as $function$
begin
  if not exists (select 1 from fn_web_ia_pendientes(1)) then return false; end if;
  perform net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/web-buscador-ia',
          body := '{}'::jsonb, timeout_milliseconds := 150000, headers := '{"Content-Type": "application/json"}'::jsonb);
  return true;
end $function$;

revoke all on function public.fn_web_ia_pendientes(int) from public, anon, authenticated;
revoke all on function public.fn_web_ia_guardar(jsonb) from public, anon, authenticated;
revoke all on function public.fn_web_ia_lanzar() from public, anon, authenticated;
revoke all on function public.fn_web_busca_texto_rehacer(text[]) from public, anon, authenticated;
revoke all on function public.web_busca_texto_de(v_web_articulo_publico) from public, anon, authenticated;
grant execute on function public.fn_web_ia_pendientes(int), public.fn_web_ia_guardar(jsonb), public.fn_web_ia_lanzar() to service_role;

-- ── puntos: ahora también «tipo» y «busca» ───────────────────────────────────────────────────────────────────────
drop function if exists public.web_busca_puntos(text, text, text, text[], text);
create or replace function public.web_busca_puntos(p_nombre text, p_familia text, p_marca text, p_codigos text[],
  p_tipo text, p_busca text, p_t text)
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
  -- lo que dice la IA: qué ES (mucho peso) y cómo lo busca la gente
  if p_tipo ~ pe then s := s + 35; elsif p_tipo ~ pp then s := s + 6; end if;
  if p_busca ~ pe then s := s + 12; elsif p_busca ~ pp then s := s + 3; end if;
  return s;
end $function$;
revoke all on function public.web_busca_puntos(text, text, text, text[], text, text, text) from public, anon, authenticated;

-- Palabras vacías de quien escribe como habla («busco algo para grapar»).
create or replace function public.web_busca_palabras(p_texto text)
returns text[] language sql immutable parallel safe set search_path to 'pg_catalog', 'public' as $function$
  select coalesce(array_agg(t order by o), '{}') from (
    select btrim(x, './-') t, o
    from unnest(regexp_split_to_array(web_busca_norm(left(coalesce(p_texto, ''), 80)), '[^a-z0-9/.\-]+')) with ordinality u(x, o)
  ) w
  where t <> '' and (t ~ '^[0-9]' or length(t) >= 2)
    and t not in ('de','del','la','el','los','las','lo','para','con','y','e','o','u','en','a','al','un','una','unos','unas','por','que',
                  'mi','tu','su','algo','alguno','alguna','busco','buscar','quiero','necesito','tienen','teneis','hay','vendeis','venden',
                  'comprar','precio','me','se','le','como')
    and o <= 12
$function$;

-- Vocabulario del corrector: también con lo de la IA. Y el texto preparado, cada noche y cada hora.
create or replace function public.fn_web_vocabulario_rehacer()
returns int language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  perform fn_web_busca_texto_rehacer(null);
  delete from web_vocabulario;
  insert into web_vocabulario (palabra, veces)
  select w, count(*)
  from web_busca_texto t, regexp_split_to_table(t.n || ' ' || t.f || ' ' || t.m || ' ' || t.tipo || ' ' || t.busca, '[^a-z0-9]+') w
  where length(w) >= 3 and w !~ '^[0-9]+$'
  group by w;
  get diagnostics n = row_count;

  delete from web_popularidad;
  insert into web_popularidad (articulo_codigo, tickets)
  select articulo_codigo, count(distinct (oficina, id_venta))
  from gw_venta_linea
  where fecha >= current_date - 365 and cantidad > 0 and articulo_codigo is not null
  group by articulo_codigo;
  perform fn_web_ia_lanzar();   -- artículos nuevos o con nombre cambiado
  return n;
end $function$;

select fn_web_busca_texto_rehacer(null);
select cron.unschedule(jobid) from cron.job where jobname = 'web_busca_texto';
select cron.schedule('web_busca_texto', '7 * * * *', 'select public.fn_web_busca_texto_rehacer(null)');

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
                   from (select web_busca_puntos(coalesce(bt.n, web_busca_norm(v.nombre)), coalesce(bt.f, web_busca_norm(coalesce(v.familia_nombre, ''))),
                                                 coalesce(bt.m, web_busca_norm(coalesce(v.marca, ''))),
                                                 coalesce(bt.cods, array_remove(array[web_norm(v.codigo), web_norm(v.ean), web_norm(v.ref_proveedor)], null)),
                                                 coalesce(bt.tipo, ''), coalesce(bt.busca, ''), t) p
                         from unnest(v_pal) t) q)
                  + case when starts_with(coalesce(bt.n, web_busca_norm(v.nombre)), v_q) then 20 else 0 end
        end puntos
      from v_web_articulo_publico v
      left join web_popularidad pop on pop.articulo_codigo = v.codigo
      left join web_busca_texto bt on bt.codigo = v.codigo
      -- Texto ya preparado (tabla al día); si un artículo aún no está (publicado hace un rato), se prepara aquí.
      cross join lateral (select case when not v_hay then null when bt.codigo is not null then bt.todo else web_busca_texto_de(v) end todo) x0
      where (p_familia is null or exists (select 1 from unnest(string_to_array(left(p_familia, 400), ',')) pf where pf <> '' and starts_with(v.familia, btrim(pf))))
        and (p_marca is null or v.marca = p_marca)
        and (not coalesce(p_solo_ofertas, false) or v.precio_oferta is not null)
        -- filtro rápido antes de puntuar: cada raíz tiene que estar en algún sitio
        and (not v_hay or not exists (select 1 from unnest(v_raiz) rz where position(rz in x0.todo) = 0))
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
