-- Reparto: resto pendiente de una factura de banco cobrado en mano (Rober, 17/12/2026: CRATILO, factura 1104129 04,
-- Transferencia INMEDIATA; pagó 343,52 por transferencia, la factura subió a 355,46 y Antonio cobró los 11,94 restantes
-- en efectivo). Dos fallos:
--  1) reparto_gw_venta se quedó con el total del 26/11 (343,52): el agente solo reenvía ventas recientes y la factura
--     se modificó en GeminisWin el 11/12. Ahora, cuando la copia de GeminisWin (gw_venta) trae otro total, se corrige
--     el total y el pendiente de reparto_gw_venta (el pagado no: gw_venta lo da con otro criterio).
--  2) Una factura de banco nunca se podía apuntar en la caja. Ahora sí, si ya tiene algo pagado y le queda resto.

create or replace function reparto_privado.gw_venta_total_a_reparto() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.total is not null then
    update reparto_gw_venta g set total = new.total, total_pendiente = new.total - coalesce(g.total_pagado, 0), actualizado_en = now()
     where g.venta_tienda_codigo = new.oficina::text and g.venta_numero = new.id_venta and abs(g.total - new.total) > 0.005;
  end if;
  return null;
end $$;
revoke all on function reparto_privado.gw_venta_total_a_reparto() from public, anon, authenticated;

drop trigger if exists trg_gw_venta_total_a_reparto on gw_venta;
create trigger trg_gw_venta_total_a_reparto after insert or update of total on gw_venta
  for each row execute function reparto_privado.gw_venta_total_a_reparto();

-- Las que ya están desfasadas.
update reparto_gw_venta g set total = v.total, total_pendiente = v.total - coalesce(g.total_pagado, 0), actualizado_en = now()
  from gw_venta v
 where v.oficina::text = g.venta_tienda_codigo and v.id_venta = g.venta_numero and v.total is not null and abs(g.total - v.total) > 0.005;

do $$
declare d text; n text;
begin
  -- Buscar en «Añadir factura o abono a mi caja»: la de banco con resto pendiente sí sale.
  d := pg_get_functiondef('reparto_privado.cobro_posterior_lineas'::regproc);
  if d not like '%/* resto_banco */%' then
    n := replace(d, 'and coalesce(g.forma_pago_texto, '''') !~* ''(remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto)''',
                    'and (coalesce(g.forma_pago_texto, '''') !~* ''(remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto)'' or coalesce(g.total_pagado, 0) > 0.005 /* resto_banco */)');
    if n = d then raise exception 'cobro_posterior_lineas: patrón no encontrado'; end if;
    execute n;
  end if;

  -- Caja de administración: lo apuntado en la caja de un repartidor sale aunque la factura no sea de contado.
  d := pg_get_functiondef('reparto_privado.por_cobrar'::regproc);
  if d not like '%/* resto_banco */%' then
    n := replace(d, 'or (r.estado <> 2 and g.forma_pago = 1)', 'or (r.estado <> 2 and (g.forma_pago = 1 or l.cobro_posterior_por is not null))');
    n := replace(n, 'and (p_sup or (g.forma_pago = 1 and l.motivo_no_cobro is null and l.incidencia is null))',
                    'and (p_sup or ((g.forma_pago = 1 or l.cobro_posterior_por is not null /* resto_banco */) and l.motivo_no_cobro is null and l.incidencia is null))');
    if n not like '%/* resto_banco */%' or n not like '%(g.forma_pago = 1 or l.cobro_posterior_por is not null))%' then raise exception 'por_cobrar: patrón no encontrado'; end if;
    execute n;
  end if;
end $$;
