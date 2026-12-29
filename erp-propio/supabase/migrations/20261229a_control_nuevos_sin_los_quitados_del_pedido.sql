-- Control de artículos nuevos: no enseñar los «nuevos» que ya no están como artículo nuevo en ningún pedido del ERP.
-- Rober, 29/12/2026: al importar un pedido de Mucho Cartucho, varias referencias no casaron y entraron como artículo
-- nuevo; las cambió a mano en el pedido por su artículo de siempre, pero seguían saliendo en esta lista (el encargo
-- del Fotógrafo se queda aunque la línea «sin alta» desaparezca del pedido). Los que vienen de una compra de
-- GeminisWin o de un expositor no tienen línea «sin alta» y siguen como estaban.
do $$
declare s text;
  v_viejo text := E'     and (fn_fotografo_buscar_articulo(x.proveedor_codigo, x.referencia, x.ean) ->> ''codigo'') is null\n';
  v_nuevo text := E'     and (fn_fotografo_buscar_articulo(x.proveedor_codigo, x.referencia, x.ean) ->> ''codigo'') is null\n     -- quitado del pedido del ERP (o cambiado por un artículo que ya existía): ya no es un artículo nuevo\n     and (x.origen <> ''compra'' or x.creado_por not like ''Fotógrafo (pedido %'' or x.creado_por like ''%GeminisWin%''\n          or exists (select 1 from pedido_proveedor_linea_sin_alta s\n                       join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero\n                      where p.proveedor_codigo = x.proveedor_codigo\n                        and upper(regexp_replace(s.referencia, ''[^A-Za-z0-9]'', '''', ''g'')) = x.ref_normal))\n';
begin
  s := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'fn_compras_control_nuevos'));
  if position('quitado del pedido del ERP' in s) > 0 then return; end if;
  if position(v_viejo in s) = 0 then raise exception 'No encuentro dónde aplicar el cambio en fn_compras_control_nuevos.'; end if;
  execute replace(s, v_viejo, v_nuevo);
end $$;
