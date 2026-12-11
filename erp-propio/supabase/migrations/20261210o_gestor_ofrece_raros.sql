-- Gestor semanal: los artículos RAROS sin decidir se ofrecen en el pedido de su proveedor cuando están a 0 en el
-- almacén 04 y se vendieron en los últimos 30 días (Rober, 10/12/2026). Con stock no se ofrecen; a 0 y sin venderse
-- en 30 días, tampoco. Solo van si a ese proveedor ya le toca pedido (no crean pedido por sí solos).
-- Cantidad: lo vendido en 12 meses (mínimo 1), sin pasar de la última compra. En la pantalla salen desmarcados y con
-- el botón «Raro: no ofrecer más» (marca «Bajo pedido» y deja de salir).
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_semanal_propuesta'::regproc);
  if def like '%raro_ofrecer%' then return; end if;
  nuevo := def;
  -- 1) Pares: raros a 0 vendidos en 30 días.
  nuevo := replace(nuevo, $a$    union
    select pet.articulo_codigo, pet.prov from pet where pet.prov is not null and pet.uds > 0$a$,
  $a$    union
    select pet.articulo_codigo, pet.prov from pet where pet.prov is not null and pet.uds > 0
    union -- raro_ofrecer
    select ar.codigo_interno, ar.proveedor_habitual_codigo
      from compra_articulo_politica po
      join articulo ar on ar.codigo_interno = po.articulo_codigo
      left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
      left join stock st on st.articulo_codigo = po.articulo_codigo
     where po.tipo = 'raro' and d.decision is null and ar.proveedor_habitual_codigo is not null
       and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0$a$);
  -- 2) Base: datos para la cantidad y para saber si es un raro a ofrecer.
  nuevo := replace(nuevo, $a$po.tipo, d.decision, po.venta_mes, po.plazo_dias, po.ultima_compra_uds, po.ultima_compra_fecha, po.dias_dura_compra
      from pares x$a$,
  $a$po.tipo, d.decision, po.venta_mes, po.plazo_dias, po.ultima_compra_uds, po.ultima_compra_fecha, po.dias_dura_compra,
           (po.tipo = 'raro' and d.decision is null and x.prov = ar.proveedor_habitual_codigo
             and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0) as raro_ofrecer,
           po.venta_12m
      from pares x$a$);
  -- 3) Un raro a ofrecer no necesita compra en el último año.
  nuevo := replace(nuevo, $a$       and (coalesce(pt.uds, 0) > 0
            or greatest(ar.ultima_compra_fecha,$a$,
  $a$       and (coalesce(pt.uds, 0) > 0
            or (po.tipo = 'raro' and d.decision is null and ar.ultima_venta_fecha >= current_date - 30 and coalesce(st.uds, 0) <= 0)
            or greatest(ar.ultima_compra_fecha,$a$);
  -- 4) Cantidad del raro, solo si al proveedor ya le toca pedido.
  nuevo := replace(nuevo, $a$                else greatest(0, ceil(b.pedidas - greatest(b.stock_usado + b.camino, 0)))
           end) as pedir0$a$,
  $a$                else greatest(0, ceil(b.pedidas - greatest(b.stock_usado + b.camino, 0)))
           end,
           case when b.raro_ofrecer and b.hay_pedido and b.camino <= 0
                  then least(greatest(1, ceil(coalesce(b.venta_12m, 0))), greatest(1, coalesce(b.ultima_compra_uds, ceil(coalesce(b.venta_12m, 0)))))
                else 0 end) as pedir0$a$);
  if (length(nuevo) - length(def)) < 900 or (select count(*) from regexp_matches(nuevo, 'raro_ofrecer', 'g')) < 3
     or nuevo not like '%b.raro_ofrecer and b.hay_pedido%' or nuevo not like '%or (po.tipo = ''raro'' and d.decision is null and ar.ultima_venta%'
     or nuevo not like '%as raro_ofrecer%' then
    raise exception 'No se han aplicado todos los cambios a fn_compras_semanal_propuesta';
  end if;
  execute nuevo;
end $$;
