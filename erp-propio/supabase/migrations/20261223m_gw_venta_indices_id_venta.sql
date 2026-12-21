-- «canceling statement due to statement timeout» en Imprimir Facturas y Albaranes (Rober, 21/12/2026: «me sale a menudo»).
-- Las líneas de un documento se pedían por id_venta, y la clave de gw_venta_linea empieza por oficina: sin índice por
-- id_venta, cada factura leía la tabla entera (3 millones de líneas, 1 GB) y se pasaba del tiempo. Igual al buscar un
-- albarán por número en gw_venta (1 millón). El número de venta se repite entre oficinas (54, 45, 46, AA…): por eso el
-- código filtra además por oficina.
create index if not exists gw_venta_linea_id_venta_idx on public.gw_venta_linea (id_venta);
create index if not exists gw_venta_id_venta_idx on public.gw_venta (id_venta);
