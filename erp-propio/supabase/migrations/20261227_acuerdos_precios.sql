-- Ventas → Acuerdos de precios (Rober, 26-27/12/2026). Los acuerdos son los de GeminisWin (Almacén → Modificación de
-- precios), copiados por el espejo en gw_modificacion_precio(_linea): GeminisWin sigue mandando. El ERP añade lo que
-- GeminisWin no guarda: a qué clientes o tipo de cliente se aplica cada acuerdo, qué acuerdo lo sustituye y notas; y
-- avisa de vencimientos, subidas de coste y márgenes bajos.
-- Precio del acuerdo = la tarifa que se copió a los clientes (ACTCLITAR → pvp_N); si no hay, el PVP general.

create table if not exists public.acuerdo_precio_ficha (
  codigo text primary key,
  sustituido_por text,
  notas text,
  actualizado_en timestamptz not null default now(),
  actualizado_por text
);
create table if not exists public.acuerdo_precio_cliente (
  id bigint generated always as identity primary key,
  codigo text not null,
  cliente_codigo text references public.cliente(codigo),
  tipo_cliente_codigo text references public.tipo_cliente(codigo),
  check ((cliente_codigo is null) <> (tipo_cliente_codigo is null))
);
create unique index if not exists acuerdo_precio_cliente_u on public.acuerdo_precio_cliente (codigo, coalesce(cliente_codigo, ''), coalesce(tipo_cliente_codigo, ''));
create table if not exists public.acuerdo_precio_parametro (
  id smallint primary key default 1 check (id = 1),
  dias_aviso int not null default 30,
  subida_coste_pct numeric not null default 5,
  margen_minimo_pct numeric not null default 10
);
insert into public.acuerdo_precio_parametro (id) values (1) on conflict do nothing;

do $$
declare t text;
begin
  foreach t in array array['acuerdo_precio_ficha', 'acuerdo_precio_cliente', 'acuerdo_precio_parametro'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select fn_puede(''/acuerdos-precios'')))', t || '_ver', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop trigger if exists %I on public.%I', 'trg_auditoria_' || t, t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
  end loop;
end $$;

-- Las dos renovaciones que dijo Rober (27/12/2026).
insert into public.acuerdo_precio_ficha (codigo, sustituido_por, actualizado_por) values
  ('0000002430', '0000002434', 'Rober'), ('0000002456', '0000002463', 'Rober')
on conflict (codigo) do nothing;

-- Líneas con precio del acuerdo, coste de entonces y coste de hoy.
create or replace function reparto_privado.acuerdo_lineas(p_codigo text)
returns table (codigo text, articulo_codigo text, descripcion text, precio numeric, coste_acuerdo numeric, coste_hoy numeric,
               de_baja boolean, cantidad numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select l.codigo, l.articulo_codigo, coalesce(a.descripcion, l.descripcion),
         case m.cliente_tarifa when '0' then l.pvp_0 when '1' then l.pvp_1 when '2' then l.pvp_2 when '3' then l.pvp_3
              when '4' then l.pvp_4 when '5' then l.pvp_5 when '6' then l.pvp_6 else coalesce(l.pvp, l.pvp_0) end,
         l.precio_liquido, a.precio_liquidado, a.fecha_baja is not null, l.cantidad
    from gw_modificacion_precio_linea l
    join gw_modificacion_precio m on m.codigo = l.codigo
    left join articulo a on a.codigo_interno = l.articulo_codigo
   where p_codigo is null or l.codigo = p_codigo
$$;
revoke all on function reparto_privado.acuerdo_lineas(text) from public, anon, authenticated;

create or replace function public.fn_acuerdos_precios_lista(p_todos boolean default false)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_par acuerdo_precio_parametro; v jsonb;
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  select * into v_par from acuerdo_precio_parametro where id = 1;
  with m as (
    select g.* from gw_modificacion_precio g
     where p_todos or g.fecha_hasta >= current_date - 60
  ), l as (
    select x.* from m cross join lateral reparto_privado.acuerdo_lineas(m.codigo) x
  ), ag as (
    select l.codigo, count(*) articulos,
           sum(l.precio - l.coste_acuerdo) filter (where l.precio > 0 and l.coste_acuerdo > 0)
             / nullif(sum(l.precio) filter (where l.precio > 0 and l.coste_acuerdo > 0), 0) margen_acuerdo,
           sum(l.precio - l.coste_hoy) filter (where l.precio > 0 and l.coste_hoy > 0)
             / nullif(sum(l.precio) filter (where l.precio > 0 and l.coste_hoy > 0), 0) margen_hoy,
           count(*) filter (where l.coste_acuerdo > 0 and l.coste_hoy > l.coste_acuerdo * (1 + v_par.subida_coste_pct / 100)) subidas,
           count(*) filter (where l.precio > 0 and l.coste_hoy > 0 and l.precio < l.coste_hoy) perdidas,
           count(*) filter (where l.precio > 0 and l.coste_hoy > 0 and l.precio >= l.coste_hoy
                              and (l.precio - l.coste_hoy) / l.precio < v_par.margen_minimo_pct / 100) margen_bajo,
           count(*) filter (where l.de_baja) bajas
      from l group by l.codigo
  )
  select jsonb_build_object(
    'parametros', to_jsonb(v_par),
    'acuerdos', coalesce(jsonb_agg(jsonb_build_object(
      'codigo', m.codigo, 'concepto', m.concepto, 'fecha', m.fecha, 'fecha_desde', m.fecha_desde, 'fecha_hasta', m.fecha_hasta,
      'dias', m.fecha_hasta - current_date, 'tarifa', m.cliente_tarifa, 'observaciones', m.observaciones,
      'articulos', coalesce(ag.articulos, 0), 'margen_acuerdo', round(ag.margen_acuerdo, 4), 'margen_hoy', round(ag.margen_hoy, 4),
      'subidas', coalesce(ag.subidas, 0), 'perdidas', coalesce(ag.perdidas, 0), 'margen_bajo', coalesce(ag.margen_bajo, 0),
      'bajas', coalesce(ag.bajas, 0),
      'sustituido_por', f.sustituido_por, 'sustituto', (select s.concepto || ' (hasta ' || to_char(s.fecha_hasta, 'DD/MM/YYYY') || ')'
                                                         from gw_modificacion_precio s where s.codigo = f.sustituido_por),
      'notas', f.notas,
      'clientes', (select coalesce(jsonb_agg(jsonb_build_object('cliente', c.cliente_codigo, 'tipo', c.tipo_cliente_codigo,
                     'nombre', coalesce(cl.nombre, cl.razon_social, tc.descripcion)) order by c.id), '[]'::jsonb)
                     from acuerdo_precio_cliente c
                     left join cliente cl on cl.codigo = c.cliente_codigo
                     left join tipo_cliente tc on tc.codigo = c.tipo_cliente_codigo
                    where c.codigo = m.codigo)
    ) order by m.fecha_hasta nulls last, m.codigo), '[]'::jsonb))
    into v
    from m left join ag on ag.codigo = m.codigo left join acuerdo_precio_ficha f on f.codigo = m.codigo;
  return v;
end $$;
revoke all on function public.fn_acuerdos_precios_lista(boolean) from public, anon;
grant execute on function public.fn_acuerdos_precios_lista(boolean) to authenticated;

create or replace function public.fn_acuerdo_precio_detalle(p_codigo text)
returns setof jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  return query
  select jsonb_build_object('articulo', l.articulo_codigo, 'descripcion', l.descripcion, 'precio', l.precio,
           'coste_acuerdo', l.coste_acuerdo, 'coste_hoy', l.coste_hoy, 'de_baja', l.de_baja, 'cantidad', l.cantidad)
    from reparto_privado.acuerdo_lineas(p_codigo) l
   order by l.descripcion;
end $$;
revoke all on function public.fn_acuerdo_precio_detalle(text) from public, anon;
grant execute on function public.fn_acuerdo_precio_detalle(text) to authenticated;

create or replace function public.fn_acuerdo_precio_guardar(p_codigo text, p_sustituido_por text, p_notas text, p_clientes jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if not exists (select 1 from gw_modificacion_precio where codigo = p_codigo) then raise exception 'No existe el acuerdo %.', p_codigo; end if;
  if nullif(btrim(p_sustituido_por), '') is not null and not exists (select 1 from gw_modificacion_precio where codigo = btrim(p_sustituido_por)) then
    raise exception 'No existe el acuerdo % que pones como sustituto.', p_sustituido_por;
  end if;
  insert into acuerdo_precio_ficha (codigo, sustituido_por, notas, actualizado_en, actualizado_por)
  values (p_codigo, nullif(btrim(p_sustituido_por), ''), nullif(btrim(p_notas), ''), now(), coalesce(fn_empleado_actual(), 'ERP'))
  on conflict (codigo) do update set sustituido_por = excluded.sustituido_por, notas = excluded.notas,
    actualizado_en = now(), actualizado_por = excluded.actualizado_por;
  delete from acuerdo_precio_cliente where codigo = p_codigo;
  insert into acuerdo_precio_cliente (codigo, cliente_codigo, tipo_cliente_codigo)
  select distinct p_codigo, nullif(e ->> 'cliente', ''), nullif(e ->> 'tipo', '')
    from jsonb_array_elements(coalesce(p_clientes, '[]'::jsonb)) e
   where nullif(e ->> 'cliente', '') is not null or nullif(e ->> 'tipo', '') is not null;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_acuerdo_precio_guardar(text, text, text, jsonb) from public, anon;
grant execute on function public.fn_acuerdo_precio_guardar(text, text, text, jsonb) to authenticated;

create or replace function public.fn_acuerdo_precio_parametros(p_dias int, p_subida numeric, p_margen numeric)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  update acuerdo_precio_parametro set dias_aviso = greatest(coalesce(p_dias, 30), 1), subida_coste_pct = greatest(coalesce(p_subida, 5), 0),
         margen_minimo_pct = greatest(coalesce(p_margen, 10), 0) where id = 1;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_acuerdo_precio_parametros(int, numeric, numeric) from public, anon;
grant execute on function public.fn_acuerdo_precio_parametros(int, numeric, numeric) to authenticated;
