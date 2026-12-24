-- APLICADA el 24/12/2026 (Rober). Si se borra un pedido creado desde una factura o un albarán, su apunte en
-- compra_factura_pedido se quedaba y no dejaba volver a crearlo. Al borrar el pedido se quita el apunte: se puede volver
-- a importar a mano. El documento del correo NO se toca, para que el repaso automático no lo recree por su cuenta.
create or replace function fn_pedido_proveedor_libera_factura() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  delete from compra_factura_pedido c where c.tienda_terminal_codigo = old.tienda_terminal_codigo and c.numero = old.numero;
  return old;
end $$;
drop trigger if exists trg_pedido_proveedor_libera_factura on pedido_proveedor;
create trigger trg_pedido_proveedor_libera_factura after delete on pedido_proveedor for each row execute function fn_pedido_proveedor_libera_factura();
delete from compra_factura_pedido c where c.estado = 'creado' and not exists (select 1 from pedido_proveedor p where p.tienda_terminal_codigo = c.tienda_terminal_codigo and p.numero = c.numero);
