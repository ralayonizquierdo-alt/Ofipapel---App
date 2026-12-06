-- Orden de la cola de fotos del espejo (Rober, 6/12/2026: «sí, investiga» los artículos publicados sin foto).
--
-- El espejo manda como mucho N fotos por pasada y recorre la lista en el orden que le da esta función. Iba por
-- código, así que tras cambiar el encuadre (que vuelve a mandar las 10.000) un artículo SIN foto en la web o con una
-- foto recién puesta por el Fotógrafo podía esperar 10 horas detrás de fotos que ya se ven bien. Ahora va primero:
--   1. lo que en la web no tiene foto todavía;
--   2. lo que el Fotógrafo ha dejado en la carpeta en los últimos 7 días;
--   3. el resto, por código.
-- Solo cambia el orden: la lista y lo que devuelve cada artículo son los mismos.

create or replace function public.fn_espejo_gw_fotos_pendientes()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'c', a.codigo_interno, 'n', nullif(c.datos->>'IMAGEN', ''), 'h', a.imagen_huella, 'g', a.imagenes_gw_huella))
         order by (a.imagen_url is not null),
                  not exists (select 1 from foto_articulo_nuevo f
                               where f.articulo_codigo = a.codigo_interno and f.estado = 'escrita'
                                 and f.escrita_en > now() - interval '7 days'),
                  a.codigo_interno), '[]'::jsonb)
  from articulo a
  left join carga_dbf c on c.tabla = 'ARTICULO' and c.clave = a.codigo_interno
  where a.web_publicado and coalesce(a.activo, true) and not coalesce(a.web_sin_imagen, false)
    and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
$function$;
