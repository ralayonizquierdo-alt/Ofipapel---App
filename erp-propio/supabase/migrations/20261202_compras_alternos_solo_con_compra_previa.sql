-- Rober 2/12/2026: «hay muchos artículos que no son de ese proveedor». En la tarjeta de un proveedor (p. ej. Fellowes) entraban como «alternos» todos los
-- artículos que tuvieran una fila de ese proveedor en articulo_proveedor, aunque solo fuera porque iban sueltos en un pedido suyo (pilas, calculadoras,
-- etiquetas Brother en el pedido de Fellowes). Ahora solo es alterno el proveedor al que ya se le ha COMPRADO ese artículo alguna vez (ultima_compra_fecha).
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fn_compras_semanal_propuesta';
  if d is null then raise exception 'No encuentro fn_compras_semanal_propuesta'; end if;
  d := replace(d, 'z.proveedor_codigo = x.prov)', 'z.proveedor_codigo = x.prov and z.ultima_compra_fecha is not null)');
  d := replace(d, 'where p_proveedor is not null and ap.proveedor_codigo = p_proveedor', 'where p_proveedor is not null and ap.ultima_compra_fecha is not null and ap.proveedor_codigo = p_proveedor');
  if d not like '%ap.ultima_compra_fecha is not null and ap.proveedor_codigo%' or d not like '%z.ultima_compra_fecha is not null%' then raise exception 'El cambio no se ha aplicado'; end if;
  execute d;
end $$;
