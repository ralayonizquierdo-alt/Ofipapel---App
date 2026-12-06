-- FOTÓGRAFO (Rober, 6/12/2026): «Si el fotógrafo falla Virgilio debe avisarnos y apuntarse en su ficha del hub; y en
-- su ficha debería aparecer como desactivada la descarga de fotos desde Corenet».
--
-- · fn_fotografo_latido(p_error): la Edge Function lo llama al final de cada tanda. Apunta la pasada y el fallo (si lo
--   hubo: Google/SerpApi, la IA o guardar la foto no responden) en agente.ultimo_error → la ficha del hub sale «con error».
--   Una tanda buena lo borra. Los triggers del pedido ya apuntaban ahí sus fallos.
-- · Virgilio (fn_virgilio_sistema_extra) avisa como de todo lo demás (tarea + correo a Rober):
--     - si el Fotógrafo tiene un fallo apuntado;
--     - si tiene fotos pendientes y lleva más de 1 h sin trabajar (la cadena se cortó).
-- · Ficha: nueva función «corenet», desactivada.

create or replace function public.fn_fotografo_latido(p_error text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null then raise exception 'Solo el propio Fotógrafo.'; end if;
  update agente set ultima_pasada = now(), ultimo_error = left(nullif(p_error, ''), 300), actualizado_en = now()
   where codigo = 'fotografo';
end $$;
revoke all on function public.fn_fotografo_latido(text) from public, anon, authenticated;
grant execute on function public.fn_fotografo_latido(text) to service_role;

-- Virgilio: dos comprobaciones más al final de su lista.
do $$
declare d text := pg_get_functiondef('public.fn_virgilio_sistema_extra'::regproc);
        fin text := E'   group by a.nombre\n$function$';
begin
  if position('El Fotógrafo' in d) > 0 then return; end if;
  if position(fin in d) = 0 then raise exception 'fn_virgilio_sistema_extra ha cambiado: revisar a mano.'; end if;
  d := replace(d, fin, E'   group by a.nombre\n'
    || E'  union all\n'
    || E'  select ''El Fotógrafo falla: '' || a.ultimo_error from agente a\n'
    || E'   where a.codigo = ''fotografo'' and a.activo and a.ultimo_error is not null\n'
    || E'  union all\n'
    || E'  select ''El Fotógrafo tiene fotos pendientes y lleva más de 1 h sin trabajar (desde el '' || coalesce(to_char(a.ultima_pasada at time zone ''Atlantic/Canary'', ''DD/MM HH24:MI''), ''principio'') || '').''\n'
    || E'    from agente a where a.codigo = ''fotografo'' and a.activo and a.ultimo_error is null\n'
    || E'     and coalesce(a.ultima_pasada, ''-infinity'') < now() - interval ''1 hour'' and fn_fotografo_hay_trabajo()\n'
    || '$function$');
  execute d;
end $$;

-- Ficha del hub: Corenet, desactivada (fase 4, cuando el grupo de compras lo permita).
update public.agente_funcion set orden = 6 where agente = 'fotografo' and clave is null;
insert into public.agente_funcion (agente, orden, texto, activa, clave)
select 'fotografo', 5, 'Descargo las fotos desde Corenet, el catálogo del grupo de compras, cuando un artículo no esté en Icecat. Desactivada hasta que el grupo de compras nos dé acceso.', false, 'corenet'
 where not exists (select 1 from public.agente_funcion where agente = 'fotografo' and clave = 'corenet');
