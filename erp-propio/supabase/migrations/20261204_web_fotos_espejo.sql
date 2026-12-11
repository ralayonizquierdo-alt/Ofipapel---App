-- Web nueva: fotos de GeminisWin (4/12/2026). Las imágenes están en una carpeta de red del servidor; el espejo
-- (espejo_geminiswin.py, PC de Mónica) las lee SOLO LECTURA y las manda a la función espejo-gw-ingesta, que las
-- guarda en el bucket público «web» (gw/<código>.<ext>) y apunta la dirección en articulo.imagen_url.
--  · Solo artículos publicados en la web (web_publicado, activos, sin baja web, sin «web sin imagen»).
--  · articulo.imagen_huella = SHA-1 del fichero: el espejo solo vuelve a mandar una foto si cambia.
--  · Una foto subida a mano en ERP → Web → Catálogo web (web_articulo.imagen_principal) manda sobre esta:
--    el espejo nunca escribe en web_articulo.
alter table public.articulo add column if not exists imagen_huella text;
comment on column public.articulo.imagen_huella is 'Web nueva: SHA-1 de la foto de GeminisWin subida a Storage (la pone el espejo).';

-- Lista para el espejo: artículos publicados con el nombre de foto de GeminisWin (campo IMAGEN) y la huella actual.
create or replace function public.fn_espejo_gw_fotos_pendientes()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'c', a.codigo_interno,
           'n', nullif(c.datos->>'IMAGEN', ''),
           'h', a.imagen_huella)) order by a.codigo_interno), '[]'::jsonb)
  from articulo a
  left join carga_dbf c on c.tabla = 'ARTICULO' and c.clave = a.codigo_interno
  where a.web_publicado and coalesce(a.activo, true) and not coalesce(a.web_sin_imagen, false)
    and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
$$;

-- La función de ingesta, tras subir el fichero, apunta su dirección pública y su huella.
create or replace function public.fn_espejo_gw_foto_guardada(p_codigo text, p_url text, p_huella text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/web/gw/' or p_huella !~ '^[0-9a-f]{40}$' then
    raise exception 'Foto no válida';
  end if;
  update articulo set imagen_url = p_url, imagen_huella = p_huella
   where codigo_interno = p_codigo and web_publicado
     and (imagen_huella is distinct from p_huella or imagen_url is distinct from p_url);
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.fn_espejo_gw_fotos_pendientes() from public, anon, authenticated;
revoke all on function public.fn_espejo_gw_foto_guardada(text, text, text) from public, anon, authenticated;
grant execute on function public.fn_espejo_gw_fotos_pendientes() to service_role;
grant execute on function public.fn_espejo_gw_foto_guardada(text, text, text) to service_role;
