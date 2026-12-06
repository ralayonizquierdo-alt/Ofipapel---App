-- Borrar un pedido a proveedor que salió de peticiones de clientes (Rober, 4/12/2026: «no me deja eliminar pedidos»,
-- error peticion_tramitacion_pedido_proveedor..._fkey). Al borrar sus líneas se quita su tramitación y la petición
-- vuelve a como estaba: pendiente (o atendida) si ya no la tramita ningún otro pedido, con la cantidad tramitada que quede.
create or replace function public.fn_trg_pedido_prov_linea_borrar() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare p record; v_resto numeric;
begin
  for p in
    delete from peticion_tramitacion
     where pedido_proveedor_tienda_codigo = old.tienda_terminal_codigo and pedido_proveedor_numero = old.numero
       and pedido_proveedor_linea = old.linea
    returning tienda_terminal_codigo, numero
  loop
    select coalesce(sum(cantidad), 0) into v_resto from peticion_tramitacion
     where tienda_terminal_codigo = p.tienda_terminal_codigo and numero = p.numero;
    update peticion
       set cantidad_tramitada = v_resto,
           estado = case when v_resto = 0 and estado in ('tramitada', 'parcial_tramitada') then 'pendiente'
                         when v_resto > 0 and v_resto < cantidad and estado = 'tramitada' then 'parcial_tramitada'
                         else estado end
     where tienda_terminal_codigo = p.tienda_terminal_codigo and numero = p.numero;
  end loop;
  return old;
end $function$;

drop trigger if exists trg_pedido_prov_linea_borrar on public.pedido_proveedor_linea;
create trigger trg_pedido_prov_linea_borrar before delete on public.pedido_proveedor_linea
  for each row execute function public.fn_trg_pedido_prov_linea_borrar();
