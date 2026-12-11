-- Virgilio: funciones 4, 5, 6 y 7 de su ficha (Rober, 2/12/2026). Se enciende solo la 4; 5, 6 y 7 quedan listas y apagadas.
-- Igual que las demás: solo mira y avisa con una tarea en «Mis tareas pendientes» que se cierra sola. Nunca cambia nada.
--   4 retrasados  Pedidos a proveedor sin recibir que ya deberían haber llegado: fecha del pedido + días de entrega del
--                 proveedor (7 si no tiene) + margen (parámetro vigilante.retrasados_margen, 3 días). GeminisWin y ERP.
--                 Se miran los de los últimos 90 días. En GeminisWin no cuentan recepcionados (6) ni liquidados (7).
--   5 correo      Documentos de E-milio (facturas, albaranes, propuestas, confirmaciones, tarifas) sin revisar hace más de 2 horas,
--                 y los que traen diferencias con el pedido y nadie ha revisado.
--   6 riesgo      Clientes cuyo pendiente de cobro en GeminisWin pasa de su límite de deuda (solo límites > 0).
--   7 recibos     Recibos pendientes de GeminisWin vencidos (último año), agrupados por cliente.
-- A quién avisa: parámetros vigilante.<clave>_para (nombres como en «Le toca a…»); si faltan, a Rober.

create or replace function public.fn_virgilio_retrasados()
returns table(origen text, pedido text, proveedor text, fecha date, esperado date)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with m as (select coalesce((select (valor #>> '{}')::integer from parametro where clave = 'vigilante.retrasados_margen'), 3) d)
  select 'GeminisWin', p.oficina || '-' || p.numero, coalesce(v.nombre, p.proveedor_codigo), p.fecha_hora::date,
         (p.fecha_hora + make_interval(days => coalesce(nullif(v.dias_entrega, 0), 7)))::date
    from gw_pedido_proveedor p left join proveedor v on v.codigo = p.proveedor_codigo cross join m
   where not coalesce(p.recibido, false) and not coalesce(p.actualizado, false) and not coalesce(p.abono, false)
     and coalesce(p.estado_pedido, 0) not in (6, 7) and p.tipo_documento = 1
     and p.fecha_hora > now() - interval '90 days'
     and p.fecha_hora + make_interval(days => coalesce(nullif(v.dias_entrega, 0), 7) + m.d) < now()
  union all
  select 'ERP', p.tienda_terminal_codigo || '/' || p.numero, coalesce(v.nombre, p.proveedor_codigo), p.fecha_hora::date,
         coalesce(p.fecha_prevista, (p.fecha_hora + make_interval(days => coalesce(nullif(v.dias_entrega, 0), 7)))::date)
    from pedido_proveedor p left join proveedor v on v.codigo = p.proveedor_codigo cross join m
   where p.estado in ('pendiente', 'confirmado') and not coalesce(p.recibido, false) and not coalesce(p.es_abono, false)
     and p.fecha_hora > now() - interval '90 days' and coalesce(v.nombre, '') not ilike '%prueba%'
     and coalesce(p.fecha_prevista, (p.fecha_hora + make_interval(days => coalesce(nullif(v.dias_entrega, 0), 7)))::date) + m.d < current_date
$$;

create or replace function public.fn_virgilio_correo()
returns table(id bigint, que text, proveedor text, recibido timestamptz, diferencias integer)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select d.id, d.tipo, coalesce(v.nombre, d.proveedor_codigo, d.remitente_nombre, d.remitente), d.recibido_en, d.diferencias
    from correo_proveedor_documento d left join proveedor v on v.codigo = d.proveedor_codigo
   where d.revisado_en is null and coalesce(d.estado, '') not in ('descartado', 'revisado', 'error')
     and d.tipo in ('factura', 'albaran', 'propuesta', 'confirmacion', 'tarifa')
     and (coalesce(d.diferencias, 0) > 0 or d.creado_en < now() - interval '2 hours')
$$;

create or replace function public.fn_virgilio_riesgo()
returns table(cliente text, limite numeric, pendiente numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select c.codigo || ' ' || coalesce(c.nombre, ''), c.limite_deuda, round(sum(g.cuota - coalesce(g.pagado, 0)), 2)
    from cliente c join gw_cobro g on g.cliente_codigo = c.codigo and g.estado = 'Pendiente'
   where coalesce(c.limite_deuda, 0) > 0 and coalesce(c.activo, true)
   group by c.codigo, c.nombre, c.limite_deuda
  having sum(g.cuota - coalesce(g.pagado, 0)) > c.limite_deuda
$$;

create or replace function public.fn_virgilio_recibos()
returns table(cliente text, recibos integer, importe numeric, mas_antiguo date)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select g.cliente_codigo || ' ' || coalesce(c.nombre, ''), count(*)::integer, round(sum(g.cuota - coalesce(g.pagado, 0)), 2), min(g.fecha_vencimiento)
    from gw_cobro g left join cliente c on c.codigo = g.cliente_codigo
   where g.estado = 'Pendiente' and coalesce(g.pagado, 0) < coalesce(g.cuota, 0)
     and g.fecha_vencimiento < current_date and g.fecha_vencimiento > current_date - 365
   group by g.cliente_codigo, c.nombre
$$;

revoke all on function public.fn_virgilio_retrasados(), public.fn_virgilio_correo(), public.fn_virgilio_riesgo(), public.fn_virgilio_recibos() from public, anon;
grant execute on function public.fn_virgilio_retrasados(), public.fn_virgilio_correo(), public.fn_virgilio_riesgo(), public.fn_virgilio_recibos() to authenticated;

-- Lo nuevo de la pasada, aparte, para no tocar la función principal.
create or replace function public.fn_virgilio_pasada_extra()
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_n integer; v_txt text; v_eur numeric; v_out text[] := '{}';
  para text;
begin
  -- 4 · Pedidos a proveedor retrasados
  para := coalesce((select valor #>> '{}' from parametro where clave = 'vigilante.retrasados_para'), 'Rober');
  select count(*), string_agg(origen || ' ' || pedido || ' · ' || proveedor || ' · pedido ' || to_char(fecha, 'DD/MM') || ', esperado ' || to_char(esperado, 'DD/MM'), E'\n' order by esperado)
    into v_n, v_txt from fn_virgilio_retrasados() where fn_virgilio_activa('retrasados');
  perform fn_virgilio_aviso('retrasados', para, v_n, format('Pedidos a proveedor retrasados: %s', v_n),
    'Ya deberían haber llegado (días de entrega del proveedor + margen). Reclamar al proveedor o recibirlos. Se cierra sola.' || E'\n' || coalesce(v_txt, ''),
    '/gestor-pedidos-proveedor/semanal');
  v_out := v_out || format('retrasados %s', v_n);

  -- 5 · Documentos de E-milio sin revisar
  para := coalesce((select valor #>> '{}' from parametro where clave = 'vigilante.correo_para'), 'Rober');
  select count(*), string_agg(que || ' · ' || coalesce(proveedor, '?') || ' · ' || to_char(recibido at time zone 'Atlantic/Canary', 'DD/MM HH24:MI')
                               || case when coalesce(diferencias, 0) > 0 then ' · ' || diferencias || ' diferencias' else '' end, E'\n' order by recibido)
    into v_n, v_txt from fn_virgilio_correo() where fn_virgilio_activa('correo');
  perform fn_virgilio_aviso('correo', para, v_n, format('Documentos de proveedores sin revisar: %s', v_n),
    'Gestor de Pedidos 2.0 → Correo de proveedores: revisar cada documento (y decidir las diferencias). Se cierra sola.' || E'\n' || coalesce(v_txt, ''),
    '/gestor-pedidos-proveedor/semanal?vista=correo');
  v_out := v_out || format('correo %s', v_n);

  -- 6 · Clientes por encima de su límite de riesgo
  para := coalesce((select valor #>> '{}' from parametro where clave = 'vigilante.riesgo_para'), 'Rober');
  select count(*), string_agg(cliente || ' · debe ' || to_char(pendiente, 'FM999G990D00') || ' € · límite ' || to_char(limite, 'FM999G990'), E'\n' order by pendiente - limite desc)
    into v_n, v_txt from fn_virgilio_riesgo() where fn_virgilio_activa('riesgo');
  perform fn_virgilio_aviso('riesgo', para, v_n, format('Clientes por encima de su límite de riesgo: %s', v_n),
    'Pendiente de cobro (GeminisWin) mayor que el límite de deuda de su ficha. Hablar con el cliente o subir el límite. Se cierra sola.' || E'\n' || coalesce(v_txt, ''),
    null);
  v_out := v_out || format('riesgo %s', v_n);

  -- 7 · Recibos vencidos sin cobrar
  para := coalesce((select valor #>> '{}' from parametro where clave = 'vigilante.recibos_para'), 'Rober');
  select count(*), sum(importe), string_agg(cliente || ' · ' || recibos || ' rec. · ' || to_char(importe, 'FM999G990D00') || ' € · desde ' || to_char(mas_antiguo, 'DD/MM/YY'), E'\n' order by importe desc)
    into v_n, v_eur, v_txt from fn_virgilio_recibos() where fn_virgilio_activa('recibos');
  perform fn_virgilio_aviso('recibos', para, v_n, format('Recibos vencidos sin cobrar: %s clientes, %s €', v_n, to_char(coalesce(v_eur, 0), 'FM999G990')),
    'Recibos pendientes de GeminisWin con el vencimiento pasado (último año), por cliente. Se cierra sola.' || E'\n' || coalesce(v_txt, ''),
    null);
  v_out := v_out || format('recibos %s', v_n);

  return array_to_string(v_out, ' · ');
end $$;
revoke all on function public.fn_virgilio_pasada_extra() from public, anon, authenticated;

-- Engancharla al final de la pasada de Virgilio (solo si no está ya).
do $$
declare d text := pg_get_functiondef('public.fn_virgilio_pasada'::regproc);
begin
  if position('fn_virgilio_pasada_extra' in d) = 0 then
    d := replace(d, '    update agente set ultima_pasada = now(), ultimo_error = null, ultimo_resumen = v_resumen,',
                    '    v_resumen := v_resumen || '' · '' || fn_virgilio_pasada_extra();' || E'\n' ||
                    '    update agente set ultima_pasada = now(), ultimo_error = null, ultimo_resumen = v_resumen,');
    if position('fn_virgilio_pasada_extra' in d) = 0 then raise exception 'No encuentro dónde enganchar la pasada extra'; end if;
    execute d;
  end if;
end $$;

-- Encender en la ficha (es el mismo interruptor que mira la pasada). Rober, 2/12/2026: de momento SOLO la 4; la 2 sigue
-- apagada y la 5, 6 y 7 quedan preparadas pero apagadas hasta decidir a quién le llegan los avisos.
update public.agente_funcion set activa = true, actualizado_en = now() where agente = 'vigilante' and clave = 'retrasados';
update public.agente_funcion set activa = false, actualizado_en = now() where agente = 'vigilante' and clave in ('presupuestos', 'correo', 'riesgo', 'recibos');
