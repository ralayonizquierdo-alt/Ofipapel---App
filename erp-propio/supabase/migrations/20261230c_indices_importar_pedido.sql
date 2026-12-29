-- «Importar pedido» se cortaba por tiempo («canceling statement due to statement timeout», Rober, 30/12/2026, factura
-- de Integral de 11 líneas): cada línea sin artículo recorría enteras las tablas de artículos buscando su referencia.
-- Con estos índices la misma factura pasa de unos 7 s a 2 s.
create index if not exists articulo_proveedor_codigo_compra_norm_idx on public.articulo_proveedor (upper(btrim(codigo_compra)));
create index if not exists articulo_codigo_compra_habitual_norm_idx on public.articulo (upper(btrim(codigo_compra_habitual)));
