-- Fotos de GeminisWin: GALERÍA (4/12/2026). Los artículos con varias fotos las tienen en subcarpetas de
-- \\Server-ofipapel\e\Imagenes. El espejo (espejo_geminiswin.py) sube la principal como hasta ahora
-- (gw/<código>.<ext>, articulo.imagen_url) y las demás a gw/<código>/<n>.<ext>; aquí se guarda la lista.
-- La web las enseña detrás de la principal. Las fotos que se pongan a mano en el ERP (web_articulo.imagenes)
-- mandan sobre las de GeminisWin.

alter table public.articulo add column if not exists imagenes_gw jsonb;
alter table public.articulo add column if not exists imagenes_gw_huella text;
comment on column public.articulo.imagenes_gw is 'Fotos extra del artículo sacadas de GeminisWin (subcarpetas), lista de URLs del bucket web. La rellena el espejo.';
comment on column public.articulo.imagenes_gw_huella is 'Huella SHA-1 del conjunto de fotos extra ya subido (el espejo no las vuelve a mandar si no cambian).';

-- Lista para el espejo: añade «g» (huella de la galería ya subida).
create or replace function public.fn_espejo_gw_fotos_pendientes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'c', a.codigo_interno, 'n', nullif(c.datos->>'IMAGEN', ''), 'h', a.imagen_huella, 'g', a.imagenes_gw_huella))
         order by a.codigo_interno), '[]'::jsonb)
  from articulo a
  left join carga_dbf c on c.tabla = 'ARTICULO' and c.clave = a.codigo_interno
  where a.web_publicado and coalesce(a.activo, true) and not coalesce(a.web_sin_imagen, false)
    and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
$$;

create or replace function public.fn_espejo_gw_galeria_guardada(p_codigo text, p_urls jsonb, p_huella text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_huella !~ '^[0-9a-f]{40}$' or jsonb_typeof(p_urls) <> 'array' or jsonb_array_length(p_urls) > 12 then
    raise exception 'Galería mal formada';
  end if;
  if exists (select 1 from jsonb_array_elements_text(p_urls) u
             where u !~ ('^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/web/gw/' || regexp_replace(p_codigo, '[^A-Za-z0-9_-]', '_', 'g') || '/[0-9]+\.(jpg|png|webp|gif)(\?v=[0-9a-f]+)?$')) then
    raise exception 'Dirección de foto no válida';
  end if;
  update articulo set imagenes_gw = case when jsonb_array_length(p_urls) = 0 then null else p_urls end,
                      imagenes_gw_huella = p_huella
   where codigo_interno = p_codigo and web_publicado
     and imagenes_gw_huella is distinct from p_huella;
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.fn_espejo_gw_galeria_guardada(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.fn_espejo_gw_galeria_guardada(text, jsonb, text) to service_role;
revoke all on function public.fn_espejo_gw_fotos_pendientes() from public, anon, authenticated;
grant execute on function public.fn_espejo_gw_fotos_pendientes() to service_role;

-- Vista pública: imagenes = las puestas a mano en el ERP o, si no hay, las de GeminisWin.
do $$
declare d text; viejo text := 'ELSE COALESCE(w.imagenes, ''[]''::jsonb)';
begin
  d := pg_get_viewdef('public.v_web_articulo_publico'::regclass);
  if position(viejo in d) = 0 then raise exception 'v_web_articulo_publico ha cambiado: revisar a mano'; end if;
  d := replace(d, viejo, 'ELSE COALESCE(NULLIF(w.imagenes, ''[]''::jsonb), a.imagenes_gw, ''[]''::jsonb)');
  execute 'create or replace view public.v_web_articulo_publico with (security_invoker = true) as ' || d;
end $$;
