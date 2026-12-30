-- El pedido a proveedor del ERP se pone «Liquidado» solo cuando su compra de GeminisWin está liquidada
-- (Rober, 28/12/2026: «este pedido aparece liquidado en Géminis pero en el ERP sigue sin liquidar»).
-- Causa: nada devolvía al ERP el estado de GeminisWin; el pedido se quedaba como se dejó al subirlo.
-- Se mira la copia de GeminisWin que tiene el ERP (gw_pedido_proveedor, estado_pedido = 7 = Liquidado). Solo lectura
-- de esa copia: en GeminisWin no se escribe nada. El stock no se toca: viene de la copia de GeminisWin.
-- Qué compra es la de cada pedido:
--   1) la que apuntó el envío a GeminisWin (compra_pedido_gw_envio «subido»);
--   2) si el pedido se subió por otro camino, la ÚNICA compra del mismo proveedor, con el mismo total al céntimo y
--      creada entre una hora antes y 15 días después del pedido, que no sea ya de otro pedido. Si hay duda, no se toca.
create or replace function public.fn_compras_estado_desde_gw()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare p record; v_n integer; v_fl date; v_hechos integer := 0;
begin
  for p in
    select c.tienda_terminal_codigo, c.numero, c.proveedor_codigo, c.total, c.fecha_hora,
           (select e.compra_gw from compra_pedido_gw_envio e
             where e.tienda_terminal_codigo = c.tienda_terminal_codigo and e.numero = c.numero
               and e.estado = 'subido' and e.compra_gw ~ '^\d+$' order by e.id desc limit 1) as compra
      from pedido_proveedor c
     where c.estado <> 'liquidado' and not coalesce(c.es_abono, false) and c.fecha_hora > now() - interval '120 days'
  loop
    if p.compra is not null then
      select count(*), min(g.fecha_l) into v_n, v_fl from gw_pedido_proveedor g
       where g.numero = p.compra::bigint and g.proveedor_codigo = p.proveedor_codigo and g.estado_pedido = 7;
    else
      select count(*), min(g.fecha_l) filter (where g.estado_pedido = 7) into v_n, v_fl from gw_pedido_proveedor g
       where g.proveedor_codigo = p.proveedor_codigo and not coalesce(g.abono, false)
         and abs(g.total - p.total) <= 0.01 and p.total > 0
         and g.fecha_hora between p.fecha_hora - interval '1 hour' and p.fecha_hora + interval '15 days'
         and not exists (select 1 from compra_pedido_gw_envio o where o.estado = 'subido' and o.compra_gw = g.numero::text);
      -- otro pedido del ERP igual (mismo proveedor y total, sin unir) haría dudar: no se toca
      if v_n = 1 and exists (select 1 from pedido_proveedor o
           where (o.tienda_terminal_codigo, o.numero) <> (p.tienda_terminal_codigo, p.numero)
             and o.proveedor_codigo = p.proveedor_codigo and abs(o.total - p.total) <= 0.01 and o.estado <> 'liquidado'
             and o.fecha_hora between p.fecha_hora - interval '15 days' and p.fecha_hora + interval '15 days') then
        v_n := 0;
      end if;
      if v_fl is null then v_n := 0; end if;
    end if;
    if v_n = 1 then
      update pedido_proveedor set estado = 'liquidado', fecha_liquidacion = coalesce(v_fl, current_date), actualizado_en = now()
       where tienda_terminal_codigo = p.tienda_terminal_codigo and numero = p.numero and estado <> 'liquidado';
      v_hechos := v_hechos + 1;
    end if;
  end loop;
  return v_hechos;
end $$;
revoke all on function public.fn_compras_estado_desde_gw() from public, anon, authenticated;

select cron.unschedule('erp_compras_estado_gw') where exists (select 1 from cron.job where jobname = 'erp_compras_estado_gw');
select cron.schedule('erp_compras_estado_gw', '4-59/10 * * * *', 'select public.fn_compras_estado_desde_gw()');
