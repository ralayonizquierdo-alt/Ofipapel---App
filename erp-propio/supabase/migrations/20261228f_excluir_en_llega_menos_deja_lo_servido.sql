-- En un albarán o factura, «Excluir» en una línea que «llega menos» deja la línea con lo servido (Rober, 28/12/2026).
-- Antes quitaba la línea entera, también lo que sí llegó: el pedido 01-46 de Grafoplas perdió 132 archivadores facturados
-- y dejó de cuadrar con GeminisWin. En una propuesta (el género aún no ha salido) «Excluir» sigue quitando la línea.
do $$
declare s text; v_ancla text := E'  v_dec := coalesce(d.decisiones, ''{}''::jsonb);\n';
begin
  s := pg_get_functiondef('public.fn_compras_propuesta_aceptar(bigint)'::regprocedure);
  if position('llega menos: lo servido se queda' in s) > 0 then return; end if;
  if position(v_ancla in s) = 0 then raise exception 'No encuentro dónde aplicar el cambio en fn_compras_propuesta_aceptar.'; end if;
  s := replace(s, v_ancla, v_ancla ||
    E'  -- llega menos: lo servido se queda (albarán o factura); «excluir» ahí vale como «aceptar»\n' ||
    E'  if d.tipo in (''albaran'', ''factura'') then\n' ||
    E'    select coalesce(jsonb_object_agg(e.key, case when e.key like ''menos:%'' and e.value = ''"excluir"''::jsonb then ''"aceptar"''::jsonb else e.value end), ''{}''::jsonb)\n' ||
    E'      into v_dec from jsonb_each(v_dec) e;\n' ||
    E'  end if;\n');
  execute s;
end $$;
