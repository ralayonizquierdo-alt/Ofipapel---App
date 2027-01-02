-- Un documento que no dice el IGIC (NOGUERA, 30/12/2026) no dejaba crear el pedido si traía un artículo nuevo:
-- pedido_proveedor_linea_sin_alta.igic_pct no admite vacío y desde 20261229d se le pasaba vacío. Entra a 0 y la ficha lo marca en rojo.
do $mig$
declare d text; o text; v text[];
begin
  foreach v slice 1 in array array[
    ['fn_compras_importar_pedido', 'coalesce(r.canon, 0), r.igic);', 'coalesce(r.canon, 0), coalesce(r.igic, 0));'],
    ['fn_compras_factura_a_pedido', 'r.cantidad, r.precio, r.dto, r.igic);', 'r.cantidad, r.precio, r.dto, coalesce(r.igic, 0));'],
    ['fn_compras_linea_a_nuevo', 'coalesce(l.descuento_pct, 0), l.igic_pct, v.familia_codigo', 'coalesce(l.descuento_pct, 0), coalesce(l.igic_pct, 0), v.familia_codigo']]
  loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v[1];
    continue when position(v[3] in d) > 0;
    o := d; d := replace(d, v[2], v[3]);
    if d = o then raise exception '%: no se ha encontrado el sitio', v[1]; end if;
    execute d;
  end loop;
end $mig$;
