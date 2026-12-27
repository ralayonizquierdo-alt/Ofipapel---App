-- fn_espejo_gw_fotos_pendientes (la llama el PC del puente en cada pasada de fotos) tardaba 3,7 s de media porque
-- llamaba a fn_articulo_en_catalogo una vez por artículo. Ahora los artículos de los catálogos se sacan una sola vez.
-- Misma lista y mismo orden. Los permisos no cambian (solo service_role).
create or replace function public.fn_espejo_gw_fotos_pendientes()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with fam as materialized (
    select distinct f.fam || '%' as patron
      from catalogo_impreso c, unnest(fn_catalogo_familias(c.familia_codigo)) as f(fam)
     where c.tipo = 'familia' and f.fam is not null
  ), en_catalogo as materialized (
    select articulo_codigo as codigo from catalogo_impreso_linea where articulo_codigo is not null
    union
    select x.codigo_interno from fam join articulo x on x.familia_codigo like fam.patron
  ), recientes as materialized (
    select distinct articulo_codigo as codigo from foto_articulo_nuevo
     where estado = 'escrita' and escrita_en > now() - interval '7 days' and articulo_codigo is not null
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'c', a.codigo_interno, 'n', nullif(c.datos->>'IMAGEN', ''), 'h', a.imagen_huella, 'g', a.imagenes_gw_huella))
         order by (a.imagen_url is not null),
                  a.codigo_interno not in (select codigo from recientes),
                  a.codigo_interno), '[]'::jsonb)
  from articulo a
  left join carga_dbf c on c.tabla = 'ARTICULO' and c.clave = a.codigo_interno
  where coalesce(a.activo, true)
    and ( (a.web_publicado and not coalesce(a.web_sin_imagen, false)
           and (a.web_fecha_baja is null or a.web_fecha_baja > current_date))
       or a.codigo_interno in (select codigo from en_catalogo) )
$function$;
