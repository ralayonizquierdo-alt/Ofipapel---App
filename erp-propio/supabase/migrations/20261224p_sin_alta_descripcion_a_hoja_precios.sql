-- APLICADA el 24/12/2026 (Rober). Al corregir a mano la descripción de un artículo nuevo, la hoja «Precios de venta»
-- seguía con la del proveedor. Ahora la hoja lleva siempre la misma descripción que el artículo nuevo.
create or replace function fn_sin_alta_descripcion_a_precios() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  update pedido_proveedor_precio_venta v set descripcion = new.descripcion
   where v.tienda_terminal_codigo = new.tienda_terminal_codigo and v.numero = new.numero and v.tipo = 'nuevo'
     and upper(btrim(coalesce(v.referencia, ''))) = upper(btrim(coalesce(new.referencia, ''))) and v.descripcion is distinct from new.descripcion;
  return new;
end $$;
drop trigger if exists trg_sin_alta_descripcion_a_precios on pedido_proveedor_linea_sin_alta;
create trigger trg_sin_alta_descripcion_a_precios after insert or update of descripcion, referencia on pedido_proveedor_linea_sin_alta
  for each row when (new.descripcion is not null) execute function fn_sin_alta_descripcion_a_precios();
update pedido_proveedor_precio_venta v set descripcion = s.descripcion
  from pedido_proveedor_linea_sin_alta s
 where s.tienda_terminal_codigo = v.tienda_terminal_codigo and s.numero = v.numero and v.tipo = 'nuevo' and s.descripcion_por = 'manual'
   and upper(btrim(coalesce(v.referencia, ''))) = upper(btrim(coalesce(s.referencia, ''))) and v.descripcion is distinct from s.descripcion;
