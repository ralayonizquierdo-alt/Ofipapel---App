-- Fotógrafo: Google se quedaba bloqueado para siempre. El cupo real de SerpApi solo se apunta cuando el Fotógrafo
-- trabaja, y sin dato de las últimas 24 h se caía al tope antiguo de 200 al mes (este mes van 586, con la
-- suscripción) → «sin Google» → no trabajaba → nunca se actualizaba el cupo. Ahora, sin dato reciente, se deja
-- trabajar: la Edge Function pregunta a SerpApi al empezar y no busca en Google si no quedan búsquedas.
-- Reactivado el interruptor «google» (Rober, 16/12/2026: hay suscripción).
create or replace function public.fn_fotografo_google_disponible()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select not exists (select 1 from agente_funcion where agente = 'fotografo' and clave = 'google' and not activa)
     and coalesce((select c.google_quedan > 0 from fotografo_cupo c where c.comprobado_en > now() - interval '1 day'), true)
$function$;
update agente_funcion set activa = true, actualizado_en = now() where agente = 'fotografo' and clave = 'google';
