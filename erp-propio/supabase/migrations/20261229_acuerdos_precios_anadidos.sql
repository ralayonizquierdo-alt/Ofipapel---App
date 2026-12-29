-- Acuerdos de precios: artículos añadidos desde el ERP (Rober, 29/12/2026). El cliente cotiza artículos nuevos durante el año
-- y la lista de GeminisWin se queda corta (Quantum: la tarifa que mandó su jefe de compras tenía artículos que no estaban en
-- el acuerdo). Se apuntan aquí con su precio, salen en la pantalla con los de GeminisWin y van en el «Excel para GeminisWin»,
-- así que al importarlo entran en el acuerdo. En cuanto la copia trae el artículo en el acuerdo de GeminisWin, manda ese.
-- Los datos (artículos y precios) se cargan aparte: el repositorio es público.

create table if not exists public.acuerdo_precio_linea_extra (
  id bigint generated always as identity primary key,
  codigo text not null,
  articulo_codigo text not null references public.articulo(codigo_interno),
  precio numeric(12,4) not null check (precio >= 0),
  coste_al_anadir numeric(12,4),
  origen text,
  creado_por text,
  creado_en timestamptz not null default now(),
  unique (codigo, articulo_codigo)
);
alter table public.acuerdo_precio_linea_extra enable row level security;
drop policy if exists acuerdo_precio_linea_extra_ver on public.acuerdo_precio_linea_extra;
create policy acuerdo_precio_linea_extra_ver on public.acuerdo_precio_linea_extra for select to authenticated using ((select fn_puede('/acuerdos-precios')));
drop trigger if exists trg_auditoria_acuerdo_precio_linea_extra on public.acuerdo_precio_linea_extra;
create trigger trg_auditoria_acuerdo_precio_linea_extra after insert or update or delete on public.acuerdo_precio_linea_extra
  for each row execute function fn_auditoria_trigger();

create or replace function reparto_privado.acuerdo_lineas(p_codigo text)
returns table (codigo text, articulo_codigo text, descripcion text, precio numeric, coste_acuerdo numeric, coste_hoy numeric, de_baja boolean, cantidad numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select l.codigo, l.articulo_codigo, coalesce(a.descripcion, l.descripcion),
         case reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones)
              when '0' then l.pvp_0 when '1' then l.pvp_1 when '2' then l.pvp_2 when '3' then l.pvp_3
              when '4' then l.pvp_4 when '5' then l.pvp_5 when '6' then l.pvp_6 else coalesce(l.pvp, l.pvp_0) end,
         l.precio_liquido, a.precio_liquidado, a.fecha_baja is not null, l.cantidad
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
$$;

create or replace function public.fn_acuerdo_precio_detalle(p_codigo text)
returns setof jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  return query
  select jsonb_build_object('articulo', l.articulo_codigo, 'descripcion', l.descripcion, 'precio', l.precio,
           'coste_acuerdo', l.coste_acuerdo, 'coste_hoy', l.coste_hoy, 'de_baja', l.de_baja, 'cantidad', l.cantidad,
           'anadido', not exists (select 1 from gw_modificacion_precio_linea g where g.codigo = l.codigo and g.articulo_codigo = l.articulo_codigo),
           'tarifas', (select jsonb_object_agg(n.nivel_tarifa::text, n.pvp) from articulo_precio_nivel n
                        where n.articulo_codigo = l.articulo_codigo and n.nivel_tarifa in (1, 2, 3, 6) and n.pvp > 0))
    from reparto_privado.acuerdo_lineas(p_codigo) l
   order by l.descripcion;
end $$;

-- Añadir (o cambiar el precio de) un artículo. El código se acepta sin los ceros de delante.
create or replace function public.fn_acuerdo_precio_anadir(p_codigo text, p_articulo text, p_precio numeric, p_origen text default null)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_art text;
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if not exists (select 1 from gw_modificacion_precio where codigo = p_codigo) then raise exception 'No existe ese acuerdo.'; end if;
  if p_precio is null or p_precio < 0 then raise exception 'Pon el precio.'; end if;
  select codigo_interno into v_art from articulo
   where codigo_interno = trim(p_articulo) or ltrim(codigo_interno, '0 ') = ltrim(trim(p_articulo), '0')
   order by codigo_interno = trim(p_articulo) desc limit 1;
  if v_art is null then raise exception 'No existe el artículo %.', p_articulo; end if;
  if exists (select 1 from gw_modificacion_precio_linea where codigo = p_codigo and articulo_codigo = v_art) then
    raise exception 'El artículo % ya está en el acuerdo de GeminisWin.', v_art;
  end if;
  insert into acuerdo_precio_linea_extra (codigo, articulo_codigo, precio, coste_al_anadir, origen, creado_por)
  select p_codigo, v_art, p_precio, a.precio_liquidado, p_origen, coalesce(fn_empleado_actual(), 'ERP')
    from articulo a where a.codigo_interno = v_art
  on conflict (codigo, articulo_codigo) do update set precio = excluded.precio, origen = coalesce(excluded.origen, acuerdo_precio_linea_extra.origen);
  return v_art;
end $$;

create or replace function public.fn_acuerdo_precio_quitar(p_codigo text, p_articulo text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  delete from acuerdo_precio_linea_extra where codigo = p_codigo and articulo_codigo = p_articulo;
end $$;

revoke all on function public.fn_acuerdo_precio_anadir(text, text, numeric, text), public.fn_acuerdo_precio_quitar(text, text) from public, anon;
grant execute on function public.fn_acuerdo_precio_anadir(text, text, numeric, text), public.fn_acuerdo_precio_quitar(text, text) to authenticated;
