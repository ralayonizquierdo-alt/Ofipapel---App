-- Pedido creado desde la factura o importado a mano: cuando la línea casa con un artículo que no tiene puesto el proveedor
-- (los sobrepedidos «RE-…»), la referencia de la línea era la del proveedor a secas («SG0233») y en el Excel de GeminisWin
-- salía sin el RE-, con lo que GeminisWin no reconoce el artículo (Rober, 21/12/2026). Ahora va el código de compra del
-- artículo cuando es la misma referencia con su prefijo delante («RE-SG0233»).
alter table pedido_proveedor drop constraint if exists pedido_proveedor_orden_lineas_check;
alter table pedido_proveedor add constraint pedido_proveedor_orden_lineas_check check (orden_lineas = any (array['descripcion', 'referencia', 'documento']));

do $$
declare d text; viejo text; caso text;
begin
  caso := 'case when right(upper(btrim(a.codigo_compra_habitual)), length(r.ref) + 1) = ''-'' || upper(r.ref) then upper(btrim(a.codigo_compra_habitual)) end, ';
  d := pg_get_functiondef('public.fn_compras_factura_a_pedido(text, jsonb, bigint, text)'::regprocedure);
  viejo := 'coalesce(nullif(ap.codigo_compra, ''''), r.ref), a.descripcion';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'coalesce(nullif(ap.codigo_compra, ''''), ' || caso || 'r.ref), a.descripcion');
  d := pg_get_functiondef('public.fn_compras_importar_pedido(text, jsonb, text, text, text)'::regprocedure);
  viejo := 'coalesce(nullif(ap.codigo_compra, ''''), r.ref, nullif(a.codigo_compra_habitual';
  if position(viejo in d) = 0 then raise exception 'fn_compras_importar_pedido ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'coalesce(nullif(ap.codigo_compra, ''''), ' || caso || 'r.ref, nullif(a.codigo_compra_habitual');

  -- Y el pedido queda en el orden de la factura o del documento, no por descripción (Rober, 21/12/2026).
  d := pg_get_functiondef('public.fn_compras_factura_a_pedido(text, jsonb, bigint, text)'::regprocedure);
  viejo := 'values (p_tienda, v_numero, p_proveedor, ''04'', ''pendiente'', v_fnum, v_ffecha,';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche (orden).'; end if;
  d := replace(d, viejo, 'values (''documento'', p_tienda, v_numero, p_proveedor, ''04'', ''pendiente'', v_fnum, v_ffecha,');
  execute replace(d, 'insert into pedido_proveedor (tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, numero_factura_proveedor_externo,',
                     'insert into pedido_proveedor (orden_lineas, tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, numero_factura_proveedor_externo,');
  d := pg_get_functiondef('public.fn_compras_importar_pedido(text, jsonb, text, text, text)'::regprocedure);
  viejo := 'values (p_tienda, v_numero, p_proveedor, v_almacen, ''pendiente'',';
  if position(viejo in d) = 0 then raise exception 'fn_compras_importar_pedido ha cambiado: revisar el parche (orden).'; end if;
  d := replace(d, viejo, 'values (''documento'', p_tienda, v_numero, p_proveedor, v_almacen, ''pendiente'',');
  execute replace(d, 'insert into pedido_proveedor (tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, observaciones)',
                     'insert into pedido_proveedor (orden_lineas, tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, observaciones)');
end $$;
