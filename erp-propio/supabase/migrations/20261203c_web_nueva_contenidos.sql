-- =====================================================================================================================
-- WEB NUEVA (en pruebas): contenidos editables desde el ERP + lectura pública de solo lectura para la web.
-- Encargo de Rober (nota 259, 3/12/2026). La web va aparte del ERP (carpeta web-nueva/, sitio de Netlify de pruebas
-- con noindex). No toca WooCommerce ni GeminisWin.
--
-- Qué hay aquí:
--   1. web_ajuste      ajustes generales de la web (tarifa de web, IGIC, almacén del stock, datos de contacto…).
--   2. web_bloque      bloques de la portada (hero, banners, destacados, testimonios, FAQ, textos…), con orden,
--                      publicado y fechas.
--   3. web_pagina      páginas (aviso legal, privacidad, envíos, sobre nosotros…).
--   4. web_articulo    lo que el ERP añade a cada artículo para la web (nombre, textos, fotos) SIN pisar lo que trae
--                      GeminisWin: el espejo nunca escribe aquí.
--   5. Bucket público «web» para fotos (lectura pública; subir/borrar solo quien puede editar la web).
--   6. Funciones públicas web_publica_* (las únicas que puede llamar la web con la clave anon): solo artículos
--      publicados, familias y marcas publicadas, precio de web y contenidos publicados. NUNCA costes, márgenes,
--      proveedores ni clientes.
--   7. El espejo pasa también a articulo la descripción, categoría, observaciones, fabricante y URL web de GeminisWin
--      (antes se quedaban en carga_dbf) + relleno de una vez.
--
-- Permisos: editar = fn_puede('/web/contenidos') (administradores o grupos con permiso «/web»). Leer en el ERP =
-- cualquiera con sesión. La web (anon) no lee ninguna tabla: solo llama a las funciones web_publica_*.
-- =====================================================================================================================

-- 1. Ajustes -------------------------------------------------------------------------------------------------------
create table if not exists public.web_ajuste (
  clave text primary key,
  valor jsonb not null,
  descripcion text,
  publico boolean not null default true,
  actualizado_por text default public.fn_empleado_actual(),
  actualizado_en timestamptz not null default now()
);
comment on table public.web_ajuste is 'Web nueva: ajustes generales (clave → valor). publico = la web los puede leer.';
alter table public.web_ajuste enable row level security;
drop policy if exists web_ajuste_lee on public.web_ajuste;
create policy web_ajuste_lee on public.web_ajuste for select to authenticated using (true);
drop policy if exists web_ajuste_edita on public.web_ajuste;
create policy web_ajuste_edita on public.web_ajuste for all to authenticated
  using ((select public.fn_puede('/web/contenidos'))) with check ((select public.fn_puede('/web/contenidos')));
drop trigger if exists trg_auditoria_web_ajuste on public.web_ajuste;
create trigger trg_auditoria_web_ajuste after insert or update or delete on public.web_ajuste
  for each row execute function public.fn_auditoria_trigger();

insert into public.web_ajuste (clave, valor, descripcion, publico) values
  ('nivel_tarifa', '0', 'Tarifa de la que sale el precio de web (0 = General / PVP). PENDIENTE de decidir con Rober.', false),
  ('precio_con_igic', 'false', 'true = la web enseña el precio con IGIC; false = sin IGIC (como ofipapel.net hoy). PENDIENTE de decidir con Rober.', true),
  ('almacen_stock', '"01"', 'Almacén cuyo stock dice si un artículo está disponible (solo se enseña «disponible / consultar», nunca la cantidad).', false),
  ('tienda', '{"nombre":"Ofipapel","telefono":"","correo":"","whatsapp":"","direccion":"","horario":""}', 'Datos de contacto que salen en la cabecera y el pie.', true),
  ('redes', '{"facebook":"","instagram":"","linkedin":""}', 'Enlaces a redes sociales.', true),
  ('aviso_superior', '{"texto":"","enlace":"","publicado":false}', 'Franja de aviso encima de la cabecera.', true)
on conflict (clave) do nothing;

-- 2. Bloques de portada --------------------------------------------------------------------------------------------
create table if not exists public.web_bloque (
  id bigint generated always as identity primary key,
  zona text not null default 'portada',
  tipo text not null check (tipo in ('hero','banner','destacados','categorias','marcas','testimonio','faq','texto','cta','estadistica','novedades')),
  orden integer not null default 100,
  titulo text,
  subtitulo text,
  texto text,
  imagen_url text,
  enlace_url text,
  enlace_texto text,
  datos jsonb not null default '{}'::jsonb,
  publicado boolean not null default false,
  fecha_desde date,
  fecha_hasta date,
  creado_por text default public.fn_empleado_actual(),
  creado_en timestamptz not null default now(),
  actualizado_por text default public.fn_empleado_actual(),
  actualizado_en timestamptz not null default now(),
  check (fecha_hasta is null or fecha_desde is null or fecha_hasta >= fecha_desde)
);
comment on table public.web_bloque is 'Web nueva: bloques de contenido (hero, banners, testimonios, FAQ…). Solo salen en la web los publicados y en fechas.';
create index if not exists web_bloque_zona_idx on public.web_bloque (zona, tipo, orden);
alter table public.web_bloque enable row level security;
drop policy if exists web_bloque_lee on public.web_bloque;
create policy web_bloque_lee on public.web_bloque for select to authenticated using (true);
drop policy if exists web_bloque_edita on public.web_bloque;
create policy web_bloque_edita on public.web_bloque for all to authenticated
  using ((select public.fn_puede('/web/contenidos'))) with check ((select public.fn_puede('/web/contenidos')));
drop trigger if exists trg_auditoria_web_bloque on public.web_bloque;
create trigger trg_auditoria_web_bloque after insert or update or delete on public.web_bloque
  for each row execute function public.fn_auditoria_trigger();

-- 3. Páginas -------------------------------------------------------------------------------------------------------
create table if not exists public.web_pagina (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  titulo text not null,
  contenido_html text not null default '',
  descripcion_seo text,
  en_pie boolean not null default true,
  orden integer not null default 100,
  publicado boolean not null default false,
  actualizado_por text default public.fn_empleado_actual(),
  actualizado_en timestamptz not null default now()
);
comment on table public.web_pagina is 'Web nueva: páginas (legales, corporativas). El contenido es HTML sencillo; la web lo limpia antes de pintarlo.';
alter table public.web_pagina enable row level security;
drop policy if exists web_pagina_lee on public.web_pagina;
create policy web_pagina_lee on public.web_pagina for select to authenticated using (true);
drop policy if exists web_pagina_edita on public.web_pagina;
create policy web_pagina_edita on public.web_pagina for all to authenticated
  using ((select public.fn_puede('/web/contenidos'))) with check ((select public.fn_puede('/web/contenidos')));
drop trigger if exists trg_auditoria_web_pagina on public.web_pagina;
create trigger trg_auditoria_web_pagina after insert or update or delete on public.web_pagina
  for each row execute function public.fn_auditoria_trigger();

-- 4. Lo que el ERP añade a cada artículo para la web ----------------------------------------------------------------
create table if not exists public.web_articulo (
  articulo_codigo text primary key references public.articulo (codigo_interno) on delete cascade,
  nombre text,
  descripcion_corta text,
  descripcion_larga text,
  imagen_principal text,
  imagenes jsonb not null default '[]'::jsonb,
  imagen_origen text check (imagen_origen in ('geminiswin','woocommerce','manual')),
  seo_titulo text,
  seo_descripcion text,
  oculto boolean not null default false,
  actualizado_por text default public.fn_empleado_actual(),
  actualizado_en timestamptz not null default now()
);
comment on table public.web_articulo is 'Web nueva: textos y fotos propios de la web por artículo. Manda sobre lo de GeminisWin y el espejo no lo toca. oculto = no sale aunque esté publicado en GeminisWin.';
alter table public.web_articulo enable row level security;
drop policy if exists web_articulo_lee on public.web_articulo;
create policy web_articulo_lee on public.web_articulo for select to authenticated using (true);
drop policy if exists web_articulo_edita on public.web_articulo;
create policy web_articulo_edita on public.web_articulo for all to authenticated
  using ((select public.fn_puede('/web/contenidos'))) with check ((select public.fn_puede('/web/contenidos')));
drop trigger if exists trg_auditoria_web_articulo on public.web_articulo;
create trigger trg_auditoria_web_articulo after insert or update or delete on public.web_articulo
  for each row execute function public.fn_auditoria_trigger();

-- Fecha de modificación al día en las cuatro tablas.
create or replace function public.fn_web_tocar() returns trigger language plpgsql set search_path = public as $$
begin
  new.actualizado_en := now();
  new.actualizado_por := coalesce(public.fn_empleado_actual(), new.actualizado_por);
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['web_ajuste','web_bloque','web_pagina','web_articulo'] loop
    execute format('drop trigger if exists trg_%1$s_tocar on public.%1$s', t);
    execute format('create trigger trg_%1$s_tocar before update on public.%1$s for each row execute function public.fn_web_tocar()', t);
  end loop;
end $$;

-- 5. Bucket público de fotos -----------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('web', 'web', true, 5242880, array['image/jpeg','image/png','image/webp','image/svg+xml','image/gif'])
on conflict (id) do nothing;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'web_sube') then
    create policy web_sube on storage.objects for insert to authenticated
      with check (bucket_id = 'web' and (select public.fn_puede('/web/contenidos')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'web_cambia') then
    create policy web_cambia on storage.objects for update to authenticated
      using (bucket_id = 'web' and (select public.fn_puede('/web/contenidos')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'web_borra') then
    create policy web_borra on storage.objects for delete to authenticated
      using (bucket_id = 'web' and (select public.fn_puede('/web/contenidos')));
  end if;
  -- Listar el bucket desde el ERP (la web pública baja las fotos por su URL pública, sin listar).
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'web_lista') then
    create policy web_lista on storage.objects for select to authenticated using (bucket_id = 'web');
  end if;
end $$;

-- 6. Lectura pública -------------------------------------------------------------------------------------------------
create or replace function public.web_norm(t text) returns text language sql immutable parallel safe as $$
  select lower(translate(coalesce(t, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))
$$;

create index if not exists articulo_web_publicado_idx on public.articulo (familia_codigo) where web_publicado;

-- Artículos que salen en la web, con todo lo que la web puede ver (y nada más). Vista interna: no se concede a anon.
create or replace view public.v_web_articulo_publico with (security_invoker = true) as
with aj as (
  select coalesce((select (valor #>> '{}')::smallint from public.web_ajuste where clave = 'nivel_tarifa'), 0) nivel,
         coalesce((select (valor #>> '{}')::boolean from public.web_ajuste where clave = 'precio_con_igic'), false) con_igic,
         coalesce((select valor #>> '{}' from public.web_ajuste where clave = 'almacen_stock'), '01') almacen
)
select a.codigo_interno codigo,
  coalesce(nullif(w.nombre, ''), nullif(a.web_descripcion, ''), a.descripcion) nombre,
  coalesce(nullif(w.descripcion_corta, ''), nullif(a.descripcion_corta, '')) descripcion_corta,
  coalesce(nullif(w.descripcion_larga, ''), case when not coalesce(a.web_sin_observaciones, false) then nullif(a.web_observaciones, '') end) descripcion,
  a.familia_codigo familia, f.descripcion familia_nombre,
  a.marca_codigo marca, nullif(a.web_fabricante, '') fabricante,
  nullif(a.codigo_barras_principal, '') ean,
  a.igic_pct,
  p.precio_sin_igic,
  o.oferta_sin_igic,
  aj.con_igic,
  round(case when aj.con_igic then p.precio_sin_igic * (1 + coalesce(a.igic_pct, 0) / 100) else p.precio_sin_igic end, 2) precio,
  round(case when o.oferta_sin_igic is null then null when aj.con_igic then o.oferta_sin_igic * (1 + coalesce(a.igic_pct, 0) / 100) else o.oferta_sin_igic end, 2) precio_oferta,
  case when o.oferta_sin_igic is not null then a.oferta_fecha_hasta end oferta_hasta,
  (coalesce(a.sin_control_stock, false) or coalesce(s.cantidad_disponible, s.cantidad_actual, 0) > 0) disponible,
  case when coalesce(a.web_sin_imagen, false) then null
       else coalesce(nullif(w.imagen_principal, ''), case when a.imagen_url ~ '^https://' then a.imagen_url end) end imagen,
  case when coalesce(a.web_sin_imagen, false) then '[]'::jsonb else coalesce(w.imagenes, '[]'::jsonb) end imagenes,
  coalesce(a.web_destacado, false) destacado,
  a.fecha_alta,
  w.seo_titulo, w.seo_descripcion
from public.articulo a
cross join aj
left join public.web_articulo w on w.articulo_codigo = a.codigo_interno
left join public.familia f on f.codigo = a.familia_codigo
left join public.articulo_almacen_stock s on s.articulo_codigo = a.codigo_interno and s.almacen_codigo = aj.almacen
left join lateral (
  select case when aj.nivel = 0 then a.pvp
              else coalesce((select n.pvp from public.articulo_precio_nivel n where n.articulo_codigo = a.codigo_interno and n.nivel_tarifa = aj.nivel), a.pvp) end precio_sin_igic
) p on true
left join lateral (
  select a.precio_oferta oferta_sin_igic
  where not coalesce(a.web_sin_oferta, false) and coalesce(a.precio_oferta, 0) > 0 and a.precio_oferta < p.precio_sin_igic
    and (a.oferta_fecha_desde is null or a.oferta_fecha_desde <= current_date)
    and (a.oferta_fecha_hasta is not null and a.oferta_fecha_hasta >= current_date)
) o on true
where a.web_publicado
  and coalesce(a.activo, true)
  and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
  and coalesce(p.precio_sin_igic, 0) > 0
  and not coalesce(w.oculto, false)
  and (f.codigo is null or coalesce(f.web_publicada, false));
-- La marca NO filtra: en GeminisWin hay artículos publicados en la web con marca sin publicar (1.915 de ellos están hoy
-- en WooCommerce). marca.web_publicada solo decide qué marcas salen en el escaparate de marcas.
comment on view public.v_web_articulo_publico is 'Web nueva: artículos que salen en la web y los campos que la web puede ver. Solo la usan las funciones web_publica_* (y el ERP para la vista previa).';
revoke all on public.v_web_articulo_publico from anon, public;
grant select on public.v_web_articulo_publico to authenticated;

-- JSON de un artículo para la web.
create or replace function public.web_articulo_json(v public.v_web_articulo_publico) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'codigo', v.codigo, 'nombre', v.nombre, 'corta', v.descripcion_corta, 'familia', v.familia,
    'familia_nombre', v.familia_nombre, 'marca', v.marca, 'fabricante', v.fabricante, 'ean', v.ean,
    'precio', v.precio, 'oferta', v.precio_oferta, 'oferta_hasta', v.oferta_hasta, 'igic', v.igic_pct,
    'con_igic', v.con_igic, 'disponible', v.disponible, 'imagen', v.imagen, 'destacado', v.destacado))
$$;

-- Portada: ajustes públicos, bloques publicados y en fechas, destacados, familias de primer nivel y marcas.
create or replace function public.web_publica_portada() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ajustes', (select coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb) from web_ajuste where publico),
    'bloques', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', id, 'tipo', tipo, 'orden', orden, 'titulo', titulo, 'subtitulo', subtitulo, 'texto', texto,
        'imagen', imagen_url, 'enlace', enlace_url, 'enlace_texto', enlace_texto, 'datos', datos)) order by tipo, orden, id), '[]'::jsonb)
      from web_bloque where zona = 'portada' and publicado
        and (fecha_desde is null or fecha_desde <= current_date) and (fecha_hasta is null or fecha_hasta >= current_date)),
    'destacados', (select coalesce(jsonb_agg(web_articulo_json(v::public.v_web_articulo_publico) order by v.nombre), '[]'::jsonb)
      from (select * from v_web_articulo_publico where destacado order by nombre limit 24) v),
    'novedades', (select coalesce(jsonb_agg(web_articulo_json(v::public.v_web_articulo_publico)), '[]'::jsonb)
      from (select * from v_web_articulo_publico where imagen is not null order by fecha_alta desc nulls last, codigo desc limit 24) v),
    'familias', (select coalesce(jsonb_agg(jsonb_build_object('codigo', f.codigo, 'nombre', coalesce(nullif(f.web_descripcion, ''), f.descripcion), 'imagen', case when f.imagen_url ~ '^https://' then f.imagen_url end) order by f.codigo), '[]'::jsonb)
      from familia f where length(f.codigo) = 2 and coalesce(f.web_publicada, false)
        and exists (select 1 from v_web_articulo_publico v where starts_with(v.familia, f.codigo))),
    'marcas', (select coalesce(jsonb_agg(jsonb_build_object('codigo', m.codigo, 'imagen', case when m.imagen_url ~ '^https://' then m.imagen_url end) order by m.codigo), '[]'::jsonb)
      from marca m where coalesce(m.web_publicada, false) and exists (select 1 from v_web_articulo_publico v where v.marca = m.codigo)),
    'generado', now())
$$;

-- Catálogo con búsqueda, familia (incluye subfamilias), marca, orden y páginas.
create or replace function public.web_publica_catalogo(p_buscar text default null, p_familia text default null,
  p_marca text default null, p_orden text default 'nombre', p_limite integer default 24, p_desde integer default 0,
  p_solo_ofertas boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_lim int := least(greatest(coalesce(p_limite, 24), 1), 60);
  v_desde int := least(greatest(coalesce(p_desde, 0), 0), 20000);
  v_pal text[];
  r jsonb;
begin
  v_pal := array(select x from unnest(regexp_split_to_array(web_norm(left(coalesce(p_buscar, ''), 80)), '\s+')) x where length(x) >= 2 limit 6);
  with base as (
    select v.* from v_web_articulo_publico v
    where (p_familia is null or starts_with(v.familia, p_familia))
      and (p_marca is null or v.marca = p_marca)
      and (not coalesce(p_solo_ofertas, false) or v.precio_oferta is not null)
      and (cardinality(v_pal) = 0 or not exists (
        select 1 from unnest(v_pal) w
        where position(w in web_norm(v.nombre || ' ' || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.marca, '') || ' ' || coalesce(v.fabricante, ''))) = 0))
  ), pag as (
    select * from base
    order by case when p_orden = 'precio' then coalesce(precio_oferta, precio) end asc nulls last,
             case when p_orden = 'precio_desc' then coalesce(precio_oferta, precio) end desc nulls last,
             case when p_orden = 'novedad' then fecha_alta end desc nulls last,
             (imagen is null), nombre, codigo
    limit v_lim offset v_desde
  )
  select jsonb_build_object('total', (select count(*) from base), 'desde', v_desde, 'limite', v_lim,
    'articulos', coalesce((select jsonb_agg(web_articulo_json(pag::public.v_web_articulo_publico)) from pag), '[]'::jsonb)) into r;
  return r;
end $$;

-- Ficha de un artículo.
create or replace function public.web_publica_articulo(p_codigo text) returns jsonb
language sql stable security definer set search_path = public as $$
  select web_articulo_json(v) || jsonb_strip_nulls(jsonb_build_object('descripcion', v.descripcion, 'imagenes', v.imagenes,
         'seo_titulo', v.seo_titulo, 'seo_descripcion', v.seo_descripcion))
  from v_web_articulo_publico v where v.codigo = p_codigo
$$;

-- Árbol de familias publicadas que tienen artículos en la web.
create or replace function public.web_publica_familias() returns jsonb
language sql stable security definer set search_path = public as $$
  with con as (select familia, count(*) n from v_web_articulo_publico group by familia)
  select coalesce(jsonb_agg(jsonb_build_object('codigo', f.codigo, 'nombre', coalesce(nullif(f.web_descripcion, ''), f.descripcion),
           'padre', case length(f.codigo) when 6 then left(f.codigo, 4) when 4 then left(f.codigo, 2) end,
           'articulos', (select sum(n) from con where starts_with(con.familia, f.codigo))) order by f.codigo), '[]'::jsonb)
  from familia f
  where coalesce(f.web_publicada, false) and exists (select 1 from con where starts_with(con.familia, f.codigo))
$$;

-- Una página publicada, o la lista de páginas del pie si no se pasa slug.
create or replace function public.web_publica_pagina(p_slug text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p_slug is null then
      (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'titulo', titulo, 'en_pie', en_pie) order by orden, titulo), '[]'::jsonb) from web_pagina where publicado)
    else
      (select jsonb_build_object('slug', slug, 'titulo', titulo, 'html', contenido_html, 'seo', descripcion_seo) from web_pagina where publicado and slug = p_slug)
  end
$$;

do $$ declare f text; begin
  foreach f in array array['web_publica_portada()','web_publica_catalogo(text,text,text,text,integer,integer,boolean)',
    'web_publica_articulo(text)','web_publica_familias()','web_publica_pagina(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
revoke all on function public.web_articulo_json(public.v_web_articulo_publico) from public, anon;
grant execute on function public.web_articulo_json(public.v_web_articulo_publico) to authenticated;
revoke all on table public.web_ajuste, public.web_bloque, public.web_pagina, public.web_articulo from anon;

-- 7. Espejo: campos web de GeminisWin que no se copiaban ------------------------------------------------------------
-- Se cambia la función viva por sustitución de texto (para no pisar los retoques que ha tenido desde el 27/10).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_carga_gw_articulo()'::regprocedure);
  if position('WEBOBSERV' in d) = 0 then
    n := replace(d, 'web_publicado, web_fecha_baja, web_id_link, web_destacado, web_sin_observaciones, web_sin_oferta,',
                    'web_publicado, web_fecha_baja, web_id_link, web_destacado, web_sin_observaciones, web_sin_oferta,
      web_descripcion, web_observaciones, web_categoria, web_fabricante, web_url,');
    n := replace(n, 'gw_b(d,''WEBNOOFERT''),',
                    'gw_b(d,''WEBNOOFERT''),
      gw_t(d,''WEBDESCRIP''), gw_t(d,''WEBOBSERV''), gw_t(d,''WEBCATEGOR''), gw_t(d,''WEBFABRICA''), gw_t(d,''WEBURL''),');
    n := replace(n, 'web_sin_oferta = excluded.web_sin_oferta,',
                    'web_sin_oferta = excluded.web_sin_oferta, web_descripcion = excluded.web_descripcion,
      web_observaciones = excluded.web_observaciones, web_categoria = excluded.web_categoria,
      web_fabricante = excluded.web_fabricante, web_url = excluded.web_url,');
    if n = d or (length(n) - length(d)) < 300 then
      raise exception 'fn_carga_gw_articulo ha cambiado: no se ha podido añadir los campos web. Revísala a mano.';
    end if;
    execute n;
  end if;
end $$;

-- Relleno desde lo ya recibido (carga del servidor: sin apuntes de auditoría uno a uno).
-- OJO (3/12/2026): hacerlo de una sola vez (UPDATE … FROM carga_dbf sobre los 142.000 artículos) tumbó la base por
-- memoria (reinicio a las 23:00:31 UTC, recuperada sola en 4 s, sin pérdida: la transacción se deshizo). Se hizo así,
-- con una tabla auxiliar y lotes de ≤ 3.800 artículos (14.926 con algún campo web), cada lote en su propia llamada:
--   create table public.tmp_web_relleno as select clave codigo, gw_t(datos,'WEBDESCRIP') d, gw_t(datos,'WEBOBSERV') o,
--     gw_t(datos,'WEBCATEGOR') c, gw_t(datos,'WEBFABRICA') f, gw_t(datos,'WEBURL') u
--     from carga_dbf where tabla = 'ARTICULO' and datos ?| array['WEBDESCRIP','WEBOBSERV','WEBCATEGOR','WEBFABRICA','WEBURL'];
--   (por lote) select set_config('erp.sin_auditoria','on',true);
--     update articulo a set web_descripcion = t.d, … from (siguientes N de tmp_web_relleno) t where a.codigo_interno = t.codigo;
--   drop table public.tmp_web_relleno;
-- A partir de ahí lo mantiene al día el espejo (fn_carga_gw_articulo, arriba).
