-- fn_acuerdo_precio_crear buscaba los artículos uno a uno (con ltrim sobre 143.000 artículos cada vez): con 523 líneas
-- se pasaba del tiempo máximo. Ahora busca todos de una vez.
create or replace function public.fn_acuerdo_precio_crear(p_concepto text, p_fecha_hasta date, p_tarifa text, p_lineas jsonb,
  p_costes_de text[] default null, p_clientes_de text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_cod text; v_no text[]; v_n int;
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if nullif(btrim(p_concepto), '') is null then raise exception 'Pon el nombre del acuerdo.'; end if;
  insert into acuerdo_precio_propio (concepto, fecha_hasta, cliente_tarifa, observaciones, creado_por)
  values (btrim(p_concepto), p_fecha_hasta, nullif(btrim(p_tarifa), ''),
          case when nullif(btrim(p_tarifa), '') is not null then 'PRECIOS EN T-' || btrim(p_tarifa) end, coalesce(fn_empleado_actual(), 'ERP'))
  returning codigo into v_cod;

  create temp table _l on commit drop as
  select distinct on (ltrim(btrim(e ->> 'codigo'), '0')) btrim(e ->> 'codigo') cod, ltrim(btrim(e ->> 'codigo'), '0') llave,
         nullif(e ->> 'precio', '')::numeric precio, null::text art
    from jsonb_array_elements(coalesce(p_lineas, '[]')) e
   where nullif(btrim(e ->> 'codigo'), '') is not null;
  -- Igual que en GeminisWin (con sus ceros) o igual quitando los ceros de delante.
  update _l set art = a.codigo_interno from articulo a where a.codigo_interno = _l.cod;
  update _l set art = m.codigo_interno
    from (select distinct on (ltrim(a.codigo_interno, '0 ,')) ltrim(a.codigo_interno, '0 ,') llave, a.codigo_interno
            from articulo a where ltrim(a.codigo_interno, '0 ,') in (select llave from _l where art is null)
           order by ltrim(a.codigo_interno, '0 ,'), a.fecha_baja is not null, a.codigo_interno) m
   where _l.art is null and m.llave = _l.llave;

  insert into acuerdo_precio_linea_extra (codigo, articulo_codigo, precio, coste_al_anadir, origen, creado_por)
  select v_cod, l.art, l.precio,
         coalesce((select gl.precio_liquido from gw_modificacion_precio_linea gl join gw_modificacion_precio m on m.codigo = gl.codigo
                    where gl.articulo_codigo = l.art and gl.codigo = any(coalesce(p_costes_de, '{}')) and gl.precio_liquido > 0
                    order by m.fecha desc limit 1), a.precio_liquidado),
         'Excel', coalesce(fn_empleado_actual(), 'ERP')
    from _l l join articulo a on a.codigo_interno = l.art
   where l.precio is not null
  on conflict (codigo, articulo_codigo) do update set precio = excluded.precio;
  get diagnostics v_n = row_count;
  select coalesce(array_agg(cod order by cod), '{}') into v_no from _l where art is null or precio is null;

  if p_clientes_de is not null then
    insert into acuerdo_precio_cliente (codigo, cliente_codigo, tipo_cliente_codigo, origen)
    select v_cod, cliente_codigo, tipo_cliente_codigo, 'manual' from acuerdo_precio_cliente where codigo = p_clientes_de
    on conflict do nothing;
  end if;
  return jsonb_build_object('codigo', v_cod, 'articulos', v_n, 'no_encontrados', to_jsonb(v_no));
end $$;
