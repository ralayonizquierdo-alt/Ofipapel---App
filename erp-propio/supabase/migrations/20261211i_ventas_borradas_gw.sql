-- Ventas anuladas (borradas) directamente en GeminisWin (Rober, 11/12/2026: Ecolider Güímar, abono 1103848, anulado en
-- GeminisWin y que seguía saliendo en «Contado · entregada, sin liquidar»). Al anular, GeminisWin marca el registro de
-- VENTAS como borrado y el puente lo saltaba: el ERP nunca se enteraba. Ahora el puente (puente_reparto.py), al releer
-- una venta vigilada que ya no está viva y cuyo registro aparece borrado en GeminisWin, la manda en
-- { ventas_borradas: [[oficina, venta], …] } y aquí:
--  · reparto_gw_venta.borrada_gw_en: queda apuntada (no se borra nada); si vuelve a llegar viva, se limpia;
--  · sale de: candidatas de reparto, Comerciales, «por cobrar», Caja, cobros fuera de reparto y lo que se vigila;
--  · sus líneas: entregadas sin liquidar → cobro descartado (motivo «Anulada en GeminisWin»); pendientes → anuladas y
--    quitadas; no entregadas → quitadas (ya no se proponen); un cobro fuera de reparto sin liquidar se borra.
-- Además se vigilan también los abonos entregados (pendiente negativo), que antes no se volvían a leer.
alter table reparto_gw_venta add column if not exists borrada_gw_en timestamptz;

create or replace function public.fn_reparto_gw_ventas_borradas(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_marcadas int; v_descartadas int; v_anuladas int; v_quitadas int; v_sueltos int;
begin
  drop table if exists tmp_gw_borradas;
  create temp table tmp_gw_borradas on commit drop as
    select distinct btrim(e ->> 0) vt, (e ->> 1)::bigint vn
      from jsonb_array_elements(coalesce(p -> 'borradas', '[]'::jsonb)) e
     where jsonb_typeof(e) = 'array' and nullif(btrim(e ->> 0), '') is not null and (e ->> 1) ~ '^\d+$';

  update reparto_gw_venta g set borrada_gw_en = now()
    from tmp_gw_borradas k where g.venta_tienda_codigo = k.vt and g.venta_numero = k.vn and g.borrada_gw_en is null;
  get diagnostics v_marcadas = row_count;

  update reparto_linea l set cobro_descartado_en = now(), cobro_descartado_por = 'GeminisWin',
         cobro_descartado_motivo = 'Anulada en GeminisWin', actualizado_en = now()
    from tmp_gw_borradas k where l.venta_tienda_codigo = k.vt and l.venta_numero = k.vn
     and l.estado = 'entregado' and l.liquidacion_id is null and l.cobro_descartado_en is null;
  get diagnostics v_descartadas = row_count;

  update reparto_linea l set estado = 'anulado', quitado_en = now(), quitado_por = 'GeminisWin', actualizado_en = now(),
         estado_observaciones = 'Anulada en GeminisWin' || coalesce(' (antes: ' || nullif(trim(l.estado_observaciones), '') || ')', '')
    from tmp_gw_borradas k where l.venta_tienda_codigo = k.vt and l.venta_numero = k.vn and l.estado in ('pendiente', 'viene_anterior');
  get diagnostics v_anuladas = row_count;

  update reparto_linea l set quitado_en = now(), quitado_por = 'GeminisWin', actualizado_en = now()
    from tmp_gw_borradas k where l.venta_tienda_codigo = k.vt and l.venta_numero = k.vn and l.estado = 'no_entregado' and l.quitado_en is null;
  get diagnostics v_quitadas = row_count;

  delete from reparto_cobro_suelto s using tmp_gw_borradas k
   where s.venta_tienda_codigo = k.vt and s.venta_numero = k.vn and s.liquidacion_id is null;
  get diagnostics v_sueltos = row_count;

  return jsonb_build_object('ok', true, 'marcadas', v_marcadas, 'cobros_descartados', v_descartadas,
                            'lineas_anuladas', v_anuladas, 'lineas_quitadas', v_quitadas, 'cobros_sueltos_quitados', v_sueltos);
end $$;
revoke all on function public.fn_reparto_gw_ventas_borradas(jsonb) from public, anon, authenticated;
grant execute on function public.fn_reparto_gw_ventas_borradas(jsonb) to service_role;

do $$
declare d text; f text;
begin
  -- Si una venta marcada como borrada vuelve a llegar viva, deja de estarlo.
  d := pg_get_functiondef('public.fn_reparto_gw_ventas(jsonb)'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'on conflict (venta_tienda_codigo, venta_numero) do update set',
                    'on conflict (venta_tienda_codigo, venta_numero) do update set borrada_gw_en = null,');
    if position('borrada_gw_en' in d) = 0 then raise exception 'fn_reparto_gw_ventas: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  -- Lo que se vigila: sin las borradas, y con los abonos entregados (pendiente negativo).
  d := pg_get_functiondef('public.fn_reparto_gw_vigilar()'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'where coalesce(g.total_pendiente, g.total - coalesce(g.total_pagado, 0)) > 0.005',
                    'where abs(coalesce(g.total_pendiente, g.total - coalesce(g.total_pagado, 0))) > 0.005');
    d := replace(d, ') u
      group by vt, vn', ') u
      where not exists (select 1 from reparto_gw_venta b where b.venta_tienda_codigo = u.vt and b.venta_numero = u.vn and b.borrada_gw_en is not null)
      group by vt, vn');
    if position('borrada_gw_en' in d) = 0 or position('where abs(coalesce(g.total_pendiente' in d) = 0 then
      raise exception 'fn_reparto_gw_vigilar: no encuentro dónde parchear';
    end if;
    execute d;
  end if;

  d := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'where k.ruta is not null', 'where k.ruta is not null
     and g.borrada_gw_en is null');
    if position('borrada_gw_en' in d) = 0 then raise exception 'erp_candidatas: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.fn_reparto_ventas_comerciales()'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'and g.total is not null', 'and g.total is not null and g.borrada_gw_en is null');
    if position('borrada_gw_en' in d) = 0 then raise exception 'fn_reparto_ventas_comerciales: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'and l.estado = ''entregado'' and l.incidencia is null and l.cobro_descartado_en is null',
                    'and l.estado = ''entregado'' and l.incidencia is null and l.cobro_descartado_en is null and g.borrada_gw_en is null');
    if position('borrada_gw_en' in d) = 0 then raise exception 'por_cobrar: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('reparto_privado.cobro_suelto_lineas(text,text,boolean)'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'where abs(g.total - coalesce(g.total_pagado, 0)) > 0.005',
                    'where g.borrada_gw_en is null and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005');
    if position('borrada_gw_en' in d) = 0 then raise exception 'cobro_suelto_lineas: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('reparto_privado.cobros_sueltos()'::regprocedure);
  if position('borrada_gw_en' in d) = 0 then
    d := replace(d, 'where s.liquidacion_id is null and', 'where s.liquidacion_id is null and g.borrada_gw_en is null and');
    if position('borrada_gw_en' in d) = 0 then raise exception 'cobros_sueltos: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;
