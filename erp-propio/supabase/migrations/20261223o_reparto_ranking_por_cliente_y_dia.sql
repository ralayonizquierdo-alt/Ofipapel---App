-- Ranking y totales de entregas (Rober, 21/12/2026): «si un cliente tiene varios pedidos el mismo día, debe contarse como una
-- sola entrega». Antes se contaba cada pedido (línea de reparto). Ahora se cuenta cliente + día (+ repartidor en el ranking).
-- El cliente es el código de GeminisWin de la venta; si no lo hay, el nombre + dirección de la línea.
-- Los contadores por ruta (entregados/pendientes de cada reparto) siguen siendo por pedido: son para el control del día.
-- OJO: el histórico de GeminisWin (reparto.tv_historico_gw) que se suma al mes y al año sigue contado por pedido.
do $$
declare v text; n text;
  cli constant text := 'coalesce((select nullif(g.cliente_codigo, '''') from reparto_gw_venta g where g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero), coalesce(l.contacto, '''') || ''|'' || coalesce(l.direccion, ''''))';
begin
  v := pg_get_functiondef('reparto_privado.seguimiento(date)'::regprocedure);
  if position('entrega por cliente y día' in v) > 0 then return; end if;
  n := v;
  -- Ranking
  n := replace(n, 'coalesce(nullif(rp.nombre_corto, ''''), rp.nombre, coalesce(l.marcado_por, r.repartidor_codigo)) nombre, count(*) n',
    'coalesce(nullif(rp.nombre_corto, ''''), rp.nombre, coalesce(l.marcado_por, r.repartidor_codigo)) nombre, /* entrega por cliente y día */ count(distinct (coalesce((l.entregado_en at time zone ''Atlantic/Canary'')::date, r.fecha), coalesce(l.marcado_por, r.repartidor_codigo), ' || cli || ')) n');
  -- Totales: se cuenta (día, cliente) distinto
  n := replace(n, '''semana'', count(*) filter (where t.d between v_lunes and v_lunes + 6 and not t.oculta)',
    '''semana'', count(distinct (t.d, t.cli)) filter (where t.d between v_lunes and v_lunes + 6 and not t.oculta)');
  n := replace(n, '''mes'', count(*) filter (where date_trunc(''month'', t.d)',
    '''mes'', count(distinct (t.d, t.cli)) filter (where date_trunc(''month'', t.d)');
  n := replace(n, '''anio'', count(*) filter (where date_trunc(''year'', t.d)',
    '''anio'', count(distinct (t.d, t.cli)) filter (where date_trunc(''year'', t.d)');
  n := replace(n, 'from (select coalesce((l.entregado_en at time zone ''Atlantic/Canary'')::date, r.fecha) d,',
    'from (select coalesce((l.entregado_en at time zone ''Atlantic/Canary'')::date, r.fecha) d, ' || cli || ' cli,');
  if (length(n) - length(replace(n, 'count(distinct', ''))) / length('count(distinct') <> 4 or position(' cli,' in n) = 0 then
    raise exception 'seguimiento: no encuentro todos los recuentos a cambiar';
  end if;
  execute n;
end $$;
