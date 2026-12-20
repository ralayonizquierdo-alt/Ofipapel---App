-- «Actualizar desde GeminisWin» (20261221h): al releer una factura o un albarán, el espejo manda las líneas que el ERP
-- tiene y ya no están en GeminisWin (una línea quitada al corregir la factura), para que no salgan en el PDF.
-- Se añade VENTDETA a fn_espejo_gw_borrar; el resto queda igual.
create or replace function public.fn_espejo_gw_borrar(p_tabla text, p_claves jsonb, p_equipo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int := 0;
begin
  if jsonb_typeof(p_claves) <> 'array' then raise exception 'borrar: se esperaba una lista de claves.'; end if;
  if jsonb_array_length(p_claves) > 20000 then raise exception 'borrar: demasiadas claves en un envío (máx. 20.000).'; end if;
  perform set_config('puente_gw.ingesta', '1', true);
  if upper(p_tabla) = 'VENTDETA' then
    if jsonb_array_length(p_claves) > 500 then raise exception 'borrar VENTDETA: solo líneas de un documento (máx. 500).'; end if;
    delete from gw_venta_linea l
     using (select split_part(c, '|', 1) ofi, nullif(split_part(c, '|', 2), '')::numeric::bigint num,
                   nullif(split_part(c, '|', 3), '')::numeric::bigint lin
              from jsonb_array_elements_text(p_claves) c) x
     where l.oficina = x.ofi and l.id_venta = x.num and l.linea = x.lin;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'VENTDETA' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'VENTDETA', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PEDIDLIN' then
    delete from gw_pedido_proveedor_linea l
     using (select split_part(c, '|', 1) ofi, nullif(split_part(c, '|', 2), '')::numeric::bigint num,
                   nullif(split_part(c, '|', 3), '')::numeric::int lin, split_part(c, '|', 4) art
              from jsonb_array_elements_text(p_claves) c) x
     where l.oficina = x.ofi and l.numero = x.num and l.linea = x.lin and l.articulo_codigo = x.art;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PEDIDLIN' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PEDIDLIN', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PEDIDCAB' then
    create temp table if not exists _ped_borrar (ofi text, num bigint) on commit drop;
    insert into _ped_borrar
      select split_part(c, '|', 1), nullif(split_part(c, '|', 2), '')::numeric::bigint from jsonb_array_elements_text(p_claves) c;
    delete from gw_pedido_proveedor_linea l using _ped_borrar x where l.oficina = x.ofi and l.numero = x.num;
    delete from gw_pedido_proveedor p using _ped_borrar x where p.oficina = x.ofi and p.numero = x.num;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PEDIDCAB' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PEDIDCAB', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PEDIDETA' then
    delete from gw_pedido_cliente_linea l
     using (select split_part(c, '|', 1) ofi, nullif(split_part(c, '|', 2), '')::numeric::bigint num,
                   nullif(split_part(c, '|', 3), '')::numeric::int lin
              from jsonb_array_elements_text(p_claves) c) x
     where l.oficina = x.ofi and l.id_pedido = x.num and l.linea = x.lin;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PEDIDETA' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PEDIDETA', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PEDIDOS' then
    create temp table if not exists _pcli_borrar (ofi text, num bigint) on commit drop;
    insert into _pcli_borrar
      select split_part(c, '|', 1), nullif(split_part(c, '|', 2), '')::numeric::bigint from jsonb_array_elements_text(p_claves) c;
    delete from gw_pedido_cliente_linea l using _pcli_borrar x where l.oficina = x.ofi and l.id_pedido = x.num;
    delete from gw_pedido_cliente p using _pcli_borrar x where p.oficina = x.ofi and p.id_pedido = x.num;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PEDIDOS' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PEDIDOS', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PETICION' then
    create temp table if not exists _pet_borrar (ofi text, num bigint) on commit drop;
    insert into _pet_borrar
      select split_part(c, '|', 1), nullif(split_part(c, '|', 2), '')::numeric::bigint from jsonb_array_elements_text(p_claves) c;
    delete from gw_peticion_seguimiento s using _pet_borrar x where s.oficina = x.ofi and s.numero = x.num;
    delete from gw_peticion p using _pet_borrar x where p.oficina = x.ofi and p.numero = x.num;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PETICION' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PETICION', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  return jsonb_build_object('ok', true, 'tabla', p_tabla, 'claves', jsonb_array_length(p_claves), 'borradas', 0, 'ignorada', true);
end $function$;
