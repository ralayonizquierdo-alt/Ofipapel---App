-- Ofertas a demanda (Rober, 19/12/2026): hojas de oferta en PDF con los artículos que elija el comercial
-- (por código, referencia del proveedor, código de barras o nombre), con el mismo estilo que los catálogos.
-- Los precios salen de la tarifa elegida (por defecto la 1, la de los catálogos y de ofipapel.net), sin IGIC;
-- cada artículo puede llevar además un precio de oferta puesto a mano.
create table if not exists public.oferta_demanda (
  id bigint generated always as identity primary key,
  titulo text not null check (btrim(titulo) <> ''),
  subtitulo text,
  valida_hasta date,
  nivel_tarifa smallint not null default 1 references public.nivel_tarifa (nivel),
  por_hoja smallint not null default 8 check (por_hoja in (4, 6, 8, 10)),
  nota text,
  -- [{ "codigo": "97019", "precio_oferta": 899.00 | null, "nombre": "texto propio" | null }]
  lineas jsonb not null default '[]'::jsonb check (jsonb_typeof(lineas) = 'array'),
  creado_por text default public.fn_empleado_actual(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
alter table public.oferta_demanda enable row level security;
revoke all on public.oferta_demanda from anon;
grant select, insert, update, delete on public.oferta_demanda to authenticated;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'oferta_demanda_todo') then
    create policy oferta_demanda_todo on public.oferta_demanda for all to authenticated
      using ((select public.fn_puede('/ofertas-demanda'))) with check ((select public.fn_puede('/ofertas-demanda')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_oferta_demanda') then
    create trigger trg_auditoria_oferta_demanda after insert or update or delete on public.oferta_demanda
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

insert into public.permiso (codigo, descripcion, modulo, tipo, orden)
values ('/ofertas-demanda', 'Ofertas a demanda', 'Ventas', 'menu', 19)
on conflict (codigo) do nothing;

-- Lo que la hoja enseña de un artículo. Nunca costes ni márgenes.
create or replace function public.fn_oferta_articulo_json(p_codigo text, p_nivel integer) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'codigo', a.codigo_interno,
    'nombre', coalesce(nullif(w.nombre, ''), nullif(a.web_descripcion, ''), a.descripcion),
    'descripcion', left(coalesce(nullif(w.descripcion_corta, ''), nullif(a.descripcion_corta, ''),
        case when not coalesce(a.web_sin_observaciones, false) then nullif(a.web_observaciones, '') end), 400),
    'familia', f.descripcion,
    'referencia', nullif(btrim(a.codigo_compra_habitual), ''),
    'imagen', coalesce(nullif(w.imagen_principal, ''), case when a.imagen_url ~ '^https://' then a.imagen_url end),
    'precio', coalesce((select n.pvp from articulo_precio_nivel n where n.articulo_codigo = a.codigo_interno and n.nivel_tarifa = p_nivel), a.pvp),
    'de_baja', a.fecha_baja is not null)
  from articulo a
  left join web_articulo w on w.articulo_codigo = a.codigo_interno
  left join familia f on f.codigo = a.familia_codigo
  where a.codigo_interno = p_codigo
$$;
revoke all on function public.fn_oferta_articulo_json(text, integer) from public, anon, authenticated;

-- Los artículos de una oferta, en el orden pedido.
create or replace function public.fn_oferta_articulos(p_codigos text[], p_nivel integer default 1) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para las ofertas a demanda.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(fn_oferta_articulo_json(c, p_nivel) order by o)
                     from unnest(coalesce(p_codigos, '{}')) with ordinality t(c, o)
                    where fn_oferta_articulo_json(c, p_nivel) is not null), '[]'::jsonb);
end $$;
revoke all on function public.fn_oferta_articulos(text[], integer) from public, anon;
grant execute on function public.fn_oferta_articulos(text[], integer) to authenticated;

-- Buscar un artículo para añadirlo: código exacto → referencia del proveedor → código de barras → nombre.
create or replace function public.fn_oferta_buscar(p_texto text, p_nivel integer default 1) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t text := btrim(coalesce(p_texto, '')); r jsonb;
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para las ofertas a demanda.' using errcode = '42501'; end if;
  if length(t) < 2 then return '[]'::jsonb; end if;
  select jsonb_agg(fn_oferta_articulo_json(codigo_interno, p_nivel)) into r from (
    select a.codigo_interno from articulo a
     where a.fecha_baja is null
       and (a.codigo_interno = t or ltrim(a.codigo_interno, '0') = ltrim(t, '0')
            or upper(btrim(a.codigo_compra_habitual)) = upper(t) or a.codigo_barras_principal = t)
     order by (a.codigo_interno = t) desc, a.codigo_interno limit 12) x;
  if r is not null then return r; end if;
  select jsonb_agg(fn_oferta_articulo_json(codigo_interno, p_nivel)) into r from (
    select a.codigo_interno from articulo a
     where a.fecha_baja is null
       and (select bool_and(a.descripcion ilike '%' || p || '%') from regexp_split_to_table(t, '\s+') p where p <> '')
     order by a.descripcion limit 20) x;
  return coalesce(r, '[]'::jsonb);
end $$;
revoke all on function public.fn_oferta_buscar(text, integer) from public, anon;
grant execute on function public.fn_oferta_buscar(text, integer) to authenticated;

-- Datos de contacto del pie de la hoja (teléfono, WhatsApp, correo, web, dirección). Se guardan en la base de
-- datos (web_ajuste, clave «oferta_contacto», no pública) y se cambian desde la propia pantalla: no van al repositorio.
create or replace function public.fn_oferta_contacto() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para las ofertas a demanda.' using errcode = '42501'; end if;
  return coalesce((select valor from web_ajuste where clave = 'oferta_contacto'), '{}'::jsonb);
end $$;
revoke all on function public.fn_oferta_contacto() from public, anon;
grant execute on function public.fn_oferta_contacto() to authenticated;

create or replace function public.fn_oferta_contacto_guardar(p_datos jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para las ofertas a demanda.' using errcode = '42501'; end if;
  if jsonb_typeof(p_datos) is distinct from 'object' then raise exception 'Datos no válidos.' using errcode = '22023'; end if;
  insert into web_ajuste (clave, valor, publico, descripcion, actualizado_por)
  values ('oferta_contacto', p_datos, false, 'Pie de contacto de las hojas de oferta a demanda.', fn_empleado_actual())
  on conflict (clave) do update set valor = excluded.valor, actualizado_en = now(), actualizado_por = excluded.actualizado_por;
end $$;
revoke all on function public.fn_oferta_contacto_guardar(jsonb) from public, anon;
grant execute on function public.fn_oferta_contacto_guardar(jsonb) to authenticated;

-- Quien ya puede hacer presupuestos puede hacer hojas de oferta.
insert into public.rol_permiso (rol_id, permiso_codigo)
select distinct rp.rol_id, '/ofertas-demanda' from public.rol_permiso rp where rp.permiso_codigo = '/presupuestos'
on conflict do nothing;
