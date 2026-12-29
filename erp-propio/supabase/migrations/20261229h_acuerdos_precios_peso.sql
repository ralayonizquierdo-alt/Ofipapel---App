-- Acuerdos de precios: artículos con más peso (Rober, 29/12/2026). Lo que han comprado en el último año los clientes a
-- los que va el acuerdo (sus clientes y los de sus tipos de cliente), por artículo, de las ventas copiadas de
-- GeminisWin. Se marcan los N primeros; N se guarda en cada acuerdo (20 si no se dice).
alter table public.acuerdo_precio_ficha add column if not exists top_peso int;

create or replace function public.fn_acuerdo_precio_peso(p_codigos text[], p_dias int default 365)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v jsonb;
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  with cli as (
    select cliente_codigo c from acuerdo_precio_cliente where codigo = any(p_codigos) and cliente_codigo is not null
    union
    select cl.codigo from cliente cl join acuerdo_precio_cliente x on x.tipo_cliente_codigo = cl.tipo_cliente_codigo
     where x.codigo = any(p_codigos)
  ), art as (
    select distinct x.articulo_codigo from unnest(p_codigos) c cross join lateral reparto_privado.acuerdo_lineas(c) x
  ), s as (
    select l.articulo_codigo a, sum(l.total_base) importe, sum(l.cantidad) unidades
      from gw_venta v
      join cli on cli.c = v.cliente_codigo
      join gw_venta_linea l on l.oficina = v.oficina and l.id_venta = v.id_venta
      join art on art.articulo_codigo = l.articulo_codigo
     where v.fecha >= current_date - p_dias
     group by 1
  )
  select jsonb_build_object(
    'top', coalesce((select top_peso from acuerdo_precio_ficha where codigo = p_codigos[1]), 20),
    'clientes', (select count(*) from cli),
    'total', (select sum(importe) from s),
    'articulos', coalesce((select jsonb_object_agg(a, jsonb_build_object('importe', round(importe, 2), 'unidades', unidades, 'puesto', puesto))
                             from (select s.*, row_number() over (order by importe desc) puesto from s) r), '{}'::jsonb))
    into v;
  return v;
end $$;

create or replace function public.fn_acuerdo_precio_top(p_codigo text, p_top int)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if not reparto_privado.acuerdo_existe(p_codigo) then raise exception 'No existe el acuerdo %.', p_codigo; end if;
  insert into acuerdo_precio_ficha (codigo, top_peso, actualizado_en, actualizado_por)
  values (p_codigo, greatest(coalesce(p_top, 20), 0), now(), coalesce(fn_empleado_actual(), 'ERP'))
  on conflict (codigo) do update set top_peso = excluded.top_peso, actualizado_en = now(), actualizado_por = excluded.actualizado_por;
end $$;

revoke all on function public.fn_acuerdo_precio_peso(text[], int), public.fn_acuerdo_precio_top(text, int) from public, anon;
grant execute on function public.fn_acuerdo_precio_peso(text[], int), public.fn_acuerdo_precio_top(text, int) to authenticated;
