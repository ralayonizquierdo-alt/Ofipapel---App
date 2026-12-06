-- FOTÓGRAFO, FASE 3: la «mano» que deja las fotos en la carpeta del servidor (Rober, 6/12/2026: «que instale el
-- programa el señor Puente» y, del permiso: «te autorizo, pero no deberías renombrar ni nada, sino sustituir las
-- anteriores y ya está»).
--
-- · scripts/geminiswin/fotografo.py (PC de Mónica, Programador de tareas) pide a la Edge Function «fotografo-mano»
--   las fotos emparejadas con su código, las encuadra (800 px, como la web nueva), las escribe en
--   \\Server-ofipapel\e\Imagenes con el nombre de siempre (sustituyendo la anterior: en la carpeta no queda nada
--   más) y hace la copia WebP en otra carpeta. Se identifica con la clave del puente que ya tiene ese PC (la del
--   espejo y el reparto): no hay clave nueva que mover.
-- · Red de seguridad que no estorba en la carpeta: antes de sustituir, la foto vieja se sube al almacén del ERP
--   (bucket privado «fotografo», <id>/anterior.<ext>). Si una foto aprobada sale mal, se puede recuperar.
-- · Al escribirla: estado «escrita». La primera vez que escribe de verdad, la función «escribir» de su ficha se enciende.
-- · Virgilio avisa si hay fotos listas esperando a la mano más de 3 h (solo con la mano ya en marcha).

-- Qué toca escribir (solo la Edge Function, con la clave de servicio).
create or replace function public.fn_fotografo_para_escribir(p_limite int default 40)
returns table (id bigint, fichero text, foto_ruta text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select f.id, coalesce(f.fichero, f.articulo_codigo || '.jpg'), f.foto_ruta
    from foto_articulo_nuevo f
   where f.estado = 'emparejada' and f.foto_ruta is not null and f.articulo_codigo is not null
     and (f.fichero is not null or f.articulo_codigo ~ '^[A-Za-z0-9._-]+$')
   order by f.id
   limit least(greatest(coalesce(p_limite, 40), 1), 100)
$$;
revoke all on function public.fn_fotografo_para_escribir(int) from public, anon, authenticated;
grant execute on function public.fn_fotografo_para_escribir(int) to service_role;

-- La mano apunta cómo fue cada foto.
create or replace function public.fn_fotografo_escrita(p_id bigint, p_ok boolean, p_aviso text default null, p_copia_anterior text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null then raise exception 'Solo la mano del Fotógrafo.'; end if;
  if coalesce(p_ok, false) then
    update foto_articulo_nuevo set estado = 'escrita', escrita_en = now(), aviso = null,
           revision = coalesce(revision, '{}'::jsonb) || jsonb_build_object('copia_anterior', p_copia_anterior),
           actualizado_en = now()
     where id = p_id and estado = 'emparejada';
    update agente_funcion set activa = true where agente = 'fotografo' and clave = 'escribir' and not activa;
  else
    update foto_articulo_nuevo set aviso = left('No la pude dejar en la carpeta: ' || coalesce(p_aviso, 'error'), 300), actualizado_en = now()
     where id = p_id and estado = 'emparejada';
  end if;
end $$;
revoke all on function public.fn_fotografo_escrita(bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.fn_fotografo_escrita(bigint, boolean, text, text) to service_role;

-- Virgilio: fotos listas que la mano no recoge (PC de Mónica apagado, programa parado…). Solo si la mano ya funciona.
do $$
declare d text := pg_get_functiondef('public.fn_virgilio_sistema_extra'::regproc);
        fin text := E'and fn_fotografo_hay_trabajo()\n$function$';
begin
  if position('esperando a la mano' in d) > 0 then return; end if;
  if position(fin in d) = 0 then raise exception 'fn_virgilio_sistema_extra ha cambiado: revisar a mano.'; end if;
  d := replace(d, fin, E'and fn_fotografo_hay_trabajo()\n'
    || E'  union all\n'
    || E'  select ''Hay '' || count(*) || '' fotos del Fotógrafo esperando a la mano (PC de Mónica) desde hace más de 3 h: mirar que el PC esté encendido y el programa en marcha.''\n'
    || E'    from foto_articulo_nuevo f\n'
    || E'   where f.estado = ''emparejada'' and coalesce(f.emparejada_en, f.aprobada_en, f.actualizado_en) < now() - interval ''3 hours''\n'
    || E'     and exists (select 1 from agente_funcion x where x.agente = ''fotografo'' and x.clave = ''escribir'' and x.activa)\n'
    || E'  having count(*) > 0\n'
    || '$function$');
  execute d;
end $$;

-- Ficha del hub (sigue desactivada hasta la primera foto escrita de verdad).
update public.agente_funcion set texto = 'Dejo cada foto aprobada en la carpeta de imágenes del servidor con su nombre de siempre (<código>.jpg), ya encuadrada, sustituyendo la anterior, para que la vean GeminisWin, la web actual y la web nueva. Guardo una copia de la vieja en el ERP por si hay que volver atrás, y hago otra en WebP en una carpeta aparte para la web nueva. Lo hace mi programa del PC de Mónica.'
 where agente = 'fotografo' and clave = 'escribir';
