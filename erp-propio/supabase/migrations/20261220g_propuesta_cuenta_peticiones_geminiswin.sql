-- La propuesta semanal del Gestor 2.0 no contaba las peticiones de clientes (Rober, 9/12/2026: la destructora Fellowes
-- 97019 del Ayto. de Santiago del Teide, petición pendiente en GeminisWin, no salía en el pedido propuesto de 07010).
-- Solo miraba la tabla «peticion» del ERP, que está vacía: las peticiones se llevan en GeminisWin (copia gw_peticion).
-- Ahora cuenta también las de GeminisWin de pedido (tipo 1) en estado 1 Pendiente, 2 Atendida o 3 Parcial Tr.,
-- por lo que falte por tramitar. Lo ya tramitado va en un pedido y cuenta como «en camino».
do $$
declare v text; viejo text; nuevo text;
begin
  v := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  viejo := $v$     where pt.estado in ('pendiente', 'atendida')
     group by 1, 2
  ),$v$;
  nuevo := $v$     where pt.estado in ('pendiente', 'atendida')
     group by 1, 2
    union all
    select g.articulo_codigo, coalesce(nullif(g.proveedor_codigo, ''), ar.proveedor_habitual_codigo),
           sum(greatest(0, coalesce(g.cantidad, 0) - coalesce(g.cantidad_tramitada, 0)))
      from gw_peticion g
      join articulo ar on ar.codigo_interno = g.articulo_codigo
     where g.estado in (1, 2, 3) and coalesce(g.tipo, 1) = 1
     group by 1, 2
  ),$v$;
  if position(viejo in v) = 0 then raise exception 'fn_compras_semanal_propuesta no tiene el trozo esperado'; end if;
  v := replace(v, viejo, nuevo);
  -- El trozo «pet» puede dar dos filas por artículo y proveedor (ERP + GeminisWin): se suman.
  v := replace(v, $v$      left join pet pt on pt.articulo_codigo = ar.codigo_interno and pt.prov = x.prov$v$,
                  $v$      left join (select articulo_codigo, prov, sum(uds) uds from pet group by 1, 2) pt on pt.articulo_codigo = ar.codigo_interno and pt.prov = x.prov$v$);
  execute v;
end $$;
