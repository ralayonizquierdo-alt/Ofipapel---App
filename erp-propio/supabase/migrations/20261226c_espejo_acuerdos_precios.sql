-- Acuerdos de precios de GeminisWin al espejo (Rober, 26/12/2026; notas 855, 858, 860 y 861).
-- MODPREC (cabecera, clave CODIGO) y MODPREDE (líneas, clave CODIGO|ID|COD_INTERN) se copian a tablas espejo propias
-- (gw_modificacion_precio*), separadas de modificacion_precio (la del ERP, que tiene su propio acuerdo y claves ajenas
-- a articulo): así la copia nunca pisa lo del ERP ni rechaza líneas de artículos dados de baja.
-- La carga SOLO guarda los acuerdos: no toca PVP de artículos ni cliente_articulo_precio.

create table if not exists public.gw_modificacion_precio (
  codigo text primary key,
  fecha date,
  hora text,
  concepto text,
  observaciones text,
  actualizado boolean not null default false,
  actualizar_articulos boolean not null default false,
  tipo_act_articulos smallint,
  actualizar_clientes boolean not null default false,
  tipo_act_clientes smallint,          -- TIPACTCLI: 1 solo coincidentes · 2 coincidentes y nuevos · 3 eliminar viejos y añadir (deducido de la pantalla)
  cliente_tarifa text,                 -- ACTCLITAR
  cliente_tipo_tarifa smallint,        -- CLITIPTAR: según tarifa del cliente o tarifa fija (deducido)
  son_precios_oferta boolean not null default false,
  es_pacto_tarifas boolean not null default false,
  oficina_pedido text,
  id_pedido bigint,
  fecha_desde date,
  fecha_hasta date,
  notificar boolean not null default false,
  notificar_coste_puro boolean not null default false,
  notificar_coste_neto boolean not null default false,
  notificar_coste_bruto boolean not null default false,
  notificar_coste_liquido boolean not null default false,
  notificar_liquido_medio boolean not null default false,
  notificar_ultimo_coste boolean not null default false,
  margen_tolerancia numeric,
  margen_es_porcentaje boolean not null default false,
  email text,
  modificado_en timestamptz,
  copiado_en timestamptz not null default now()
);
comment on table public.gw_modificacion_precio is 'Espejo de MODPREC (GeminisWin, Almacén → Modificación de precios): acuerdos de precios. Solo lectura; lo llena el espejo.';

create table if not exists public.gw_modificacion_precio_linea (
  codigo text not null,
  id bigint not null,
  articulo_codigo text not null,
  descripcion text,
  codigo_compra text,
  coste_neto numeric, coste_puro numeric, coste_bruto numeric, precio_medio_compra numeric, precio_liquido numeric,
  coste_pvp_0 numeric,
  pvp numeric, inc_pvp numeric,
  pvp_0 numeric, pvp_1 numeric, pvp_2 numeric, pvp_3 numeric, pvp_4 numeric, pvp_5 numeric, pvp_6 numeric,
  inc_pvp_0 numeric, inc_pvp_1 numeric, inc_pvp_2 numeric, inc_pvp_3 numeric, inc_pvp_4 numeric, inc_pvp_5 numeric, inc_pvp_6 numeric,
  dto_max_cliente numeric,
  cantidad numeric,
  modificado_en timestamptz,
  aplicado_en timestamptz,
  copiado_en timestamptz not null default now(),
  primary key (codigo, id, articulo_codigo)
);
create index if not exists gw_modificacion_precio_linea_art on public.gw_modificacion_precio_linea (articulo_codigo);
comment on table public.gw_modificacion_precio_linea is 'Espejo de MODPREDE: artículos de cada acuerdo de precios, con los costes y las 7 tarifas del momento del acuerdo.';

do $$
declare t text;
begin
  foreach t in array array['gw_modificacion_precio', 'gw_modificacion_precio_linea'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_lee', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select fn_puede_alguno(''{/ventas,/articulos,/compras,/listados}''::text[])) or (select fn_es_administrador()))', t || '_lee', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop trigger if exists %I on public.%I', 'trg_auditoria_' || t, t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
  end loop;
end $$;

create or replace function public.fn_carga_gw_gw_modificacion_precio()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int;
begin
  with s as (
    select distinct on (clave) datos d from carga_dbf
     where tabla = 'MODPREC' and public.gw_reciente(cargado_en) and gw_t(datos, 'CODIGO') is not null
     order by clave, cargado_en desc
  ), u as (
    insert into gw_modificacion_precio (codigo, fecha, hora, concepto, observaciones, actualizado, actualizar_articulos, tipo_act_articulos,
      actualizar_clientes, tipo_act_clientes, cliente_tarifa, cliente_tipo_tarifa, son_precios_oferta, es_pacto_tarifas, oficina_pedido,
      id_pedido, fecha_desde, fecha_hasta, notificar, notificar_coste_puro, notificar_coste_neto, notificar_coste_bruto,
      notificar_coste_liquido, notificar_liquido_medio, notificar_ultimo_coste, margen_tolerancia, margen_es_porcentaje, email,
      modificado_en, copiado_en)
    select gw_t(d, 'CODIGO'), gw_d(d, 'FECHA'), gw_t(d, 'HORA'), gw_t(d, 'CONCEPTO'), gw_t(d, 'OBSERV'), gw_b(d, 'ACTUALIZ'),
      gw_b(d, 'ACTART'), gw_n(d, 'TIPACTART')::smallint, gw_b(d, 'ACTCLI'), gw_n(d, 'TIPACTCLI')::smallint, gw_t(d, 'ACTCLITAR'),
      gw_n(d, 'CLITIPTAR')::smallint, gw_b(d, 'SONPVPOFER'), gw_b(d, 'ESPACTOTAR'), gw_t(d, 'IDOFICPED'), gw_n(d, 'IDPEDIDO')::bigint,
      gw_d(d, 'FECHA_OFD'), gw_d(d, 'FECHA_OFH'), gw_b(d, 'NOTIFICAR'), gw_b(d, 'VCOSTEPURO'), gw_b(d, 'VCOSTENETO'),
      gw_b(d, 'VCOSTEBRUT'), gw_b(d, 'VCOSTELIQ'), gw_b(d, 'VCOSTELIQM'), gw_b(d, 'VCOSTEULTP'), gw_n(d, 'COSTMGTOLE'),
      gw_b(d, 'COSTMGPORC'), gw_t(d, 'DIREMAIL'), gw_ts(d, 'ULTMOD'), now()
      from s
    on conflict (codigo) do update set fecha = excluded.fecha, hora = excluded.hora, concepto = excluded.concepto,
      observaciones = excluded.observaciones, actualizado = excluded.actualizado, actualizar_articulos = excluded.actualizar_articulos,
      tipo_act_articulos = excluded.tipo_act_articulos, actualizar_clientes = excluded.actualizar_clientes,
      tipo_act_clientes = excluded.tipo_act_clientes, cliente_tarifa = excluded.cliente_tarifa,
      cliente_tipo_tarifa = excluded.cliente_tipo_tarifa, son_precios_oferta = excluded.son_precios_oferta,
      es_pacto_tarifas = excluded.es_pacto_tarifas, oficina_pedido = excluded.oficina_pedido, id_pedido = excluded.id_pedido,
      fecha_desde = excluded.fecha_desde, fecha_hasta = excluded.fecha_hasta, notificar = excluded.notificar,
      notificar_coste_puro = excluded.notificar_coste_puro, notificar_coste_neto = excluded.notificar_coste_neto,
      notificar_coste_bruto = excluded.notificar_coste_bruto, notificar_coste_liquido = excluded.notificar_coste_liquido,
      notificar_liquido_medio = excluded.notificar_liquido_medio, notificar_ultimo_coste = excluded.notificar_ultimo_coste,
      margen_tolerancia = excluded.margen_tolerancia, margen_es_porcentaje = excluded.margen_es_porcentaje, email = excluded.email,
      modificado_en = excluded.modificado_en, copiado_en = now()
    returning 1)
  select count(*) into n from u;
  return jsonb_build_object('tabla', 'gw_modificacion_precio', 'filas', n);
end $$;

create or replace function public.fn_carga_gw_gw_modificacion_precio_linea()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int;
begin
  with s as (
    select distinct on (clave) datos d from carga_dbf
     where tabla = 'MODPREDE' and public.gw_reciente(cargado_en)
       and gw_t(datos, 'CODIGO') is not null and gw_t(datos, 'COD_INTERN') is not null
     order by clave, cargado_en desc
  ), k as (
    -- Una fila por clave de la tabla (en GeminisWin hay unas pocas repetidas: se queda la última).
    select distinct on (gw_t(d, 'CODIGO'), coalesce(gw_n(d, 'ID'), 0)::bigint, gw_t(d, 'COD_INTERN')) d from s
     order by gw_t(d, 'CODIGO'), coalesce(gw_n(d, 'ID'), 0)::bigint, gw_t(d, 'COD_INTERN'), gw_ts(d, 'ULTMOD') desc nulls last
  ), u as (
    insert into gw_modificacion_precio_linea (codigo, id, articulo_codigo, descripcion, codigo_compra, coste_neto, coste_puro, coste_bruto,
      precio_medio_compra, precio_liquido, coste_pvp_0, pvp, inc_pvp, pvp_0, pvp_1, pvp_2, pvp_3, pvp_4, pvp_5, pvp_6,
      inc_pvp_0, inc_pvp_1, inc_pvp_2, inc_pvp_3, inc_pvp_4, inc_pvp_5, inc_pvp_6, dto_max_cliente, cantidad, modificado_en,
      aplicado_en, copiado_en)
    select gw_t(d, 'CODIGO'), coalesce(gw_n(d, 'ID'), 0)::bigint, gw_t(d, 'COD_INTERN'), gw_t(d, 'DESCRIP'), gw_t(d, 'COD_COMPRA'),
      gw_n(d, 'COSTE_NETO'), gw_n(d, 'COSTE_PURO'), gw_n(d, 'COSTE_BRUT'), gw_n(d, 'PM_COMPRA'), gw_n(d, 'PRECIO_LIQ'),
      gw_n(d, 'COSTEPVP_0'), gw_n(d, 'PVP'), gw_n(d, 'INC_PVP'), gw_n(d, 'PVP_0'), gw_n(d, 'PVP_1'), gw_n(d, 'PVP_2'),
      gw_n(d, 'PVP_3'), gw_n(d, 'PVP_4'), gw_n(d, 'PVP_5'), gw_n(d, 'PVP_6'), gw_n(d, 'INC_PVP0'), gw_n(d, 'INC_PVP1'),
      gw_n(d, 'INC_PVP2'), gw_n(d, 'INC_PVP3'), gw_n(d, 'INC_PVP4'), gw_n(d, 'INC_PVP5'), gw_n(d, 'INC_PVP6'),
      gw_n(d, 'DTOMAXCLI'), gw_n(d, 'CANTIDAD'), gw_ts(d, 'ULTMOD'), gw_ts(d, 'F_MODPREC'), now()
      from k
    on conflict (codigo, id, articulo_codigo) do update set descripcion = excluded.descripcion, codigo_compra = excluded.codigo_compra,
      coste_neto = excluded.coste_neto, coste_puro = excluded.coste_puro, coste_bruto = excluded.coste_bruto,
      precio_medio_compra = excluded.precio_medio_compra, precio_liquido = excluded.precio_liquido, coste_pvp_0 = excluded.coste_pvp_0,
      pvp = excluded.pvp, inc_pvp = excluded.inc_pvp, pvp_0 = excluded.pvp_0, pvp_1 = excluded.pvp_1, pvp_2 = excluded.pvp_2,
      pvp_3 = excluded.pvp_3, pvp_4 = excluded.pvp_4, pvp_5 = excluded.pvp_5, pvp_6 = excluded.pvp_6, inc_pvp_0 = excluded.inc_pvp_0,
      inc_pvp_1 = excluded.inc_pvp_1, inc_pvp_2 = excluded.inc_pvp_2, inc_pvp_3 = excluded.inc_pvp_3, inc_pvp_4 = excluded.inc_pvp_4,
      inc_pvp_5 = excluded.inc_pvp_5, inc_pvp_6 = excluded.inc_pvp_6, dto_max_cliente = excluded.dto_max_cliente,
      cantidad = excluded.cantidad, modificado_en = excluded.modificado_en, aplicado_en = excluded.aplicado_en, copiado_en = now()
    returning 1)
  select count(*) into n from u;
  return jsonb_build_object('tabla', 'gw_modificacion_precio_linea', 'filas', n);
end $$;

revoke all on function public.fn_carga_gw_gw_modificacion_precio() from public, anon, authenticated;
revoke all on function public.fn_carga_gw_gw_modificacion_precio_linea() from public, anon, authenticated;

-- Admitir las dos tablas en el espejo (detrás de ARTICULO).
do $$
declare v_def text := pg_get_functiondef('public.fn_espejo_gw_tablas'::regproc);
        v_ancla text := '(39, ''FACTPROV'', array[''gw_factura_proveedor''])';
begin
  if v_def like '%MODPREC%' then return; end if;
  if position(v_ancla in v_def) = 0 then raise exception 'fn_espejo_gw_tablas: no encuentro FACTPROV; no se cambia nada.'; end if;
  execute replace(v_def, v_ancla, v_ancla || ',
         (40, ''MODPREC'', array[''gw_modificacion_precio'']), (41, ''MODPREDE'', array[''gw_modificacion_precio_linea''])');
end $$;

-- Borrados: el espejo manda las claves que ya no están en GeminisWin.
do $$
declare v_def text := pg_get_functiondef('public.fn_espejo_gw_borrar(text,jsonb,text)'::regprocedure);
        v_ancla text := '  return jsonb_build_object(''ok'', true, ''tabla'', p_tabla, ''claves'', jsonb_array_length(p_claves), ''borradas'', 0, ''ignorada'', true);';
begin
  if v_def like '%MODPREDE%' then return; end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_espejo_gw_borrar: no encuentro el final; no se cambia nada.';
  end if;
  execute replace(v_def, v_ancla, $b$  if upper(p_tabla) = 'MODPREDE' then
    delete from gw_modificacion_precio_linea l
     using (select split_part(c, '|', 1) cod, nullif(split_part(c, '|', 2), '')::numeric::bigint id, split_part(c, '|', 3) art
              from jsonb_array_elements_text(p_claves) c) x
     where l.codigo = x.cod and l.id = coalesce(x.id, 0) and l.articulo_codigo = x.art;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'MODPREDE' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'MODPREDE', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'MODPREC' then
    delete from gw_modificacion_precio_linea l where l.codigo in (select jsonb_array_elements_text(p_claves));
    delete from gw_modificacion_precio p where p.codigo in (select jsonb_array_elements_text(p_claves));
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'MODPREC' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'MODPREC', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
$b$ || v_ancla);
end $$;
