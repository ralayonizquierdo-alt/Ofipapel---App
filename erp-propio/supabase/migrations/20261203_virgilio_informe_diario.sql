-- Virgilio: UN solo correo al día (Rober, 3/12/2026: «no quiero un email cada x tiempo y separados, quiero solamente un
-- informe al día a primera hora de la mañana… los avisos bien separados… con orden y bonito»).
-- · Se acaban los correos sueltos: ni al abrirse una tarea, ni cuando sube el número, ni el de «Virgilio se ha parado».
--   Las tareas en «Mis tareas pendientes» siguen igual (se abren y se cierran solas).
-- · A las 7:30 de Canarias (lunes a sábado) sale un informe por persona de vigilante.avisos_por_correo con:
--   cada aviso abierto en su propia tarjeta (título, qué hacer y la lista de casos, una línea cada uno), lo que se ha
--   resuelto desde el día anterior y el estado de los agentes (Virgilio, E-milio, bot de WhatsApp). Si no hay nada,
--   sale igual con «todo en orden»: así también sabes que Virgilio sigue vivo.
-- · pg_cron va en UTC: se programa a las 6:30 y 7:30 UTC y la función solo envía cuando en Canarias son las 7 y aún no
--   ha salido el de hoy (vale para horario de invierno y de verano).

-- 1) Fin de los correos sueltos.
create or replace function public.fn_virgilio_aviso(p_clave text, p_persona text, p_cantidad integer, p_titulo text, p_descripcion text, p_pantalla text, p_prioridad text DEFAULT 'normal'::text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v vigilancia_aviso; v_abierta boolean;
begin
  select * into v from vigilancia_aviso where clave = p_clave;
  v_abierta := found and exists (select 1 from incidencia i where i.id = v.incidencia_id and i.estado in ('abierta', 'en_curso'));
  if coalesce(p_cantidad, 0) > 0 then
    if v_abierta then
      update incidencia set titulo = p_titulo, descripcion = p_descripcion, asignado = p_persona, prioridad = p_prioridad, actualizado_en = now()
       where id = v.incidencia_id and (titulo, coalesce(descripcion, ''), coalesce(asignado, ''), prioridad) is distinct from (p_titulo, coalesce(p_descripcion, ''), coalesce(p_persona, ''), p_prioridad);
      update vigilancia_aviso set cantidad = p_cantidad, persona = p_persona, actualizado_en = now() where clave = p_clave;
    else
      insert into incidencia (tipo, titulo, descripcion, pantalla, prioridad, estado, reportado_por, asignado)
      values ('tarea', p_titulo, p_descripcion, p_pantalla, p_prioridad, 'abierta', 'Virgilio', p_persona)
      returning id into v.incidencia_id;
      insert into vigilancia_aviso (clave, incidencia_id, persona, cantidad) values (p_clave, v.incidencia_id, p_persona, p_cantidad)
      on conflict (clave) do update set incidencia_id = excluded.incidencia_id, persona = excluded.persona, cantidad = excluded.cantidad, actualizado_en = now();
    end if;
  elsif v_abierta then
    update incidencia set estado = 'resuelta', resuelta_en = now(), solucion = 'Virgilio: ya no queda nada pendiente.', actualizado_en = now()
     where id = v.incidencia_id;
    update vigilancia_aviso set cantidad = 0, actualizado_en = now() where clave = p_clave;
  end if;
end $function$;

do $$ begin perform cron.unschedule('erp_vigilar_al_vigilante'); exception when others then null; end $$;

-- 2) Informe diario.
create or replace function public.fn_html(p text)
returns text language sql immutable set search_path to 'pg_temp' as $$
  select replace(replace(replace(coalesce(p, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

create or replace function public.fn_virgilio_informe_html(p_persona text)
returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
  f constant text := 'font-family:Segoe UI,Arial,sans-serif;';
  v_hoy text := to_char(now() at time zone 'Atlantic/Canary', 'DD/MM/YYYY');
  v_dia text := (array['domingo','lunes','martes','miércoles','jueves','viernes','sábado'])[extract(dow from now() at time zone 'Atlantic/Canary')::int + 1];
  r record; v_lineas text[]; v_expl text; v_items text[]; v_titulo text; v_color text; v_i int;
  v_tarjetas text := ''; v_n int := 0; v_resueltas text := ''; v_estado text := ''; g agente; s vigilancia_sonda;
begin
  for r in
    select i.titulo, i.descripcion, i.prioridad, i.reportado_en, a.clave
      from vigilancia_aviso a join incidencia i on i.id = a.incidencia_id
     where i.estado in ('abierta', 'en_curso') and a.cantidad > 0
       and exists (select 1 from unnest(string_to_array(coalesce(a.persona, ''), ' / ')) x where lower(btrim(x)) = lower(p_persona))
     order by (i.prioridad = 'alta') desc, i.reportado_en
  loop
    v_n := v_n + 1;
    v_lineas := array(select btrim(l) from unnest(string_to_array(coalesce(r.descripcion, ''), E'\n')) l where btrim(l) <> '');
    v_titulo := r.titulo;
    -- Si el título ya repite la primera línea («Algo del sistema se ha parado: …»), todas las líneas son casos.
    if coalesce(array_length(v_lineas, 1), 0) > 0 and position(v_lineas[1] in r.titulo) > 0 then
      v_titulo := split_part(r.titulo, ': ', 1); v_expl := null; v_items := v_lineas;
    else
      v_expl := v_lineas[1]; v_items := v_lineas[2:];
    end if;
    v_expl := btrim(regexp_replace(coalesce(v_expl, ''), '\s*(Esta tarea se cierra sola|Se cierra sola)\.?', '', 'g'));
    v_color := case when r.prioridad = 'alta' then '#c0392b' else '#1f5fa8' end;
    v_tarjetas := v_tarjetas
      || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #dfe5ec;border-left:5px solid ' || v_color || ';border-radius:6px;background:#ffffff">'
      || '<tr><td style="padding:14px 16px 6px;' || f || 'font-size:16px;font-weight:bold;color:#14263d">'
      || v_n || '. ' || fn_html(v_titulo)
      || case when r.prioridad = 'alta' then ' <span style="font-size:11px;font-weight:bold;color:#fff;background:#c0392b;border-radius:3px;padding:2px 6px;vertical-align:middle">URGENTE</span>' else '' end
      || '</td></tr>'
      || case when v_expl <> '' then '<tr><td style="padding:0 16px 10px;' || f || 'font-size:13px;line-height:20px;color:#55606d">' || fn_html(v_expl) || '</td></tr>' else '' end;
    if coalesce(array_length(v_items, 1), 0) > 0 then
      v_tarjetas := v_tarjetas || '<tr><td style="padding:0 16px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">';
      for v_i in 1 .. array_length(v_items, 1) loop
        v_tarjetas := v_tarjetas || '<tr><td style="' || f || 'font-size:13px;line-height:20px;color:#1d2430;padding:7px 10px;border-top:1px solid #edf0f4;background:'
          || case when v_i % 2 = 0 then '#f6f8fb' else '#ffffff' end || '">• ' || fn_html(replace(v_items[v_i], ' · ', '  ·  ')) || '</td></tr>';
      end loop;
      v_tarjetas := v_tarjetas || '</table></td></tr>';
    end if;
    v_tarjetas := v_tarjetas || '<tr><td style="padding:0 16px 12px;' || f || 'font-size:11px;color:#8a94a0">Abierto desde el '
      || to_char(r.reportado_en at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') || '</td></tr></table>';
  end loop;

  for r in
    select i.titulo from incidencia i
     where i.reportado_por = 'Virgilio' and i.estado = 'resuelta' and i.resuelta_en > now() - interval '24 hours'
       and exists (select 1 from unnest(string_to_array(coalesce(i.asignado, ''), ' / ')) x where lower(btrim(x)) = lower(p_persona))
     order by i.resuelta_en
  loop
    v_resueltas := v_resueltas || '<tr><td style="' || f || 'font-size:13px;line-height:20px;color:#1d2430;padding:5px 0">✔ ' || fn_html(split_part(r.titulo, ': ', 1)) || '</td></tr>';
  end loop;

  select * into g from agente where codigo = 'vigilante';
  v_estado := v_estado || '<tr><td style="' || f || 'font-size:13px;padding:5px 0;color:#1d2430">Virgilio</td><td style="' || f || 'font-size:13px;padding:5px 0;text-align:right;color:'
    || case when g.ultima_pasada > now() - interval '30 minutes' and g.ultimo_error is null then '#137333">Funcionando' else '#c0392b">Parado desde ' || coalesce(to_char(g.ultima_pasada at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—') end || '</td></tr>';
  select * into g from agente where codigo = 'correo_proveedores';
  if found then
    v_estado := v_estado || '<tr><td style="' || f || 'font-size:13px;padding:5px 0;color:#1d2430">E-milio (correo de proveedores)</td><td style="' || f || 'font-size:13px;padding:5px 0;text-align:right;color:'
      || case when g.ultima_pasada > now() - interval '40 minutes' and g.ultimo_error is null then '#137333">Funcionando' else '#c0392b">Parado desde ' || coalesce(to_char(g.ultima_pasada at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—') end || '</td></tr>';
  end if;
  select * into s from vigilancia_sonda where clave = 'whatsapp';
  if found then
    v_estado := v_estado || '<tr><td style="' || f || 'font-size:13px;padding:5px 0;color:#1d2430">Bot de WhatsApp</td><td style="' || f || 'font-size:13px;padding:5px 0;text-align:right;color:'
      || case when s.ultimo_estado = 'ok' and s.ultima_ok > now() - interval '30 minutes' then '#137333">Funcionando' else '#c0392b">Con problemas' end || '</td></tr>';
  end if;

  return '<!doctype html><html><body style="margin:0;padding:0;background:#eef2f6">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6"><tr><td align="center" style="padding:20px 10px">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px">'
    || '<tr><td style="background:#0f2a4a;border-radius:8px 8px 0 0;padding:18px 20px;' || f || 'color:#ffffff">'
    || '<div style="font-size:20px;font-weight:bold">Informe de Virgilio</div>'
    || '<div style="font-size:13px;opacity:.85;padding-top:2px">' || initcap(v_dia) || ' ' || v_hoy || ' · para ' || fn_html(p_persona) || '</div></td></tr>'
    || '<tr><td style="background:#ffffff;padding:16px 20px;border-bottom:1px solid #dfe5ec;' || f || 'font-size:15px;color:#14263d">'
    || case when v_n = 0 then '<b style="color:#137333">Todo en orden.</b> No hay nada pendiente.'
            else 'Tienes <b>' || v_n || (case when v_n = 1 then ' aviso' else ' avisos' end) || '</b> pendientes.' end
    || '</td></tr>'
    || '<tr><td style="padding:18px 0 4px">' || v_tarjetas || '</td></tr>'
    || case when v_resueltas <> '' then
         '<tr><td style="background:#ffffff;border:1px solid #dfe5ec;border-radius:6px;padding:12px 16px">'
         || '<div style="' || f || 'font-size:14px;font-weight:bold;color:#137333;padding-bottom:4px">Resuelto desde ayer</div>'
         || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' || v_resueltas || '</table></td></tr>'
         || '<tr><td style="height:16px"></td></tr>' else '' end
    || '<tr><td style="background:#ffffff;border:1px solid #dfe5ec;border-radius:6px;padding:12px 16px">'
    || '<div style="' || f || 'font-size:14px;font-weight:bold;color:#14263d;padding-bottom:4px">Estado de los agentes</div>'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' || v_estado || '</table></td></tr>'
    || '<tr><td style="padding:14px 4px;' || f || 'font-size:11px;line-height:17px;color:#8a94a0">'
    || 'Cada aviso está también en «Mis tareas pendientes» del ERP y se cierra solo cuando queda resuelto. '
    || 'Virgilio solo mira y avisa: nunca cambia nada. Un único informe al día, a las 7:30.</td></tr>'
    || '</table></td></tr></table></body></html>';
end $$;
revoke all on function public.fn_virgilio_informe_html(text) from public, anon, authenticated;

create or replace function public.fn_virgilio_informe_diario(p_forzar boolean default false)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_local timestamp := now() at time zone 'Atlantic/Canary';
  v_lista jsonb := coalesce((select valor from parametro where clave = 'vigilante.avisos_por_correo'), '["Rober"]'::jsonb);
  v_quien text; v_email text; v_n int := 0; v_pend int;
begin
  if not p_forzar then
    if extract(hour from v_local) <> 7 then return 0; end if;
    if (select valor #>> '{}' from parametro where clave = 'vigilante.informe_enviado_dia') = v_local::date::text then return 0; end if;
  end if;
  for v_quien in select jsonb_array_elements_text(v_lista) loop
    select e.email into v_email from empleado e
     where lower(split_part(btrim(e.nombre), ' ', 1)) = lower(v_quien) and coalesce(e.activo, true) and coalesce(e.email, '') like '%@%'
     order by (e.codigo = upper(v_quien)) desc, e.codigo limit 1;
    continue when v_email is null;
    select count(*) into v_pend from vigilancia_aviso a join incidencia i on i.id = a.incidencia_id
     where i.estado in ('abierta', 'en_curso') and a.cantidad > 0
       and exists (select 1 from unnest(string_to_array(coalesce(a.persona, ''), ' / ')) x where lower(btrim(x)) = lower(v_quien));
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_email,
            'Informe de Virgilio · ' || to_char(v_local, 'DD/MM') || ' · ' || case when v_pend = 0 then 'todo en orden' when v_pend = 1 then '1 aviso' else v_pend || ' avisos' end,
            fn_virgilio_informe_html(initcap(v_quien)), 'virgilio',
            coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
    v_n := v_n + 1;
  end loop;
  if not p_forzar then
    insert into parametro (clave, valor) values ('vigilante.informe_enviado_dia', to_jsonb(v_local::date::text))
    on conflict (clave) do update set valor = excluded.valor;
  end if;
  return v_n;
end $$;
revoke all on function public.fn_virgilio_informe_diario(boolean) from public, anon, authenticated;

do $$ begin perform cron.unschedule('erp_virgilio_informe_diario'); exception when others then null; end $$;
select cron.schedule('erp_virgilio_informe_diario', '30 6,7 * * 1-6', 'select public.fn_virgilio_informe_diario()');

update public.agente_funcion
   set texto = 'Aviso con un globo rojo en la pantalla y con una tarea en «Mis tareas pendientes» del ERP, que se cierra sola cuando está hecho. '
            || 'Mientras se siga trabajando con GeminisWin, a Rober le mando además un único informe por correo cada mañana a las 7:30 (lunes a sábado) con todo lo pendiente. '
            || 'Solo miro y aviso: nunca cambio nada. Me manda NEXA.',
       actualizado_en = now()
 where agente = 'vigilante' and orden = 10;
