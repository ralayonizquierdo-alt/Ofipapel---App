-- Descuentos de cada proveedor sobre su tarifa (Rober, 29/11/2026): «todos tienen un descuento diferente»; Faibo 30 %
-- más descuentos extra según el importe del pedido. Lo que no diga Rober se deduce del histórico de compras.
alter table public.compra_proveedor_condicion add column if not exists descuento_tarifa_pct numeric;
alter table public.compra_proveedor_condicion add column if not exists descuento_tramos jsonb;
alter table public.compra_proveedor_condicion add column if not exists descuento_origen text;
comment on column public.compra_proveedor_condicion.descuento_tarifa_pct is 'Descuento base sobre la tarifa bruta del proveedor (%).';
comment on column public.compra_proveedor_condicion.descuento_tramos is 'Descuentos extra por importe del pedido: [{"desde": importe sin impuestos, "extra_pct": n}], ordenados por importe.';
comment on column public.compra_proveedor_condicion.descuento_origen is 'De dónde sale el descuento: rober (lo dijo él) o deducido (del histórico de compras).';

insert into public.compra_proveedor_condicion (proveedor_codigo, descuento_tarifa_pct, descuento_origen, notas, actualizado_por, actualizado_en)
values ('07510', 30, 'rober', 'Faibo: 30 % sobre tarifa + descuentos extra según el importe del pedido (tramos pendientes de Rober).', 'Rober (vía Claude Code)', now())
on conflict (proveedor_codigo) do update
  set descuento_tarifa_pct = 30, descuento_origen = 'rober',
      notas = concat_ws(' · ', nullif(compra_proveedor_condicion.notas, ''), 'Faibo: 30 % sobre tarifa + descuentos extra según el importe del pedido (tramos pendientes de Rober).'),
      actualizado_por = 'Rober (vía Claude Code)', actualizado_en = now();

-- Tramos de Faibo (Rober, 29/11/2026). Importe NETO del pedido ya con descuento; extras en cascada (30 y luego el extra).
update public.compra_proveedor_condicion set descuento_tarifa_pct = 30,
  descuento_tramos = '[{"desde":1200,"extra_pct":0},{"desde":1800,"extra_pct":3},{"desde":2500,"extra_pct":5},{"desde":5000,"extra_pct":8},{"desde":7500,"extra_pct":10}]'::jsonb,
  descuento_origen = 'rober',
  notas = 'Faibo (Rober, 29/11/2026): importe NETO del pedido ya con descuento. Desde 1.200 € 30 %; desde 1.800 € 30+3 %; más de 2.500 € 30+5 %; más de 5.000 € 30+8 %; más de 7.500 € 30+10 %. Los extras van en cascada (30 y luego el extra sobre lo que queda): el histórico da 35,6 % = 30+8.',
  actualizado_por = 'Rober (vía Claude Code)', actualizado_en = now()
where proveedor_codigo = '07510';
