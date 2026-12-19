-- Fotos de GeminisWin también para los artículos de los catálogos (19/12/2026).
-- Antes el espejo solo pedía la foto de los artículos publicados en la web: un artículo del catálogo escolar que
-- no está en la web (o con la baja web pasada) se quedaba sin foto aunque GeminisWin la tuviera.
-- Ahora también se piden las de los artículos que salen en un catálogo (de temporada o de una familia).

create or replace function public.fn_articulo_en_catalogo(p_codigo text, p_familia text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from catalogo_impreso_linea l where l.articulo_codigo = p_codigo)
      or exists (select 1 from catalogo_impreso c
                  where c.tipo = 'familia' and c.familia_codigo is not null and c.familia_codigo <> ''
                    and p_familia like c.familia_codigo || '%')
$$;
revoke all on function public.fn_articulo_en_catalogo(text, text) from public, anon, authenticated;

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
  where coalesce(a.activo, true)
    and ( (a.web_publicado and not coalesce(a.web_sin_imagen, false)
           and (a.web_fecha_baja is null or a.web_fecha_baja > current_date))
       or fn_articulo_en_catalogo(a.codigo_interno, a.familia_codigo) )
$function$;

create or replace function public.fn_espejo_gw_foto_guardada(p_codigo text, p_url text, p_huella text)
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/web/gw/' or p_huella !~ '^[0-9a-f]{40}$' then
    raise exception 'Foto no válida';
  end if;
  update articulo set imagen_url = p_url, imagen_huella = p_huella
   where codigo_interno = p_codigo
     and (web_publicado or fn_articulo_en_catalogo(codigo_interno, familia_codigo))
     and (imagen_huella is distinct from p_huella or imagen_url is distinct from p_url);
  get diagnostics n = row_count;
  return n > 0;
end $function$;
