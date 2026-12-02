-- Caja de administración (2/12/2026, Rober): el abono del mismo cliente se descuenta de lo que el repartidor entrega en efectivo.
-- fn_app_rep_liquidar admite ahora p_descuento (abonos descontados, ya calculados en la pantalla): esperado = efectivo - descuento.
drop function if exists public.fn_app_rep_liquidar(uuid, jsonb, numeric, text);
create or replace function public.fn_app_rep_liquidar(p_token uuid, p_lineas jsonb, p_entregado numeric, p_nota text default null, p_descuento numeric default 0)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_rep text := reparto_privado.sesion(p_token); v_ok boolean; x record; v_esp numeric := 0; v_n int := 0; v_id bigint;
  v_lin jsonb := '[]'::jsonb; v_tar numeric := 0; v_repartidor text; v_ruta text; v_imp numeric; v_en timestamptz := now();
  v_desc numeric := greatest(coalesce(p_descuento, 0), 0); v_nota text := nullif(btrim(left(p_nota, 500)), '');
begin
  select coalesce(supervisor, false) or coalesce(solo_caja, false) into v_ok from repartidor_pin where repartidor_codigo = v_rep;
  if not coalesce(v_ok, false) then raise exception 'Solo la caja de administración puede liquidar.' using errcode = '42501'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'Toca las facturas que te entrega el repartidor.'; end if;
  if p_entregado is null or p_entregado < 0 then raise exception 'Escribe en «Te entrega» el dinero que te da el repartidor.'; end if;

  if v_desc > 0 then v_nota := left(coalesce(v_nota || ' · ', '') || 'Abono descontado: ' || to_char(round(v_desc, 2), 'FM999990.00') || ' €', 500); end if;
  insert into reparto_liquidacion (recibido_por, entregado, nota, en)
  values (v_rep, round(p_entregado, 2), v_nota, v_en) returning id into v_id;

  for x in
    select l.tienda_terminal_codigo rt, l.numero rn, l.venta_tienda_codigo vt, l.venta_numero vn, l.estado, l.motivo_no_cobro, l.incidencia, l.cobro_medio, l.marcado_por mpor,
           r.repartidor_codigo rrep, r.ruta_codigo rruta, g.total, g.total_pagado, g.factura_numero, g.nombre_cliente
      from (select distinct btrim(e ->> 'rt') rt, (e ->> 'rn')::bigint rn, btrim(e ->> 'vt') vt, (e ->> 'vn')::bigint vn from jsonb_array_elements(p_lineas) e) j
      join reparto_linea l on l.tienda_terminal_codigo = j.rt and l.numero = j.rn and l.venta_tienda_codigo = j.vt and l.venta_numero = j.vn
      join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
      left join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
       for update of l
  loop
    if x.estado <> 'entregado' then
      raise exception 'La factura % ya no está pendiente de liquidar (está «%»). Vuelve a cargar la lista.', coalesce(x.factura_numero, x.vt || '/' || x.vn), x.estado;
    end if;
    if x.motivo_no_cobro is not null then
      raise exception 'La factura % se entregó sin cobrar: la cobra administración, no se liquida aquí.', coalesce(x.factura_numero, x.vt || '/' || x.vn);
    end if;
    if x.incidencia is not null then
      raise exception 'La factura % se entregó con incidencia: no está cobrada, la revisa administración.', coalesce(x.factura_numero, x.vt || '/' || x.vn);
    end if;
    v_imp := round(greatest(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 0), 2);
    if x.cobro_medio = 'tarjeta' then v_tar := v_tar + v_imp; else v_esp := v_esp + v_imp; end if; v_n := v_n + 1;
    v_repartidor := coalesce(v_repartidor, x.mpor, x.rrep); v_ruta := coalesce(v_ruta, x.rruta);
    update reparto_linea set estado = 'liquidado', liquidacion_id = v_id, liquidado_en = v_en, actualizado_en = now()
     where tienda_terminal_codigo = x.rt and numero = x.rn and venta_tienda_codigo = x.vt and venta_numero = x.vn;
    v_lin := v_lin || jsonb_build_object('rt', x.rt, 'rn', x.rn, 'vt', x.vt, 'vn', x.vn, 'factura', x.factura_numero, 'cliente', x.nombre_cliente, 'importe', v_imp, 'medio', coalesce(x.cobro_medio, 'efectivo'));
  end loop;
  if v_n <> (select count(distinct (e ->> 'rt', e ->> 'rn', e ->> 'vt', e ->> 'vn')) from jsonb_array_elements(p_lineas) e) then
    raise exception 'Alguna de esas facturas ya no está en el reparto. Vuelve a cargar la lista.';
  end if;
  v_desc := least(v_desc, v_esp);
  v_esp := round(v_esp - v_desc, 2);
  update reparto_liquidacion set esperado = v_esp, tarjeta = v_tar, facturas = v_n, lineas = v_lin, repartidor_codigo = v_repartidor, ruta_codigo = v_ruta where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'en', v_en, 'esperado', v_esp, 'tarjeta', v_tar, 'entregado', round(p_entregado, 2), 'facturas', v_n, 'descuento', v_desc);
end $function$;
grant execute on function public.fn_app_rep_liquidar(uuid, jsonb, numeric, text, numeric) to anon, authenticated, service_role;
