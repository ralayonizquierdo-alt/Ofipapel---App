-- Los artículos nuevos salían todos al final en los pedidos importados: «Importar pedido» no apuntaba el puesto de cada línea en el
-- documento (Rober, 2/1/2027). Ahora lo apunta, y el Excel de GeminisWin respeta ese orden.
do $mig$
declare v text := pg_get_functiondef('public.fn_compras_importar_pedido(text, jsonb, text, text, text)'::regprocedure);
  x text := pg_get_functiondef('public.fn_compras_pedido_excel_gw(text, bigint)'::regprocedure);
begin
  if position('orden_documento' in v) = 0 then
    if position('cantidad, precio, descuento_pct, canon, igic_pct)' in v) = 0 or position('coalesce(r.canon, 0), coalesce(r.igic, 0));' in v) = 0
       or position('precio_compra, descuento_pct, coste_neto, igic_pct, canon)' in v) = 0 or position('coalesce(a.igic_pct, 0), v_canon_u);' in v) = 0 then
      raise exception 'fn_compras_importar_pedido no es la esperada.';
    end if;
    v := replace(v, 'cantidad, precio, descuento_pct, canon, igic_pct)', 'cantidad, precio, descuento_pct, canon, igic_pct, orden_documento)');
    v := replace(v, 'coalesce(r.canon, 0), coalesce(r.igic, 0));', 'coalesce(r.canon, 0), coalesce(r.igic, 0), r.n);');
    v := replace(v, 'precio_compra, descuento_pct, coste_neto, igic_pct, canon)', 'precio_compra, descuento_pct, coste_neto, igic_pct, canon, orden_documento)');
    v := replace(v, 'coalesce(a.igic_pct, 0), v_canon_u);', 'coalesce(a.igic_pct, 0), v_canon_u, r.n);');
    execute v;
  end if;
  if position('orden_documento' in x) = 0 then
    if position('order by x.o, x.linea)' in x) = 0 or position('select 0 o, l.linea,' in x) = 0 or position('select 1, s.linea,' in x) = 0 then
      raise exception 'fn_compras_pedido_excel_gw no es la esperada.';
    end if;
    x := replace(x, 'order by x.o, x.linea)', 'order by x.o, x.od nulls last, x.linea)');
    x := replace(x, 'select 0 o, l.linea,', 'select 0 o, case when p.orden_lineas = ''documento'' then l.orden_documento end od, l.linea,');
    x := replace(x, 'select 1, s.linea,', 'select 1, case when p.orden_lineas = ''documento'' then s.orden_documento end, s.linea,');
    execute x;
  end if;
end $mig$;
