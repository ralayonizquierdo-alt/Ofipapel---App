-- Compras cuenta SOLO el stock del almacén 04 (OFIPAPEL). Orden de Rober, 10/12/2026:
-- «siempre los stocks se calculan SOLO DE OFIPAPEL». Solo la web suma 01+02+04 (no se toca aquí).
-- Antes se sumaban todos los almacenes: 01 Aliz-1 tapaba 565 artículos bajo mínimo
-- (p. ej. 23621 fundas plastificar Fellowes, 46135 fundas multitaladro Esselte).
-- Reescribe el cuerpo de cada función cambiando solo la consulta de stock; falla si el
-- patrón no está (para no dejar una función a medias sin enterarnos).
do $$
declare
  r record; def text; nuevo text;
  cambios constant jsonb := jsonb_build_array(
    jsonb_build_array('fn_compras_semanal_propuesta', 'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_semanal_lineas',    'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_calcular_minimos',  'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_campana_propuesta', 'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_propuesta_pedidos', 'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_raros',             'from articulo_almacen_stock s(\s+)group by 1', 'from articulo_almacen_stock s where s.almacen_codigo = ''04''\1group by 1'),
    jsonb_build_array('fn_compras_gestor_proveedor',  'from articulo_almacen_stock s(\s+)where s\.articulo_codigo in', 'from articulo_almacen_stock s\1where s.almacen_codigo = ''04'' and s.articulo_codigo in'),
    jsonb_build_array('fn_peticiones_por_proveedor',  'from articulo_almacen_stock(\s+)where articulo_codigo in', 'from articulo_almacen_stock\1where almacen_codigo = ''04'' and articulo_codigo in'),
    jsonb_build_array('fn_panel_control',             'from articulo_almacen_stock s join articulo a on a\.codigo_interno = s\.articulo_codigo(\s+)where coalesce', 'from articulo_almacen_stock s join articulo a on a.codigo_interno = s.articulo_codigo\1where s.almacen_codigo = ''04'' and coalesce')
  );
  c jsonb;
begin
  for c in select * from jsonb_array_elements(cambios) loop
    for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = c->>0 loop
      def := pg_get_functiondef(r.oid);
      if def ~ 'almacen_codigo = ''04''' then continue; end if;  -- ya aplicado
      nuevo := regexp_replace(def, c->>1, c->>2, 'g');
      if nuevo = def then raise exception 'Patrón de stock no encontrado en %', c->>0; end if;
      execute nuevo;
    end loop;
  end loop;
end $$;
