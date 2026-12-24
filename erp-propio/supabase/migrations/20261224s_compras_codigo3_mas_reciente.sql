-- APLICADA el 24/12/2026. Si la misma referencia está en dos códigos 3 (sobrepedidos) activos, al crear el pedido desde la
-- factura se coge el más reciente, que es el del pedido de cliente en curso; antes se cogía el más antiguo.
do $m$
declare r record; d text; o text; a text;
begin
  for r in select p.oid from pg_proc p where p.proname = 'fn_compras_articulo_ref_prefijo' loop
    d := pg_get_functiondef(r.oid);
    if position('mas_reciente' in d) > 0 then continue; end if;
    o := d;
    d := replace(d, $a$(ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo$a$,
                    $b$(ap.proveedor_codigo = p_proveedor) desc, /* mas_reciente */ (case when ap.articulo_codigo like '00003%' then ap.articulo_codigo end) desc nulls last, ap.articulo_codigo$b$);
    d := replace(d, $a$order by (a.codigo_interno not like '00003%') desc, a.codigo_interno$a$,
                    $b$order by (a.codigo_interno not like '00003%') desc, (case when a.codigo_interno like '00003%' then a.codigo_interno end) desc nulls last, a.codigo_interno$b$);
    if d = o then raise exception 'parche reciente'; end if;
    execute d;
  end loop;
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = 'fn_compras_factura_a_pedido';
  if position('codigo 3 mas reciente' in d) = 0 then
    a := $a$      if v_art is null then$a$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'parche reciente 2'; end if;
    d := replace(d, a, $b$      -- codigo 3 mas reciente: si la misma referencia esta en otro sobrepedido activo mas nuevo, es el del pedido de cliente en curso.
      if v_art like '00003%' then
        select coalesce(max(a2.codigo_interno), v_art) into v_art from articulo a2
         where a2.codigo_interno like '00003%' and a2.codigo_interno > v_art and coalesce(a2.activo, true) and a2.fecha_baja is null
           and upper(btrim(a2.codigo_compra_habitual)) = upper(coalesce(g.prefijo_sobrepedido, '') || r.ref);
      end if;
$b$ || a);
    execute d;
  end if;
end $m$;
