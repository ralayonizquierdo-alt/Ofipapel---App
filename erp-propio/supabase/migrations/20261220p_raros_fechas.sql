-- Raros por decidir: última compra y última venta (Rober, 09/12/2026: «más que el importe, cuántos tenemos en stock,
-- cuándo se compró y cuándo se vendió por última vez, en pequeñito»). Cambia lo que devuelve: se borra y se crea.
drop function if exists public.fn_compras_raros(text, boolean);
create function public.fn_compras_raros(p_proveedor text default null, p_todos boolean default false)
returns table (articulo_codigo text, descripcion text, proveedor_codigo text, proveedor_nombre text, meses_con_venta integer,
               venta_12m numeric, coste numeric, stock_actual numeric, valor_stock numeric, minimo numeric, maximo numeric,
               decision text, motivo text, peticiones_abiertas numeric, ultima_compra_fecha date, ultima_venta_fecha date)
language sql stable security invoker set search_path to 'public' as $$
  select po.articulo_codigo, ar.descripcion, ar.proveedor_habitual_codigo, pr.nombre, po.meses_con_venta, po.venta_12m,
         coalesce(nullif(ar.coste_neto, 0), 0), coalesce(st.uds, 0), round(coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0), 2),
         po.minimo, po.maximo, d.decision, d.motivo,
         (select sum(greatest(0, coalesce(pt.cantidad, 0) - coalesce(pt.cantidad_tramitada, 0))) from peticion pt
           where pt.articulo_codigo = po.articulo_codigo and pt.estado in ('pendiente', 'atendida')),
         greatest(po.ultima_compra_fecha, ar.ultima_compra_fecha), ar.ultima_venta_fecha
    from compra_articulo_politica po
    join articulo ar on ar.codigo_interno = po.articulo_codigo
    left join proveedor pr on pr.codigo = ar.proveedor_habitual_codigo
    left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
    left join (select s.articulo_codigo, sum(s.cantidad_actual) uds from articulo_almacen_stock s group by 1) st on st.articulo_codigo = po.articulo_codigo
   where po.tipo = 'raro' and (p_todos or d.decision is null)
     and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)
   order by coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0) desc, po.venta_12m desc
   limit 500
$$;
revoke all on function public.fn_compras_raros(text, boolean) from public, anon;
grant execute on function public.fn_compras_raros(text, boolean) to authenticated;
notify pgrst, 'reload schema';
