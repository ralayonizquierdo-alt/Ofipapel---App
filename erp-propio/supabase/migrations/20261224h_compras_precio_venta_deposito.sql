-- Pedido de depósito de Integral / Mándatelo (Rober, 23/12/2026): un botón en la hoja de precios pone la familia
-- 808075 «Artículos de Hogar (Depósito Mándatelo)» a todas las filas del pedido (nuevos y sobrepedidos), como puesta a
-- mano. No toca los obsequios web (055050). Solo vale para el proveedor 50403.
create or replace function public.fn_compras_precio_venta_deposito(p_tienda text, p_numero integer)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare r record; v_n integer := 0;
begin
  if not (fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor')) then
    raise exception 'Sin permiso para cambiar los pedidos de compra.' using errcode = '42501';
  end if;
  if not exists (select 1 from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero and proveedor_codigo = '50403') then
    raise exception 'Solo los pedidos a Integral / Mándatelo pueden ser de depósito.' using errcode = '22023';
  end if;
  if not exists (select 1 from familia where codigo = '808075') then raise exception 'No existe la familia 808075.'; end if;
  for r in
    update pedido_proveedor_precio_venta set familia_codigo = '808075', familia_origen = 'mano'
     where tienda_terminal_codigo = p_tienda and numero = p_numero
       and familia_codigo is distinct from '808075' and familia_codigo is distinct from '055050'
    returning orden
  loop
    perform fn_compras_precio_venta_plantillas(p_tienda, p_numero, r.orden);
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'cambiadas', v_n);
end $function$;
revoke all on function public.fn_compras_precio_venta_deposito(text, integer) from public, anon;
grant execute on function public.fn_compras_precio_venta_deposito(text, integer) to authenticated;
