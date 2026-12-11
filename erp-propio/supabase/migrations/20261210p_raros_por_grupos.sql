-- Raros por decidir, separados en grupos para procesarlos por tandas (Rober, 10/12/2026: «primero los 450 y luego
-- a lo mejor los demás»). Los raros NO entran en la propuesta del Gestor (se deshizo 20261210o: gestor_quita_raros_propuesta).
-- Grupos (stock = almacén 04 Ofipapel):
--   v30   a 0, vendido en los últimos 30 días      v90  a 0, vendido hace 1 a 3 meses
--   v365  a 0, vendido hace 3 a 12 meses           viejo a 0, sin venta en el último año
--   stock con stock
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_semanal_propuesta'::regproc);
  if def like '%raro_ofrecer%' then raise exception 'Falta deshacer 20261210o'; end if;
end $$;

create or replace function public.fn_compras_raro_grupo(p_stock numeric, p_ultima_venta date)
returns text language sql stable set search_path to 'public' as $$
  select case when coalesce(p_stock, 0) > 0 then 'stock'
              when p_ultima_venta >= current_date - 30 then 'v30'
              when p_ultima_venta >= current_date - 90 then 'v90'
              when p_ultima_venta >= current_date - 365 then 'v365'
              else 'viejo' end
$$;

drop function if exists public.fn_compras_raros(text, boolean);
create function public.fn_compras_raros(p_proveedor text default null, p_todos boolean default false, p_grupo text default null)
 returns table(articulo_codigo text, descripcion text, proveedor_codigo text, proveedor_nombre text, meses_con_venta integer, venta_12m numeric, coste numeric, stock_actual numeric, valor_stock numeric, minimo numeric, maximo numeric, decision text, motivo text, peticiones_abiertas numeric, ultima_compra_fecha date, ultima_venta_fecha date, grupo text)
 language sql stable set search_path to 'public'
as $function$
  select po.articulo_codigo, ar.descripcion, ar.proveedor_habitual_codigo, pr.nombre, po.meses_con_venta, po.venta_12m,
         coalesce(nullif(ar.coste_neto, 0), 0), coalesce(st.uds, 0), round(coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0), 2),
         po.minimo, po.maximo, d.decision, d.motivo,
         (select sum(greatest(0, coalesce(pt.cantidad, 0) - coalesce(pt.cantidad_tramitada, 0))) from peticion pt
           where pt.articulo_codigo = po.articulo_codigo and pt.estado in ('pendiente', 'atendida')),
         greatest(po.ultima_compra_fecha, ar.ultima_compra_fecha), ar.ultima_venta_fecha,
         fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha)
    from compra_articulo_politica po
    join articulo ar on ar.codigo_interno = po.articulo_codigo
    left join proveedor pr on pr.codigo = ar.proveedor_habitual_codigo
    left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
    left join (select s.articulo_codigo, sum(s.cantidad_actual) uds from articulo_almacen_stock s where s.almacen_codigo = '04' group by 1) st on st.articulo_codigo = po.articulo_codigo
   where po.tipo = 'raro' and (p_todos or d.decision is null)
     and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)
     and (p_grupo is null or fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha) = p_grupo)
   order by ar.ultima_venta_fecha desc nulls last, coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0) desc, po.venta_12m desc
   limit 1000
$function$;

-- Cuántos raros sin decidir hay en cada grupo (para las pastillas de la pestaña).
create or replace function public.fn_compras_raros_grupos(p_proveedor text default null)
 returns jsonb language sql stable set search_path to 'public'
as $function$
  select coalesce(jsonb_object_agg(g, n), '{}'::jsonb) from (
    select fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha) g, count(*) n
      from compra_articulo_politica po
      join articulo ar on ar.codigo_interno = po.articulo_codigo
      left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
      left join (select s.articulo_codigo, sum(s.cantidad_actual) uds from articulo_almacen_stock s where s.almacen_codigo = '04' group by 1) st on st.articulo_codigo = po.articulo_codigo
     where po.tipo = 'raro' and d.decision is null
       and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)
     group by 1) x
$function$;

revoke all on function public.fn_compras_raros(text, boolean, text) from public, anon;
revoke all on function public.fn_compras_raros_grupos(text) from public, anon;
grant execute on function public.fn_compras_raros(text, boolean, text) to authenticated;
grant execute on function public.fn_compras_raros_grupos(text) to authenticated;
grant execute on function public.fn_compras_raro_grupo(numeric, date) to authenticated;
