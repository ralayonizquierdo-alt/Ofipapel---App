-- Control de repartos: un pedido que viene del reparto anterior enseñaba solo «Por entregar» y parecía que la incidencia
-- se había borrado (CHYA 54/2472019 y 54/2472021 el 14/12: «No entregado: otro · se entrega cuando el cliente avise»).
-- La nota sigue en estado_observaciones de la línea nueva; ahora sale también como «anterior».
do $$
declare v text := pg_get_functiondef('public.fn_reparto_control_lineas(date)'::regprocedure);
begin
  if position('''anterior''' in v) > 0 then return; end if;
  if position('''comprobado'', x.comprobado, ''lleva'', x.lleva)' in v) = 0 or position('l.nota_repartidor nota,' in v) = 0 then
    raise exception 'fn_reparto_control_lineas: patrón no encontrado';
  end if;
  v := replace(v, '''comprobado'', x.comprobado, ''lleva'', x.lleva)', '''comprobado'', x.comprobado, ''lleva'', x.lleva, ''anterior'', x.anterior)');
  v := replace(v, 'l.nota_repartidor nota,',
    'l.nota_repartidor nota, case when l.estado = ''viene_anterior'' then nullif(regexp_replace(coalesce(l.estado_observaciones, ''''), ''^(Anterior: )+'', ''''), '''') end anterior,');
  execute v;
end $$;

-- Y en la app del repartidor, para que sepa por qué vuelve («se entrega cuando el cliente avise»).
do $$
declare v text := pg_get_functiondef('public.fn_app_rep_lineas(uuid,text,integer)'::regprocedure);
begin
  if position('''anterior''' in v) > 0 then return; end if;
  if position('''nota'', l.nota_repartidor,' in v) = 0 then raise exception 'fn_app_rep_lineas: patrón no encontrado'; end if;
  v := replace(v, '''nota'', l.nota_repartidor,',
    '''nota'', l.nota_repartidor, ''anterior'', case when l.estado = ''viene_anterior'' then nullif(regexp_replace(coalesce(l.estado_observaciones, ''''), ''^(Anterior: )+'', ''''), '''') end,');
  execute v;
end $$;
