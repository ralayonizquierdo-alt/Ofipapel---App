-- Acuerdos de precios: artículos que se compran por unidad y se venden por paquete (Rober, 29/12/2026). Ej.: la cartulina
-- 77351045013 se compra por hoja y se vende en paquete de 50 (GeminisWin, ficha → «Unds. de Stock y Venta»). El acuerdo
-- lleva el precio del paquete, pero el coste y las tarifas de la ficha van por hoja, y el margen salía del 99 %.
-- La copia del ERP no trae esa tabla de GeminisWin, así que las unidades se apuntan aquí, una vez por artículo, y el
-- coste y las tarifas se multiplican por ellas en la pantalla de acuerdos.

create table if not exists public.acuerdo_precio_unidad (
  articulo_codigo text primary key references public.articulo(codigo_interno),
  unidades numeric(12,4) not null check (unidades > 0),
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);
alter table public.acuerdo_precio_unidad enable row level security;
drop policy if exists acuerdo_precio_unidad_ver on public.acuerdo_precio_unidad;
create policy acuerdo_precio_unidad_ver on public.acuerdo_precio_unidad for select to authenticated using ((select fn_puede('/acuerdos-precios')));
drop trigger if exists trg_auditoria_acuerdo_precio_unidad on public.acuerdo_precio_unidad;
create trigger trg_auditoria_acuerdo_precio_unidad after insert or update or delete on public.acuerdo_precio_unidad
  for each row execute function fn_auditoria_trigger();

create or replace function reparto_privado.acuerdo_lineas(p_codigo text)
returns table (codigo text, articulo_codigo text, descripcion text, precio numeric, coste_acuerdo numeric, coste_hoy numeric, de_baja boolean, cantidad numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select x.codigo, x.articulo_codigo, x.descripcion, x.precio, x.coste_acuerdo * coalesce(u.unidades, 1),
         x.coste_hoy * coalesce(u.unidades, 1), x.de_baja, x.cantidad
  from (
    select l.codigo, l.articulo_codigo, coalesce(a.descripcion, l.descripcion) descripcion,
           case reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones)
                when '0' then l.pvp_0 when '1' then l.pvp_1 when '2' then l.pvp_2 when '3' then l.pvp_3
                when '4' then l.pvp_4 when '5' then l.pvp_5 when '6' then l.pvp_6 else coalesce(l.pvp, l.pvp_0) end precio,
           l.precio_liquido coste_acuerdo, a.precio_liquidado coste_hoy, a.fecha_baja is not null de_baja, l.cantidad
      from gw_modificacion_precio_linea l
      join gw_modificacion_precio m on m.codigo = l.codigo
      left join articulo a on a.codigo_interno = l.articulo_codigo
     where p_codigo is null or l.codigo = p_codigo
    union all
    select e.codigo, e.articulo_codigo, a.descripcion, e.precio, coalesce(e.coste_al_anadir, a.precio_liquidado), a.precio_liquidado,
           a.fecha_baja is not null, null
      from acuerdo_precio_linea_extra e
      join articulo a on a.codigo_interno = e.articulo_codigo
     where (p_codigo is null or e.codigo = p_codigo)
       and not exists (select 1 from gw_modificacion_precio_linea g where g.codigo = e.codigo and g.articulo_codigo = e.articulo_codigo)
  ) x
  left join acuerdo_precio_unidad u on u.articulo_codigo = x.articulo_codigo
$$;

create or replace function public.fn_acuerdo_precio_detalle(p_codigo text)
returns setof jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  return query
  select jsonb_build_object('articulo', l.articulo_codigo, 'descripcion', l.descripcion, 'precio', l.precio,
           'coste_acuerdo', l.coste_acuerdo, 'coste_hoy', l.coste_hoy, 'de_baja', l.de_baja, 'cantidad', l.cantidad,
           'unidades', u.unidades,
           'anadido', not exists (select 1 from gw_modificacion_precio_linea g where g.codigo = l.codigo and g.articulo_codigo = l.articulo_codigo),
           'tarifas', (select jsonb_object_agg(n.nivel_tarifa::text, n.pvp * coalesce(u.unidades, 1)) from articulo_precio_nivel n
                        where n.articulo_codigo = l.articulo_codigo and n.nivel_tarifa in (1, 2, 3, 6) and n.pvp > 0))
    from reparto_privado.acuerdo_lineas(p_codigo) l
    left join acuerdo_precio_unidad u on u.articulo_codigo = l.articulo_codigo
   order by l.descripcion;
end $$;

-- Unidades de la unidad de venta (vacío o 1 = se vende por unidad).
create or replace function public.fn_acuerdo_precio_unidades(p_articulo text, p_unidades numeric)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if p_unidades is null or p_unidades = 1 then
    delete from acuerdo_precio_unidad where articulo_codigo = p_articulo;
  elsif p_unidades <= 0 then
    raise exception 'Las unidades tienen que ser más de 0.';
  else
    insert into acuerdo_precio_unidad (articulo_codigo, unidades, actualizado_por)
    values (p_articulo, p_unidades, coalesce(fn_empleado_actual(), 'ERP'))
    on conflict (articulo_codigo) do update set unidades = excluded.unidades, actualizado_por = excluded.actualizado_por, actualizado_en = now();
  end if;
end $$;
revoke all on function public.fn_acuerdo_precio_unidades(text, numeric) from public, anon;
grant execute on function public.fn_acuerdo_precio_unidades(text, numeric) to authenticated;
