-- Una venta de la ruta de comerciales que de hecho va en un reparto (Julio recogió el abono 54/2473987 de I.E.S.
-- Ichasagua en la ruta 1 el 14/12) salía dos veces: en el reparto y en Comerciales. Si está en un reparto (y no la
-- quitaron de él, que es como se pasa a Comerciales), la lleva el repartidor: fuera de la lista de Comerciales.
do $$
declare v text := pg_get_functiondef('public.fn_reparto_ventas_comerciales()'::regprocedure);
begin
  if position('va_en_reparto' in v) > 0 then return; end if;
  if position('and g.total is not null and g.borrada_gw_en is null' in v) = 0 then raise exception 'fn_reparto_ventas_comerciales: patrón no encontrado'; end if;
  v := replace(v, 'and g.total is not null and g.borrada_gw_en is null',
    'and g.total is not null and g.borrada_gw_en is null
       and not exists (select 1 from reparto_linea l /* va_en_reparto */ join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
                        where l.venta_tienda_codigo = g.venta_tienda_codigo and l.venta_numero = g.venta_numero and l.estado <> ''anulado'' and not r.oculto)');
  execute v;
end $$;
