-- Deshace 20261210o: los raros NO entran en la propuesta del Gestor (Rober, 10/12/2026: «antes de que se me llene
-- el gestor de pedidos de un montón de proveedores»). Se deciden por grupos en la pestaña «Raros» (20261210p).
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_semanal_propuesta'::regproc);
  if def not like '%raro_ofrecer%' then return; end if;
  nuevo := def;
  nuevo := replace(nuevo, $a$
    union -- raro_ofrecer
    select ar.codigo_interno, ar.proveedor_habitual_codigo
      from compra_articulo_politica po
      join articulo ar on ar.codigo_interno = po.articulo_codigo
      left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
      left join stock st on st.articulo_codigo = po.articulo_codigo
     where po.tipo = 'raro' and d.decision is null and ar.proveedor_habitual_codigo is not null
       and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0$a$, '');
  nuevo := replace(nuevo, $a$,
           (po.tipo = 'raro' and d.decision is null and x.prov = ar.proveedor_habitual_codigo
             and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0) as raro_ofrecer,
           po.venta_12m
      from pares x$a$, $a$
      from pares x$a$);
  nuevo := replace(nuevo, $a$
            or (po.tipo = 'raro' and d.decision is null and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0)$a$, '');
  nuevo := replace(nuevo, $a$,
           case when b.raro_ofrecer and b.hay_pedido and b.camino <= 0
                  then least(greatest(1, ceil(coalesce(b.venta_12m, 0))), greatest(1, coalesce(b.ultima_compra_uds, ceil(coalesce(b.venta_12m, 0)))))
                else 0 end) as pedir0$a$, $a$) as pedir0$a$);
  if nuevo like '%raro_ofrecer%' then raise exception 'No se ha podido deshacer del todo'; end if;
  execute nuevo;
end $$;
