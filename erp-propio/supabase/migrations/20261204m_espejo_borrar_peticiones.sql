-- Peticiones de clientes (Rober, 4/12/2026: «no son las mismas que aparecen en GeminisWin»): una petición borrada en
-- GeminisWin se quedaba para siempre en la copia (gw_peticion). El espejo (espejo_geminiswin.py, RECONCILIAR) manda
-- ahora las claves de PETICION que ya no están en el fichero, y aquí se borran (con su seguimiento).
create or replace function public.fn_espejo_gw_borrar(p_tabla text, p_claves jsonb, p_equipo text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare n int := 0;
begin
  if jsonb_typeof(p_claves) <> 'array' then raise exception 'borrar: se esperaba una lista de claves.'; end if;
  if jsonb_array_length(p_claves) > 20000 then raise exception 'borrar: demasiadas claves en un envío (máx. 20.000).'; end if;
  perform set_config('puente_gw.ingesta', '1', true);
  if upper(p_tabla) = 'PEDIDLIN' then
    -- clave: IDOFICINA|NUMERO|LINEA|COD_INTERN
    delete from gw_pedido_proveedor_linea l
     using (select split_part(c, '|', 1) ofi, nullif(split_part(c, '|', 2), '')::numeric::bigint num,
                   nullif(split_part(c, '|', 3), '')::numeric::int lin, split_part(c, '|', 4) art
              from jsonb_array_elements_text(p_claves) c) x
     where l.oficina = x.ofi and l.numero = x.num and l.linea = x.lin and l.articulo_codigo = x.art;
    get diagnostics n = row_count;
    delete from carga_dbf where tabla = 'PEDIDLIN' and clave in (select jsonb_array_elements_text(p_claves));
    return jsonb_build_object('ok', true, 'tabla', 'PEDIDLIN', 'claves', jsonb_array_length(p_claves), 'borradas', n);
  end if;
  if upper(p_tabla) = 'PETICION' then
    -- clave: IDOFICINA|NUMERO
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
