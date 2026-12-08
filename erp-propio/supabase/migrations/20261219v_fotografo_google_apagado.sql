-- Fotógrafo: interruptor de Google (8/12/2026, Rober: «no gastes los créditos en más búsquedas de Google»).
-- Nueva función «google» en agente_funcion, apagada: la Edge Function no usa SerpApi mientras esté así, y sale en la
-- ficha del hub como «NO ACTIVA» (igual que Corenet). Se enciende poniendo activa = true.
-- Hueco en el orden 2 (justo después de «buscar»): se corren las demás un puesto.
do $$ begin
  if not exists (select 1 from public.agente_funcion where agente = 'fotografo' and clave = 'google') then
    update public.agente_funcion set orden = orden + 100 where agente = 'fotografo' and orden >= 2;
    update public.agente_funcion set orden = orden - 99 where agente = 'fotografo' and orden >= 100;
  end if;
end $$;
insert into public.agente_funcion (agente, clave, orden, texto, activa)
select 'fotografo', 'google', 2,
       'Si no está en Icecat, la busco en Google (Lens o Imágenes, por SerpApi). Apagado para no gastar búsquedas: '
       || 'ahora solo busco en Icecat, por código de barras y por marca + referencia.', false
 where not exists (select 1 from public.agente_funcion where agente = 'fotografo' and clave = 'google');

create or replace function public.fn_fotografo_google_disponible()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select not exists (select 1 from agente_funcion where agente = 'fotografo' and clave = 'google' and not activa)
     and coalesce((select c.google_quedan > 0 from fotografo_cupo c where c.comprobado_en > now() - interval '1 day'),
                  fn_fotografo_google_mes() < 200)
$function$;

-- Las que siguen sin foto (menos las de galería) pasan otra vez por Icecat, ahora también por marca + referencia.
-- Solo Icecat: Google ya está marcado como buscado.
update public.foto_articulo_nuevo
   set icecat_buscado_en = null, tomada_en = null, actualizado_en = now()
 where estado = 'sin_foto' and foto_ruta is null and icecat_buscado_en is not null
   and coalesce(aviso, '') not like 'Foto de galería%' and buscar_como is null;
