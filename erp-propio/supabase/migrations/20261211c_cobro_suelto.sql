-- Cobros fuera de reparto (Rober, 11/12/2026): «Añadir a mi caja» también vale para facturas de contado (o abonos) que
-- nunca pasaron por un reparto. No tienen reparto_linea donde apuntarse, así que van en su propia tabla; la búsqueda, el
-- «Por cobrar», la Caja de administración, la liquidación y el deshacer liquidación las tratan como una línea más
-- (rt = 'SUELTO', rn = 0). Datos de la venta: reparto_gw_venta (espejo de GeminisWin).
create table if not exists reparto_cobro_suelto (
  id bigint generated always as identity primary key,
  venta_tienda_codigo text not null,
  venta_numero bigint not null,
  repartidor_codigo text not null,
  medio text not null check (medio in ('efectivo', 'tarjeta')),
  creado_en timestamptz not null default now(),
  liquidacion_id bigint references reparto_liquidacion(id),
  liquidado_en timestamptz
);
create unique index if not exists reparto_cobro_suelto_venta_uk on reparto_cobro_suelto (venta_tienda_codigo, venta_numero);
alter table reparto_cobro_suelto enable row level security;
drop policy if exists reparto_cobro_suelto_ver on reparto_cobro_suelto;
create policy reparto_cobro_suelto_ver on reparto_cobro_suelto for select to authenticated using (fn_puede('/repartos'));
drop trigger if exists trg_auditoria_reparto_cobro_suelto on reparto_cobro_suelto;
create trigger trg_auditoria_reparto_cobro_suelto after insert or update or delete on reparto_cobro_suelto for each row execute function fn_auditoria_trigger();

-- Candidatas y «mías» de fuera de reparto, con la misma forma que cobro_posterior_lineas.
create or replace function reparto_privado.cobro_suelto_lineas(p_rep text, p_texto text, p_mias boolean)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'rt', 'SUELTO', 'rn', 0, 'vt', g.venta_tienda_codigo, 'vn', g.venta_numero, 'factura', g.factura_numero,
           'cliente', coalesce(nullif(g.nombre_cliente, ''), 'Sin nombre'), 'total', g.total, 'pagado', coalesce(g.total_pagado, 0),
           'forma_pago', g.forma_pago_texto, 'medio', s.medio, 'fecha', g.fecha, 'ruta', null, 'entregado_en', null,
           'mia', s.id is not null, 'suelto', true) order by g.fecha desc, g.factura_numero), '[]'::jsonb)
    from (select * from reparto_gw_venta g
           where abs(g.total - coalesce(g.total_pagado, 0)) > 0.005
             and coalesce(g.forma_pago_texto, '') !~* 'bizum'
             and coalesce(g.forma_pago_texto, '') !~* '(remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto)'
             and not exists (select 1 from reparto_linea l where l.venta_tienda_codigo = g.venta_tienda_codigo and l.venta_numero = g.venta_numero and l.estado <> 'anulado')
             and case when p_mias then exists (select 1 from reparto_cobro_suelto s where s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero
                                                  and s.repartidor_codigo = p_rep and s.liquidacion_id is null)
                      else (not exists (select 1 from reparto_cobro_suelto s where s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero)
                            and g.factura_numero is not null and g.fecha > current_date - 365
                            and length(regexp_replace(coalesce(p_texto, ''), '\D', '', 'g')) >= 4
                            and regexp_replace(g.factura_numero, '\D', '', 'g') like regexp_replace(p_texto, '\D', '', 'g') || '%') end
           limit 30) g
    left join reparto_cobro_suelto s on s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero and s.liquidacion_id is null
$$;

create or replace function fn_app_rep_cobro_buscar(p_token uuid, p_texto text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return reparto_privado.cobro_posterior_lineas(v_rep, p_texto, false) || reparto_privado.cobro_suelto_lineas(v_rep, p_texto, false);
end $$;

create or replace function fn_app_rep_cobros_posteriores(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return reparto_privado.cobro_posterior_lineas(v_rep, null, true) || reparto_privado.cobro_suelto_lineas(v_rep, null, true);
end $$;

-- Apuntar / quitar: las de fuera de reparto (p_tienda = 'SUELTO') van a reparto_cobro_suelto.
do $$ declare d text; begin
  d := pg_get_functiondef('fn_app_rep_cobro_posterior(uuid,text,bigint,text,bigint,text)'::regprocedure);
  if position('SUELTO' in d) = 0 then
    d := replace(d, 'begin
  select * into l from reparto_linea', 'begin
  if p_tienda = ''SUELTO'' then
    if p_medio is null then
      delete from reparto_cobro_suelto where venta_tienda_codigo = p_vt and venta_numero = p_vn and repartidor_codigo = v_rep and liquidacion_id is null;
      if not found then raise exception ''Esa factura no la tienes apuntada tú (o ya está liquidada).''; end if;
      return jsonb_build_object(''ok'', true);
    end if;
    if p_medio not in (''efectivo'', ''tarjeta'') then raise exception ''Elige efectivo o tarjeta.''; end if;
    if not exists (select 1 from jsonb_array_elements(reparto_privado.cobro_suelto_lineas(v_rep, (select factura_numero from reparto_gw_venta g where g.venta_tienda_codigo = p_vt and g.venta_numero = p_vn), false)) e
                    where e ->> ''vt'' = p_vt and (e ->> ''vn'')::bigint = p_vn) then
      raise exception ''Esa factura no se puede apuntar: ya está cobrada, se cobra por banco o la tiene apuntada otro repartidor.'';
    end if;
    insert into reparto_cobro_suelto (venta_tienda_codigo, venta_numero, repartidor_codigo, medio) values (p_vt, p_vn, v_rep, p_medio);
    return jsonb_build_object(''ok'', true);
  end if;
  select * into l from reparto_linea');
    if position('SUELTO' in d) = 0 then raise exception 'fn_app_rep_cobro_posterior: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;

-- Por cobrar: las de fuera de reparto apuntadas y sin liquidar.
create or replace function reparto_privado.cobros_sueltos()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'vt', s.venta_tienda_codigo, 'vn', s.venta_numero, 'rt', 'SUELTO', 'rn', 0, 'ruta', null, 'ruta_nombre', 'Cobros fuera de reparto',
           'fecha', (s.creado_en at time zone 'Atlantic/Canary')::date, 'repartidor', coalesce(nullif(rp.nombre_corto, ''), rp.nombre),
           'cliente', coalesce(nullif(g.nombre_cliente, ''), 'Sin nombre'), 'factura', to_jsonb(g.factura_numero), 'total', g.total,
           'pendiente', g.total - coalesce(g.total_pagado, 0), 'contado', true, 'forma_pago', g.forma_pago_texto,
           'no_cobro', null, 'posterior', true, 'medio', s.medio, 'incidencia', null, 'nota', 'Fuera de reparto',
           'hora', to_char(s.creado_en at time zone 'Atlantic/Canary', 'HH24:MI')) order by s.creado_en), '[]'::jsonb)
    from reparto_cobro_suelto s
    join reparto_gw_venta g on g.venta_tienda_codigo = s.venta_tienda_codigo and g.venta_numero = s.venta_numero
    left join repartidor rp on rp.codigo = s.repartidor_codigo
   where s.liquidacion_id is null and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005
$$;

do $$ declare d text; begin
  d := pg_get_functiondef('fn_reparto_control_por_cobrar()'::regprocedure);
  if position('cobros_sueltos' in d) = 0 then
    d := replace(d, 'return reparto_privado.por_cobrar(true, false) ||', 'return reparto_privado.por_cobrar(true, false) || reparto_privado.cobros_sueltos() ||');
    if position('cobros_sueltos' in d) = 0 then raise exception 'fn_reparto_control_por_cobrar: no encuentro dónde parchear'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('fn_app_rep_por_cobrar(uuid)'::regprocedure);
  if position('cobros_sueltos' in d) = 0 then
    d := replace(d, 'return reparto_privado.por_cobrar(coalesce(v_sup, false), coalesce(v_caja, false))',
                    'return reparto_privado.por_cobrar(coalesce(v_sup, false), coalesce(v_caja, false)) || reparto_privado.cobros_sueltos()');
    if position('cobros_sueltos' in d) = 0 then raise exception 'fn_app_rep_por_cobrar: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  -- Liquidar: primero las de fuera de reparto (no están en reparto_linea), luego las de siempre.
  d := pg_get_functiondef('fn_app_rep_liquidar(uuid,jsonb,numeric,text,numeric)'::regprocedure);
  if position('reparto_cobro_suelto' in d) = 0 then
    d := replace(d, '  for x in
    select l.tienda_terminal_codigo rt', '  for x in
    select s.id sid, s.venta_tienda_codigo vt, s.venta_numero vn, s.medio, s.repartidor_codigo srep, g.total, g.total_pagado, g.factura_numero, g.nombre_cliente
      from (select distinct btrim(e ->> ''vt'') vt, (e ->> ''vn'')::bigint vn from jsonb_array_elements(p_lineas) e where e ->> ''rt'' = ''SUELTO'') j
      join reparto_cobro_suelto s on s.venta_tienda_codigo = j.vt and s.venta_numero = j.vn and s.liquidacion_id is null
      join reparto_gw_venta g on g.venta_tienda_codigo = s.venta_tienda_codigo and g.venta_numero = s.venta_numero
       for update of s
  loop
    v_imp := round(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 2);
    if x.medio = ''tarjeta'' then v_tar := v_tar + v_imp; else v_esp := v_esp + v_imp; end if; v_n := v_n + 1;
    v_repartidor := coalesce(v_repartidor, x.srep);
    update reparto_cobro_suelto set liquidacion_id = v_id, liquidado_en = v_en where id = x.sid;
    v_lin := v_lin || jsonb_build_object(''rt'', ''SUELTO'', ''rn'', 0, ''vt'', x.vt, ''vn'', x.vn, ''factura'', x.factura_numero, ''cliente'', x.nombre_cliente, ''importe'', v_imp, ''medio'', x.medio);
  end loop;

  for x in
    select l.tienda_terminal_codigo rt');
    if position('reparto_cobro_suelto' in d) = 0 then raise exception 'fn_app_rep_liquidar: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  -- Deshacer liquidación: las de fuera de reparto vuelven a estar sin liquidar.
  d := pg_get_functiondef('fn_app_rep_liquidacion_anular(uuid,bigint)'::regprocedure);
  if position('reparto_cobro_suelto' in d) = 0 then
    d := replace(d, '  get diagnostics v_n = row_count;', '  get diagnostics v_n = row_count;
  update reparto_cobro_suelto set liquidacion_id = null, liquidado_en = null where liquidacion_id = p_id;
  v_n := v_n + (select count(*) from jsonb_array_elements(coalesce((select lineas from reparto_liquidacion where id = p_id), ''[]'')) e where e ->> ''rt'' = ''SUELTO'');');
    if position('reparto_cobro_suelto' in d) = 0 then raise exception 'fn_app_rep_liquidacion_anular: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;
