-- APLICADA el 24/12/2026 (Rober). Un artículo nuevo de un pedido se puede pasar a «código 3» (sobrepedido de cliente) y al
-- revés, sin volver a crear el pedido. Código 3 = marca SOBREPEDIDO, referencia con el prefijo de sobrepedido (RE-), no
-- sube a la web y el Fotógrafo no le busca foto.
create or replace function fn_compras_sin_alta_codigo3(p_tienda text, p_numero integer, p_linea integer, p_si boolean)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_pre text; v_ref text; v_nueva text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  select coalesce(nullif(btrim(r.prefijo_sobrepedido), ''), 'RE-') into v_pre
    from pedido_proveedor p left join compra_proveedor_factura_pedido r on r.proveedor_codigo = p.proveedor_codigo
   where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero;
  if v_pre is null then raise exception 'No existe el pedido %-%', p_tienda, p_numero; end if;
  select btrim(coalesce(referencia, '')) into v_ref from pedido_proveedor_linea_sin_alta
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  if v_ref is null then raise exception 'Ese artículo nuevo ya no está en el pedido'; end if;
  v_nueva := case when upper(v_ref) like upper(v_pre) || '%' then substr(v_ref, length(v_pre) + 1) else v_ref end;
  update pedido_proveedor_linea_sin_alta
     set marca_codigo = case when p_si then 'SOBREPEDIDO' end,
         referencia = case when p_si then v_pre || v_nueva else v_nueva end,
         subir_web = not p_si
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  update pedido_proveedor_precio_venta
     set tipo = case when p_si then 'sobrepedido' else 'nuevo' end
   where tienda_terminal_codigo = p_tienda and numero = p_numero and articulo_codigo is null
     and upper(btrim(coalesce(referencia, ''))) in (upper(v_ref), upper(v_nueva));
end $$;
revoke all on function fn_compras_sin_alta_codigo3(text, integer, integer, boolean) from public, anon;
grant execute on function fn_compras_sin_alta_codigo3(text, integer, integer, boolean) to authenticated;

-- La descripción corregida llega a la hoja de precios aunque la línea esté pasada a código 3 (referencia con RE-).
create or replace function fn_sin_alta_descripcion_a_precios() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  update pedido_proveedor_precio_venta v set descripcion = new.descripcion
   where v.tienda_terminal_codigo = new.tienda_terminal_codigo and v.numero = new.numero and v.articulo_codigo is null
     and upper(btrim(coalesce(v.referencia, ''))) in (upper(btrim(coalesce(new.referencia, ''))), upper(regexp_replace(btrim(coalesce(new.referencia, '')), '^RE-', '', 'i')))
     and v.descripcion is distinct from new.descripcion;
  return new;
end $$;
