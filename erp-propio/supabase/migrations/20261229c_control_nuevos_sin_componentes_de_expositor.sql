-- Control de artículos nuevos: fuera los componentes de un expositor que no están dados de alta (Rober, 29/12/2026:
-- «estos calendarios y agendas no deberían estar ahí»). Salen del desglose del expositor, no de un pedido: el
-- expositor se compra con su propio código y nadie ha pedido dar de alta esas referencias sueltas. Si un día se dan
-- de alta para la web, entran en la lista por la otra vía (alta en GeminisWin), como cualquier artículo.
do $$
declare s text;
  v_viejo text := E'   where x.tipo = ''nuevo'' and x.creado_en > now() - make_interval(days => v_dias)\n';
  v_nuevo text := E'   where x.tipo = ''nuevo'' and x.creado_en > now() - make_interval(days => v_dias)\n     and x.origen <> ''expositor''  -- componente de un desglose, no un artículo pedido\n';
begin
  s := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'fn_compras_control_nuevos'));
  if position('componente de un desglose' in s) > 0 then return; end if;
  if position(v_viejo in s) = 0 then raise exception 'No encuentro dónde aplicar el cambio en fn_compras_control_nuevos.'; end if;
  execute replace(s, v_viejo, v_nuevo);
end $$;
