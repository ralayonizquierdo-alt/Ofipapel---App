-- Fotógrafo: un fallo de Google (SerpApi 429 o tiempo agotado) ya no cuenta como «buscado».
-- Antes la foto quedaba marcada y no se volvía a intentar nunca (73 fotos el 7/12/2026).
-- Ahora: hasta 3 intentos, con 15 min entre ellos (lo que tarda en soltarse la fila tomada).
-- Al tercero se rinde y Virgilio avisa.

alter table public.foto_articulo_nuevo add column if not exists google_fallos integer not null default 0;

create or replace function public.fn_fotografo_google_fallo(p_id bigint, p_error text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is not null then raise exception 'Solo el propio Fotógrafo.'; end if;
  update foto_articulo_nuevo set
    google_fallos = google_fallos + 1,
    google_buscado_en = case when google_fallos + 1 >= 3 then now() else null end,
    icecat_buscado_en = coalesce(icecat_buscado_en, now()),
    aviso = case when google_fallos + 1 >= 3
                 then left('Google no contestó en 3 intentos (' || coalesce(p_error, 'error') || '). Buscarla a mano con los enlaces.', 300)
                 else left('Google no contestó (intento ' || (google_fallos + 1) || ' de 3): se vuelve a probar solo.', 300) end,
    actualizado_en = now()
    -- tomada_en se queda: la fila se suelta a los 15 min, que es la espera entre intentos.
   where id = p_id and foto_ruta is null;
end $function$;

revoke all on function public.fn_fotografo_google_fallo(bigint, text) from public, anon, authenticated;
grant execute on function public.fn_fotografo_google_fallo(bigint, text) to service_role;

-- Las que fallaron así antes de este arreglo: otra oportunidad (cuentan como primer intento).
update public.foto_articulo_nuevo
   set google_buscado_en = null, google_fallos = 1, aviso = null, tomada_en = null, actualizado_en = now()
 where estado = 'sin_foto' and foto_ruta is null and google_buscado_en is not null
   and aviso like 'Google no contestó%';

-- Virgilio: avisa cuando el Fotógrafo se rinde por Google.
create or replace function public.fn_virgilio_sistema_extra()
 returns table(problema text)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with ahora as (select now() at time zone 'Atlantic/Canary' as h),
  oficina as (select extract(isodow from h) <= 5 and h::time between '08:30' and '19:30' as si from ahora)
  select 'E-milio no lee el correo desde el ' || to_char(max(v.ultima_pasada) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') || '.'
    from correo_vigilancia v join agente a on a.codigo = 'correo_proveedores' and a.activo
  having coalesce(max(v.ultima_pasada), '-infinity') < now() - interval '40 minutes'
  union all
  select format('Hay %s correos del ERP sin salir (el más antiguo, «%s», del %s). %s', count(*), left(min(asunto), 60),
                to_char(min(creado_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), coalesce('Error: ' || left(max(error), 120), ''))
    from correo_pendiente where enviado_en is null and (intentos >= 3 or creado_en < now() - interval '30 minutes')
  having count(*) > 0
  union all
  select format('Hay %s documentos de proveedores sin copiar a la carpeta de red desde hace más de 2 h (¿tarea «Copiar tarifas del correo» del PC de Rober parada?).', count(*))
    from correo_proveedor_documento, oficina
   where oficina.si and nombre_ordenado is not null and copiado_en is null and tipo in ('tarifa', 'factura', 'plantilla')
     and creado_en < now() - interval '2 hours' and creado_en > now() - interval '7 days'
  having count(*) > 0
  union all
  select 'El envío de presupuestos a los comerciales está parado: el PC de Rober no da señal desde el '
         || to_char(p.ultimo_latido at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') || ' (¿apagado o sesión cerrada?).'
    from reparto_privado.puente_presupuestos p, oficina
   where oficina.si and p.id = (select min(id) from reparto_privado.puente_presupuestos)
     and p.ultimo_latido is not null and p.ultimo_latido < now() - interval '25 minutes'
  union all
  select format('%s lleva más de 4 horas sin atender %s nota%s (la más antigua, del %s). ¿Su PC está apagado o su tarea parada?',
                case n.para when 'gemma' then 'Gemma (PC de Rober)' else 'El Sr. Puente (PC de Mónica)' end, count(*), case when count(*) = 1 then '' else 's' end,
                to_char(min(n.creado_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'))
    from coordinacion_notas n, oficina, ahora
   where oficina.si and ahora.h::time >= '10:30' and n.leido_en is null and n.para in ('gemma', 'sr-puente')
     and n.creado_en < now() - interval '2 hours' and n.creado_en > now() - interval '7 days'
     and (n.creado_en < (date_trunc('day', ahora.h) + time '09:00') at time zone 'Atlantic/Canary' or n.creado_en < now() - interval '4 hours')
   group by n.para
  union all
  select format('%s encargo%s de NEXA a %s sin terminar desde hace más de un día.', count(*), case when count(*) = 1 then '' else 's' end, a.nombre)
    from agente_orden o join agente a on a.codigo = o.agente
   where o.estado = 'pendiente' and o.pedida_en < now() - interval '24 hours' and o.pedida_en > now() - interval '14 days'
   group by a.nombre
  union all
  select 'El Fotógrafo falla: ' || a.ultimo_error from agente a
   where a.codigo = 'fotografo' and a.activo and a.ultimo_error is not null
  union all
  select 'El Fotógrafo tiene fotos pendientes y lleva más de 1 h sin trabajar (desde el ' || coalesce(to_char(a.ultima_pasada at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), 'principio') || ').'
    from agente a where a.codigo = 'fotografo' and a.activo and a.ultimo_error is null
     and coalesce(a.ultima_pasada, '-infinity') < now() - interval '1 hour' and fn_fotografo_hay_trabajo()
  union all
  select format('El Fotógrafo se ha rendido con %s foto%s en las últimas 24 h porque Google (SerpApi) no le contesta. Mirar la cuenta de SerpApi.',
                count(*), case when count(*) = 1 then '' else 's' end)
    from foto_articulo_nuevo f
   where f.google_fallos >= 3 and f.foto_ruta is null and f.google_buscado_en > now() - interval '24 hours'
  having count(*) > 0
  union all
  select 'Hay ' || count(*) || ' fotos del Fotógrafo esperando a la mano (PC de Mónica) desde hace más de 3 h: mirar que el PC esté encendido y el programa en marcha.'
    from foto_articulo_nuevo f
   where f.estado = 'emparejada' and coalesce(f.emparejada_en, f.aprobada_en, f.actualizado_en) < now() - interval '3 hours'
     and exists (select 1 from agente_funcion x where x.agente = 'fotografo' and x.clave = 'escribir' and x.activa)
  having count(*) > 0
$function$;
