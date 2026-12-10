-- «Atendida» (estado 2 de GeminisWin) = ya resuelta por fuera del sistema: p. ej. pedida al proveedor por email sin pasarla
-- a un pedido (Rober, 10/12/2026: las libretas Pacsa 80142, 1.440 uds, «las pedí por email… ese es el caso de atendida»).
-- No generan pedido ni restan stock: lo que llegue por ese email va para ese cliente. Sobre 20261210f: se quita el estado 2;
-- siguen Pendiente (1) y Parcial tramitada (3) por lo no tramitado, y lo tramitado (3 y 5) mientras su pedido siga en camino.
do $$
declare v text; viejo text; nuevo text;
begin
  v := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  viejo := 'sum(case when g.estado in (1, 2, 3) then greatest(0,';
  if position(viejo in v) = 0 or position('where g.estado in (1, 2, 3, 5) and coalesce(g.tipo, 1) = 1' in v) = 0 then
    raise exception 'fn_compras_semanal_propuesta no tiene el trozo esperado';
  end if;
  v := replace(v, viejo, 'sum(case when g.estado in (1, 3) then greatest(0,');
  v := replace(v, 'where g.estado in (1, 2, 3, 5) and coalesce(g.tipo, 1) = 1', 'where g.estado in (1, 3, 5) and coalesce(g.tipo, 1) = 1');
  execute v;

  v := pg_get_functiondef('public.fn_compras_crear_pedido'::regproc);
  if position('g.estado in (1, 2, 3)' in v) = 0 then raise exception 'fn_compras_crear_pedido no tiene el trozo esperado'; end if;
  execute replace(v, 'g.estado in (1, 2, 3)', 'g.estado in (1, 3)');
end $$;
