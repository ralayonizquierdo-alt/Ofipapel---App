-- El Fotógrafo solo busca foto de un artículo NUEVO cuando ya está dado de alta (tiene código)
-- y está marcado para la web. Antes empezaba al entrar el pedido y buscaba fotos de artículos
-- que luego no iban a la web (orden de gerencia, 16/12/2026).
-- No se descarta nada: lo que no cumple ESPERA, y entra solo el día que se marque para la web.
-- Los añadidos a mano («Añadir artículo nuevo») y las fotos a sustituir siguen como estaban.

create or replace function public.fn_fotografo_le_toca(f public.foto_articulo_nuevo)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select f.tipo <> 'nuevo' or f.origen = 'manual'
      or (nullif(f.articulo_codigo, '') is not null and exists (
            select 1 from articulo a
              left join web_articulo w on w.articulo_codigo = a.codigo_interno
             where a.codigo_interno = f.articulo_codigo and a.fecha_baja is null
               and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))))
$function$;
revoke all on function public.fn_fotografo_le_toca(public.foto_articulo_nuevo) from public, anon, authenticated;

-- Lo que está esperando (para enseñarlo aparte en la pantalla).
create or replace function public.fn_fotografo_en_espera()
 returns table(id bigint, motivo text)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  return query
  select f.id, case when nullif(f.articulo_codigo, '') is null then 'Sin dar de alta todavía' else 'No está marcado para la web' end
    from foto_articulo_nuevo f
   where f.tipo = 'nuevo' and f.estado = 'sin_foto' and not fn_fotografo_le_toca(f);
end $function$;
revoke all on function public.fn_fotografo_en_espera() from public, anon;
grant execute on function public.fn_fotografo_en_espera() to authenticated;

create or replace function public.fn_fotografo_hay_trabajo()
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select exists (select 1 from agente where codigo = 'fotografo' and activo)
     and exists (
    select 1 from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_disponible()))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and not (f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null)
       and fn_fotografo_le_toca(f))
$function$;

create or replace function public.fn_fotografo_tomar(p_limite integer default 6, p_con_google boolean default true)
 returns table(id bigint, tipo text, fase text, eans text[], marca text, descripcion text, referencia text, foto_actual_url text, articulo_codigo text, buscar_como text)
 language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  -- Parado: no reservo nada.
  if auth.uid() is null and not exists (select 1 from agente a where a.codigo = 'fotografo' and a.activo) then return; end if;

  update foto_articulo_nuevo f set icecat_buscado_en = now(), google_buscado_en = now(),
         aviso = 'Foto de galería: buscarla a mano con los enlaces.', actualizado_en = now()
   where f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null and f.estado = 'sin_foto' and f.google_buscado_en is null;

  return query
  with t as (
    select f.id from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (p_con_google and f.google_buscado_en is null))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and fn_fotografo_le_toca(f)
     order by (f.buscar_como is not null and f.google_buscado_en is null) desc, (f.tipo = 'nuevo') desc, f.id
     limit least(greatest(coalesce(p_limite, 6), 1), 25)
     for update skip locked),
  u as (update foto_articulo_nuevo f set tomada_en = now() from t where f.id = t.id returning f.*)
  select u.id, u.tipo, case when u.icecat_buscado_en is null then 'icecat' else 'google' end,
         case when u.tipo = 'nuevo' then array_remove(array[u.ean], null)
              else (select array_agg(distinct e) from (
                      select a.codigo_barras_principal e from articulo a where a.codigo_interno = u.articulo_codigo
                      union select b.codigo_barras from articulo_codigo_barras b where b.articulo_codigo = u.articulo_codigo) z
                    where e ~ '^\d{12,14}$' and e !~ '^84000') end,
         u.marca, u.descripcion, u.referencia, u.foto_actual_url, u.articulo_codigo, u.buscar_como
    from u order by u.id;
end $function$;
