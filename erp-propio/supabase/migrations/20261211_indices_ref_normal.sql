-- «Importar pedido» se cortaba («statement timeout») con facturas largas (351 líneas de CABERO):
-- fn_expositor_articulo buscaba la referencia con fn_ref_normal(...) recorriendo todos los artículos, 2,5 s por línea.
-- Índices por proveedor + referencia normalizada: la búsqueda pasa a ser inmediata.
create index if not exists articulo_proveedor_prov_ref_normal_idx
  on public.articulo_proveedor (proveedor_codigo, public.fn_ref_normal(codigo_compra));
create index if not exists articulo_prov_habitual_ref_normal_idx
  on public.articulo (proveedor_habitual_codigo, public.fn_ref_normal(codigo_compra_habitual));
