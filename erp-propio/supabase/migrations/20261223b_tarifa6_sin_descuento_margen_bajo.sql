-- Tarifa 6 de los sobrepedidos (Rober, 20/12/2026): «todo lo que baje de un 20 % [de beneficio], no hacer un descuento
-- extra en la tarifa 6». El tramo bajo pasa del 5 % al 0 %: tarifa 6 = tarifas 1 a 5.
alter table public.compra_proveedor_factura_pedido alter column t6_dto_bajo set default 0;
update public.compra_proveedor_factura_pedido set t6_dto_bajo = 0, actualizado_en = now() where proveedor_codigo = '50403';
