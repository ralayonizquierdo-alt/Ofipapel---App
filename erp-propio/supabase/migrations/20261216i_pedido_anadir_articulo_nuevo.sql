-- Pedido a proveedor del ERP: «Añadir artículo nuevo» a mano (Rober, 16/12/2026). Hasta ahora solo entraban artículos sin
-- dar de alta al subir el documento del proveedor; en un pedido del Gestor 2.0 no se podía añadir uno (lo que en GeminisWin
-- es la línea con el código 2 «ALTA NUEVA»). Entra en pedido_proveedor_linea_sin_alta, así que sigue el mismo circuito:
-- descripción propuesta, Fotógrafo, y en amarillo en el Excel de GeminisWin. La referencia del proveedor es obligatoria.
create or replace function public.fn_compras_pedido_anadir_nuevo(p_tienda text, p_numero bigint, p_referencia text, p_descripcion text,
                                                                 p_cantidad numeric, p_precio numeric default null, p_descuento numeric default 0)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_ped pedido_proveedor; v_ref text := upper(btrim(coalesce(p_referencia, ''))); v_art text; v_linea int;
begin
  if not (fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor')) then
    raise exception 'No tienes permiso de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select * into v_ped from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found then raise exception 'No encuentro el pedido %.', p_numero; end if;
  if coalesce(v_ped.stock_movido, false) then raise exception 'El pedido ya está recibido: no se le pueden añadir artículos.'; end if;
  if fn_ref_normal(v_ref) is null then raise exception 'Falta la referencia del proveedor: sin ella no se puede volver a pedir ni buscar la foto.'; end if;
  if coalesce(btrim(p_descripcion), '') = '' then raise exception 'Falta la descripción.'; end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.'; end if;
  if coalesce(p_precio, 0) < 0 or coalesce(p_descuento, 0) < 0 or coalesce(p_descuento, 0) > 100 then raise exception 'Precio o descuento no válidos.'; end if;
  v_art := fn_expositor_articulo(v_ped.proveedor_codigo, v_ref, null);
  if v_art is not null then
    raise exception 'Esa referencia ya es el artículo % de este proveedor: añádelo como una línea normal.', v_art;
  end if;
  if exists (select 1 from pedido_proveedor_linea_sin_alta s where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero
                and fn_ref_normal(s.referencia) = fn_ref_normal(v_ref)) then
    raise exception 'Esa referencia ya está entre los artículos nuevos de este pedido.';
  end if;
  select coalesce(max(linea), 0) + 1 into v_linea from pedido_proveedor_linea_sin_alta
   where tienda_terminal_codigo = p_tienda and numero = p_numero;
  insert into pedido_proveedor_linea_sin_alta (tienda_terminal_codigo, numero, linea, referencia, descripcion, descripcion_proveedor,
                                               cantidad, precio, descuento_pct)
  values (p_tienda, p_numero, v_linea, v_ref, left(upper(btrim(p_descripcion)), 60), btrim(p_descripcion),
          p_cantidad, nullif(p_precio, 0), coalesce(p_descuento, 0));
  return v_linea;
end $$;
revoke all on function public.fn_compras_pedido_anadir_nuevo(text, bigint, text, text, numeric, numeric, numeric) from public, anon;
grant execute on function public.fn_compras_pedido_anadir_nuevo(text, bigint, text, text, numeric, numeric, numeric) to authenticated;
