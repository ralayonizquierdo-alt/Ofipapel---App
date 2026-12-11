-- Memoria de orden con un día de retraso (Rober, 4/12/2026): la ruta de mañana llega de GeminisWin hacia las 20:08 y se
-- ordena en ese momento, pero lo repartido hoy se aprende a las 21:47 (cron erp_reparto_orden_aprendido). Lo aprendido no se
-- usaba hasta pasado mañana. Ahora, después de aprender, se vuelven a ordenar las rutas de días siguientes que nadie ha
-- empezado (sin entregas, intentos ni comprobaciones, y sin reordenar en la app).

create or replace function reparto_privado.recordar_orden_dia(p_dia date default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r record; t int := 0; k int := 0; d date := coalesce(p_dia, (now() at time zone 'Atlantic/Canary')::date); re int := 0;
begin
  for r in select tienda_terminal_codigo, numero from reparto where fecha = d loop
    t := t + reparto_privado.recordar_orden_real(r.tienda_terminal_codigo, r.numero);
    k := k + 1;
  end loop;
  -- Rutas de los días siguientes sin empezar: se ordenan otra vez con lo que se acaba de aprender.
  for r in
    select x.tienda_terminal_codigo, x.numero from reparto x
     where x.fecha > d and x.estado = 2
       and not exists (select 1 from reparto_linea l where l.tienda_terminal_codigo = x.tienda_terminal_codigo and l.numero = x.numero
                         and (l.entregado_en is not null or l.intento1_en is not null or l.comprobado_en is not null))
       and not exists (select 1 from auditoria a where a.tabla = 'reparto_linea' and a.origen like 'App reparto%'
                         and a.registro_pk like x.tienda_terminal_codigo || '-' || x.numero || '-%' and 'orden' = any (a.campos))
  loop
    perform reparto_privado.aplicar_orden_recordado(r.tienda_terminal_codigo, r.numero);
    re := re + 1;
  end loop;
  return jsonb_build_object('repartos', k, 'clientes', t, 'reordenados', re);
end $function$;
