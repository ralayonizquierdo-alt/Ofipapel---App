-- Peticiones de clientes en la propuesta, regla de Rober (10/12/2026): «si las tramitadas y las atendidas superan a las
-- pedidas, hay que pedir las restantes». Corrige 20261210e (que quitaba las atendidas: se vuelven a contar).
--
-- Demanda de clientes por artículo y proveedor = peticiones de GeminisWin de pedido (tipo 1):
--   · 1 Pendiente, 2 Atendida, 3 Parcial tramitada → lo que falte por tramitar (cantidad − tramitada);
--   · 3 Parcial tramitada y 5 Tramitada → además lo tramitado, SOLO si su pedido sigue en camino (gw_peticion_seguimiento →
--     gw_pedido_proveedor sin actualizar). Si el pedido ya entró, eso ya está en el stock y no se cuenta.
-- Como lo tramitado ya está dentro de «en camino», la propuesta hace: pedir para clientes = demanda − en camino; y en el
-- mínimo/máximo, lo disponible = stock + en camino − demanda. Así lo que viene para clientes no se cuenta como stock libre.
do $$
declare v text; viejo text; nuevo text;
begin
  v := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  viejo := $v$           sum(greatest(0, coalesce(g.cantidad, 0) - coalesce(g.cantidad_tramitada, 0)))
      from gw_peticion g
      join articulo ar on ar.codigo_interno = g.articulo_codigo
     where g.estado in (1, 3) and coalesce(g.tipo, 1) = 1$v$;
  nuevo := $v$           sum(case when g.estado in (1, 2, 3) then greatest(0, coalesce(g.cantidad, 0) - coalesce(g.cantidad_tramitada, 0)) else 0 end
               + case when g.estado in (3, 5) and exists (
                        select 1 from gw_peticion_seguimiento s
                          join gw_pedido_proveedor gp on gp.oficina = s.oficina_pedido and gp.numero = s.numero_pedido
                         where s.oficina = g.oficina and s.numero = g.numero and not gp.actualizado)
                      then greatest(0, coalesce(g.cantidad_tramitada, case when g.estado = 5 then g.cantidad end, 0)) else 0 end)
      from gw_peticion g
      join articulo ar on ar.codigo_interno = g.articulo_codigo
     where g.estado in (1, 2, 3, 5) and coalesce(g.tipo, 1) = 1$v$;
  if position(viejo in v) = 0 then raise exception 'fn_compras_semanal_propuesta no tiene el trozo esperado'; end if;
  execute replace(v, viejo, nuevo);

  v := pg_get_functiondef('public.fn_compras_crear_pedido'::regproc);
  if position('g.estado in (1, 3)' in v) = 0 then raise exception 'fn_compras_crear_pedido no tiene el trozo esperado'; end if;
  execute replace(v, 'g.estado in (1, 3)', 'g.estado in (1, 2, 3)');
end $$;
