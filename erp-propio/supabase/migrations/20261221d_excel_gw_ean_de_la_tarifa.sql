-- Excel para GeminisWin: el EAN que falta o está mal se completa con la tarifa del proveedor (Rober, 19/12/2026:
-- «el camino más sencillo es utilizar la base de datos de las tarifas de proveedores para completar cada código EAN
-- faltante… el ERP debe alimentarse siempre de esa base de datos»).
-- Regla: si el código de barras de GeminisWin es válido (8, 12 o 13 cifras) se respeta; si falta o no es un código
-- (p. ej. la referencia tecleada en su sitio), sale el de la tarifa (fn_ean_de_tarifa); si la tarifa tampoco lo tiene,
-- queda lo que hubiera en GeminisWin.
do $$ declare d text; n text; begin
  select pg_get_functiondef('public.fn_compras_pedido_excel_gw'::regproc) into d;
  if d like '%fn_ean_de_tarifa%' then return; end if;
  n := replace(d, $q$'ean', coalesce(nullif(a.codigo_barras_principal, ''),$q$,
       $q$'ean', (select case when g.e ~ '^(\d{8}|\d{12,13})$' then g.e else coalesce(fn_ean_de_tarifa(p.proveedor_codigo, l.codigo_compra), g.e) end from (select coalesce(nullif(btrim(a.codigo_barras_principal), ''),$q$);
  n := replace(n, $q$desc nulls last, b.id limit 1), ''),$q$, $q$desc nulls last, b.id limit 1), '') as e) g),$q$);
  if n = d or n not like '%as e) g)%' then raise exception 'fn_compras_pedido_excel_gw ha cambiado: revisar a mano'; end if;
  execute n;
end $$;
