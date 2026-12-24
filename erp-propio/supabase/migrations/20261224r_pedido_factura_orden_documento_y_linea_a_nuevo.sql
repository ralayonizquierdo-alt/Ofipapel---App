-- APLICADA el 24/12/2026 (Rober). Al revisar un pedido creado desde la factura, todos sus artículos (los que existen, los
-- de código 3 y los nuevos) se ven juntos y en el orden de la factura. Y una línea casada con un código 3 se puede pasar
-- a artículo nuevo.
alter table pedido_proveedor_linea add column if not exists orden_documento integer;
alter table pedido_proveedor_linea_sin_alta add column if not exists orden_documento integer;

do $m$
declare d text; a text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = 'fn_compras_factura_a_pedido';
  if position('orden_documento' in d) = 0 then
    a := $a$r.cantidad, r.precio, r.dto, r.igic);$a$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'parche orden 1'; end if;
    d := replace(d, a, a || $b$
        update pedido_proveedor_linea_sin_alta set orden_documento = r.n where tienda_terminal_codigo = p_tienda and numero = v_numero and linea = v_s;$b$);
    a := $a$      if v_art like '00003%' then$a$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'parche orden 2'; end if;
    d := replace(d, a, $b$      update pedido_proveedor_linea set orden_documento = r.n where tienda_terminal_codigo = p_tienda and numero = v_numero and linea = v_n;
$b$ || a);
    execute d;
  end if;
end $m$;

-- Los pedidos creados desde la factura o el albarán se abren en el orden del documento.
create or replace function fn_compra_factura_pedido_orden_documento() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.numero is not null then
    update pedido_proveedor set orden_lineas = 'documento' where tienda_terminal_codigo = new.tienda_terminal_codigo and numero = new.numero and orden_lineas is distinct from 'documento';
  end if;
  return new;
end $$;
drop trigger if exists trg_compra_factura_pedido_orden_documento on compra_factura_pedido;
create trigger trg_compra_factura_pedido_orden_documento after insert or update of numero on compra_factura_pedido
  for each row execute function fn_compra_factura_pedido_orden_documento();

-- Una línea casada con un código 3 (sobrepedido) pasa a artículo nuevo, para darle un código propio.
create or replace function fn_compras_linea_a_nuevo(p_tienda text, p_numero integer, p_linea integer)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare l pedido_proveedor_linea; v_pre text; v_ref text; v_s integer; v pedido_proveedor_precio_venta;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  select * into l from pedido_proveedor_linea where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  if not found then raise exception 'Esa línea ya no está en el pedido'; end if;
  if l.articulo_codigo not like '00003%' then raise exception 'Solo se pasa a artículo nuevo una línea de código 3 (sobrepedido)'; end if;
  select coalesce(nullif(btrim(r.prefijo_sobrepedido), ''), 'RE-') into v_pre
    from pedido_proveedor p left join compra_proveedor_factura_pedido r on r.proveedor_codigo = p.proveedor_codigo
   where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero;
  v_ref := btrim(coalesce(l.codigo_compra, ''));
  if upper(v_ref) like upper(v_pre) || '%' then v_ref := substr(v_ref, length(v_pre) + 1); end if;
  select * into v from pedido_proveedor_precio_venta where tienda_terminal_codigo = p_tienda and numero = p_numero and articulo_codigo = l.articulo_codigo limit 1;
  select coalesce(max(linea), 0) + 1 into v_s from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = p_tienda and numero = p_numero;
  insert into pedido_proveedor_linea_sin_alta (tienda_terminal_codigo, numero, linea, referencia, ean, descripcion, descripcion_proveedor, cantidad, precio, descuento_pct, igic_pct, familia_codigo, orden_documento)
  values (p_tienda, p_numero, v_s, nullif(v_ref, ''), v.ean, left(upper(l.descripcion), 60), l.descripcion, l.cantidad, l.precio_compra, coalesce(l.descuento_pct, 0), l.igic_pct, v.familia_codigo, l.orden_documento);
  delete from pedido_proveedor_linea where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  update pedido_proveedor_precio_venta
     set tipo = 'nuevo', articulo_codigo = null, pvp_actual = null, tarifa_1_5 = null, tarifa_6 = null, dto_t6_pct = null, margen_pct = null
   where tienda_terminal_codigo = p_tienda and numero = p_numero and articulo_codigo = l.articulo_codigo;
end $$;
revoke all on function fn_compras_linea_a_nuevo(text, integer, integer) from public, anon;
grant execute on function fn_compras_linea_a_nuevo(text, integer, integer) to authenticated;
