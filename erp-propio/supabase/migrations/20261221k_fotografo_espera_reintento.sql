-- Fotógrafo: artículos nuevos «en espera de alta» cuyo intento de Google falló (caso STABILO BOSS 70/46).
-- 1) El aviso ya no dice «se vuelve a probar solo» si el artículo está en espera (sin código o sin marcar para la web):
--    dice que se buscará cuando esté dado de alta.
-- 2) Al emparejarse con su artículo, si no tiene foto y Google había fallado, los intentos vuelven a cero,
--    se quita el aviso viejo y se lanza el Fotógrafo.
-- 3) El emparejado cada 10 min ya no depende de que haya alguna foto «aprobada»: también mira las que
--    siguen sin foto, y lanza el Fotógrafo si hay trabajo (así los reintentos no esperan a la noche).

create or replace function public.fn_fotografo_google_fallo(p_id bigint, p_error text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is not null then raise exception 'Solo el propio Fotógrafo.'; end if;
  update foto_articulo_nuevo f set
    google_fallos = google_fallos + 1,
    google_buscado_en = case when google_fallos + 1 >= 3 and fn_fotografo_le_toca(f) then now() else null end,
    icecat_buscado_en = coalesce(icecat_buscado_en, now()),
    aviso = case when not fn_fotografo_le_toca(f)
                 then 'Google no contestó. La vuelvo a buscar cuando el artículo esté dado de alta y marcado para la web.'
                 when google_fallos + 1 >= 3
                 then left('Google no contestó en 3 intentos (' || coalesce(p_error, 'error') || '). Buscarla a mano con los enlaces.', 300)
                 else left('Google no contestó (intento ' || (google_fallos + 1) || ' de 3): se vuelve a probar solo.', 300) end,
    actualizado_en = now()
   where id = p_id and foto_ruta is null;
end $function$;

create or replace function public.fn_fotografo_emparejar(p_id bigint default null::bigint)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare f record; b jsonb; v_foto text; n int := 0;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  for f in select * from foto_articulo_nuevo
            where articulo_codigo is null and estado in ('sin_foto', 'revisar', 'aprobada') and (p_id is null or id = p_id)
  loop
    b := fn_fotografo_buscar_articulo(f.proveedor_codigo, f.referencia, f.ean);
    if b ? 'varios' then
      update foto_articulo_nuevo set aviso = 'Hay varios artículos con esta referencia: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(b -> 'varios') x) || '. Elige el bueno.',
             actualizado_en = now()
       where id = f.id and aviso is distinct from 'Hay varios artículos con esta referencia: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(b -> 'varios') x) || '. Elige el bueno.';
      continue;
    end if;
    continue when b ->> 'codigo' is null;
    select imagen_url into v_foto from articulo where codigo_interno = b ->> 'codigo';
    update foto_articulo_nuevo set
      articulo_codigo = b ->> 'codigo', emparejada_como = b ->> 'como', emparejada_en = now(), aviso = null,
      estado = case when v_foto is not null then 'ya_tenia' when estado = 'aprobada' then 'emparejada' else estado end,
      -- Ya tiene código: si Google había fallado mientras esperaba, empieza de cero.
      google_buscado_en = case when foto_ruta is null and google_fallos > 0 then null else google_buscado_en end,
      google_fallos = case when foto_ruta is null then 0 else google_fallos end,
      actualizado_en = now()
     where id = f.id;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- Filas ya en espera con el aviso viejo.
update foto_articulo_nuevo f set aviso = 'Google no contestó. La vuelvo a buscar cuando el artículo esté dado de alta y marcado para la web.', actualizado_en = now()
 where f.tipo = 'nuevo' and f.estado = 'sin_foto' and f.foto_ruta is null and f.google_fallos > 0 and not fn_fotografo_le_toca(f);

select cron.unschedule('erp_fotografo_emparejar');
select cron.schedule('erp_fotografo_emparejar', '7-59/10 * * * *', $$
  select public.fn_fotografo_emparejar() where exists (
    select 1 from public.foto_articulo_nuevo where articulo_codigo is null and estado in ('sin_foto', 'revisar', 'aprobada'));
  select public.fn_fotografo_lanzar();
$$);
