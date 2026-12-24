-- APLICADA el 24/12/2026 (Rober). Al crear el pedido desde la factura no se casa una referencia con un artículo dado de
-- baja (p. ej. un código de sobrepedido 00003… anulado): esa línea sale como artículo nuevo.
do $m$
declare r record; d text; o text;
begin
  for r in select p.oid from pg_proc p where p.proname = 'fn_compras_articulo_ref_prefijo' loop
    d := pg_get_functiondef(r.oid);
    if position('a.fecha_baja is null' in d) > 0 then continue; end if;
    o := d;
    d := replace(d, $a$where ref.r <> '' and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))$a$,
                    $b$where ref.r <> '' and coalesce(a.activo, true) and a.fecha_baja is null and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))$b$);
    if d = o then raise exception 'parche baja 1'; end if;
    d := replace(d, $a$where ref.r <> '' and coalesce(a.activo, true)
        and upper(btrim(a.codigo_compra_habitual))$a$, $b$where ref.r <> '' and coalesce(a.activo, true) and a.fecha_baja is null
        and upper(btrim(a.codigo_compra_habitual))$b$);
    execute d;
  end loop;
end $m$;
