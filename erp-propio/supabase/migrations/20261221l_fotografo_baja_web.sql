-- Fotógrafo: un artículo con la «fecha de baja web» de GeminisWin ya pasada no debe estar en ninguna web,
-- así que tampoco es trabajo del Fotógrafo (caso 150178, pluma Faber-Castell: baja web 11/11/2026).
-- La regla vale ahora también para las fotos a sustituir, y «en espera» cubre todo lo que no sale en «Pendientes».
create or replace function public.fn_fotografo_le_toca(f foto_articulo_nuevo)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select (f.tipo = 'nuevo' and f.origen = 'manual')
      or (nullif(f.articulo_codigo, '') is not null and exists (
            select 1 from articulo a
              left join web_articulo w on w.articulo_codigo = a.codigo_interno
             where a.codigo_interno = f.articulo_codigo and a.fecha_baja is null
               and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
               and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))))
$function$;

create or replace function public.fn_fotografo_en_espera()
 returns table(id bigint, motivo text) language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  return query
  select f.id, case when nullif(f.articulo_codigo, '') is null then 'Sin dar de alta todavía'
                    when a.fecha_baja is not null then 'El artículo está de baja'
                    when a.web_fecha_baja <= current_date then 'Está de baja en la web'
                    else 'No está marcado para la web' end
    from foto_articulo_nuevo f left join articulo a on a.codigo_interno = f.articulo_codigo
   where f.estado in ('sin_foto', 'revisar', 'descartada') and not fn_fotografo_le_toca(f)
     -- Una foto subida a mano y pendiente de aprobar sí se enseña: alguien la puso a propósito.
     and not (f.estado = 'revisar' and f.foto_fuente = 'manual');
end $function$;
