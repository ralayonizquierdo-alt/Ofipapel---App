-- Virgilio también avisa por correo (Rober, 2/12/2026: «hasta que pasemos a trabajar solamente con el ERP… los avisos
-- que tiene que enviar a Rober hasta nueva orden yo los enviaría por email»).
-- · Además de la tarea en «Mis tareas pendientes», manda un correo a las personas del parámetro
--   vigilante.avisos_por_correo (lista de nombres como en «Le toca a…»; por defecto ["Rober"]), a su email de la ficha
--   de empleado. Sale desde compras@ por la cola de siempre (correo_pendiente → correo-enviar).
-- · Sin avalancha: un correo cuando se abre la tarea y otro solo si el número SUBE y han pasado 4 horas desde el último.
--   Cuando se resuelve no escribe. Para dejar de recibirlos: quitar el nombre del parámetro (o dejarlo en []).
-- · La ficha del hub deja de decir «Nada de correos».

alter table public.vigilancia_aviso add column if not exists correo_en timestamptz;

insert into public.parametro (clave, valor) values ('vigilante.avisos_por_correo', '["Rober"]'::jsonb)
on conflict (clave) do nothing;

create or replace function public.fn_virgilio_correo_aviso(p_persona text, p_titulo text, p_descripcion text)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_lista jsonb := coalesce((select valor from parametro where clave = 'vigilante.avisos_por_correo'), '["Rober"]'::jsonb);
  v_quien text; v_email text; v_n integer := 0;
begin
  foreach v_quien in array string_to_array(coalesce(p_persona, ''), ' / ') loop
    v_quien := btrim(v_quien);
    continue when v_quien = '' or not exists (select 1 from jsonb_array_elements_text(v_lista) x where lower(x) = lower(v_quien));
    select e.email into v_email from empleado e
     where lower(split_part(btrim(e.nombre), ' ', 1)) = lower(v_quien) and coalesce(e.activo, true) and coalesce(e.email, '') like '%@%'
     order by (e.codigo = upper(v_quien)) desc, e.codigo limit 1;
    continue when v_email is null;
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_email, left('Virgilio: ' || p_titulo, 200),
            '<p style="font-family:Arial,sans-serif;font-size:14px"><b>' || replace(replace(p_titulo, '&', '&amp;'), '<', '&lt;') || '</b></p>'
            || '<p style="font-family:Arial,sans-serif;font-size:13px">'
            || replace(replace(replace(coalesce(p_descripcion, ''), '&', '&amp;'), '<', '&lt;'), E'\n', '<br>') || '</p>'
            || '<p style="font-family:Arial,sans-serif;font-size:12px;color:#777">También está en «Mis tareas pendientes» del ERP y se cierra sola cuando queda resuelto. '
            || 'Virgilio, el vigilante de Ofipapel.</p>',
            'virgilio', coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.fn_virgilio_correo_aviso(text, text, text) from public, anon, authenticated;

create or replace function public.fn_virgilio_aviso(p_clave text, p_persona text, p_cantidad integer, p_titulo text, p_descripcion text, p_pantalla text, p_prioridad text DEFAULT 'normal'::text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v vigilancia_aviso; v_abierta boolean; v_correo boolean := false;
begin
  select * into v from vigilancia_aviso where clave = p_clave;
  v_abierta := found and exists (select 1 from incidencia i where i.id = v.incidencia_id and i.estado in ('abierta', 'en_curso'));
  if coalesce(p_cantidad, 0) > 0 then
    if v_abierta then
      update incidencia set titulo = p_titulo, descripcion = p_descripcion, asignado = p_persona, prioridad = p_prioridad, actualizado_en = now()
       where id = v.incidencia_id and (titulo, coalesce(descripcion, ''), coalesce(asignado, ''), prioridad) is distinct from (p_titulo, coalesce(p_descripcion, ''), coalesce(p_persona, ''), p_prioridad);
      update vigilancia_aviso set cantidad = p_cantidad, persona = p_persona, actualizado_en = now() where clave = p_clave;
      v_correo := p_cantidad > coalesce(v.cantidad, 0) and coalesce(v.correo_en, '-infinity') < now() - interval '4 hours';
    else
      insert into incidencia (tipo, titulo, descripcion, pantalla, prioridad, estado, reportado_por, asignado)
      values ('tarea', p_titulo, p_descripcion, p_pantalla, p_prioridad, 'abierta', 'Virgilio', p_persona)
      returning id into v.incidencia_id;
      insert into vigilancia_aviso (clave, incidencia_id, persona, cantidad) values (p_clave, v.incidencia_id, p_persona, p_cantidad)
      on conflict (clave) do update set incidencia_id = excluded.incidencia_id, persona = excluded.persona, cantidad = excluded.cantidad, actualizado_en = now();
      v_correo := true;
    end if;
    if v_correo and fn_virgilio_correo_aviso(p_persona, p_titulo, p_descripcion) > 0 then
      update vigilancia_aviso set correo_en = now() where clave = p_clave;
    end if;
  elsif v_abierta then
    update incidencia set estado = 'resuelta', resuelta_en = now(), solucion = 'Virgilio: ya no queda nada pendiente.', actualizado_en = now()
     where id = v.incidencia_id;
    update vigilancia_aviso set cantidad = 0, actualizado_en = now() where clave = p_clave;
  end if;
end $function$;

-- Lo que ya está abierto hoy: un correo de resumen ahora, para que Rober tenga lo pendiente en el buzón desde el primer día.
do $$
declare r record;
begin
  for r in select a.clave, a.persona, i.titulo, i.descripcion from vigilancia_aviso a join incidencia i on i.id = a.incidencia_id
            where i.estado in ('abierta', 'en_curso') and a.cantidad > 0 and a.correo_en is null loop
    if fn_virgilio_correo_aviso(r.persona, r.titulo, r.descripcion) > 0 then
      update vigilancia_aviso set correo_en = now() where clave = r.clave;
    end if;
  end loop;
end $$;

update public.agente_funcion
   set texto = 'Aviso con un globo rojo en la pantalla y con una tarea en «Mis tareas pendientes» del ERP, que se cierra sola cuando está hecho. '
            || 'Mientras se siga trabajando con GeminisWin, a Rober además se lo mando por correo. Solo miro y aviso: nunca cambio nada. Me manda NEXA.',
       actualizado_en = now()
 where agente = 'vigilante' and orden = 10;
