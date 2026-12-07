-- Reparto automático de reserva (Rober, 7/12/2026: «poder cerrar y generar los repartos de forma automática a una hora
-- determinada, en caso de que yo no pueda hacerlo»).
--  · A la hora de reparto.auto.hora (hora de Canarias), los días de reparto.auto.dias (1 = lunes … 7 = domingo) que no
--    sean festivo, genera las rutas del ERP (reparto.erp_rutas) que nadie haya generado todavía para el día siguiente de
--    reparto. Generar cierra el reparto anterior, como siempre.
--  · Lo mismo que «Generar todos los repartos» sin tocar nada: lo propuesto y marcado por defecto. Las ventas hechas
--    después de la hora de corte (reparto.auto.hora_corte, la misma que en la pantalla) quedan para el siguiente.
--  · Repartidor: el del último reparto de esa ruta (el habitual), si sigue activo; si no, lo elige él en la app.
--  · Lo que ya se generó a mano no se toca. Si generó algo o algo falló: correo (reparto.auto.avisar, nombres de
--    empleado) + tarea en el Registro de incidencias (globo 📌) + nota de coordinación.
--  · Día de reparto: el siguiente laborable (sin sábados, domingos ni festivos de reparto.auto.festivos).
-- Para cambiar hora, días o festivos: Archivo → Parámetros, clave reparto.auto. Para apagarlo: "activo": false.

insert into public.parametro (clave, valor)
select 'reparto.auto', jsonb_build_object(
         'activo', true, 'hora', '19:30', 'dias', jsonb_build_array(1, 2, 3, 4, 5), 'hora_corte', '15:00',
         'avisar', jsonb_build_array('Rober'), 'correos', jsonb_build_array('ventas@ofipapelsl.com'),
         'festivos', jsonb_build_array('2026-12-08', '2026-12-25', '2027-01-01', '2027-01-06', '2027-02-02', '2027-03-25',
                                       '2027-03-26'))
 where not exists (select 1 from public.parametro where clave = 'reparto.auto');

create or replace function public.fn_reparto_auto(p_forzar boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  cfg jsonb := coalesce((select valor from parametro where clave = 'reparto.auto'), '{}'::jsonb);
  v_local timestamp := now() at time zone 'Atlantic/Canary';
  v_hoy date := (now() at time zone 'Atlantic/Canary')::date;
  v_fest jsonb := coalesce(cfg -> 'festivos', '[]'::jsonb);
  v_corte timestamp; v_dia date; x text; v_rep text; v_ventas jsonb; v_tarde int; r jsonb;
  v_res jsonb := '[]'::jsonb; v_generadas int := 0; v_fallos int := 0; v_html text := ''; v_txt text := '';
  v_quien text; v_email text; v_asunto text;
begin
  if not p_forzar then
    if not coalesce((cfg ->> 'activo')::boolean, false) then return jsonb_build_object('ok', true, 'hecho', 'apagado'); end if;
    if not (coalesce(cfg -> 'dias', '[1,2,3,4,5]'::jsonb) @> to_jsonb(extract(isodow from v_hoy)::int)) or v_fest ? v_hoy::text then
      return jsonb_build_object('ok', true, 'hecho', 'hoy no toca');
    end if;
    if v_local::time < coalesce(nullif(cfg ->> 'hora', ''), '19:30')::time then return jsonb_build_object('ok', true, 'hecho', 'aún no es la hora'); end if;
    if (select valor #>> '{}' from parametro where clave = 'reparto.auto_hecho_dia') = v_hoy::text then
      return jsonb_build_object('ok', true, 'hecho', 'ya se hizo hoy');
    end if;
  end if;
  insert into parametro (clave, valor) values ('reparto.auto_hecho_dia', to_jsonb(v_hoy::text))
  on conflict (clave) do update set valor = excluded.valor;

  v_dia := v_hoy + 1;
  while extract(isodow from v_dia) in (6, 7) or v_fest ? v_dia::text loop v_dia := v_dia + 1; end loop;
  v_corte := v_hoy + coalesce(nullif(cfg ->> 'hora_corte', ''), '15:00')::time;

  for x in select e #>> '{}' from jsonb_array_elements(coalesce((select valor from parametro where clave = 'reparto.erp_rutas'), '[]'::jsonb)) e order by 1 loop
    begin
      if exists (select 1 from reparto where generado_erp and ruta_codigo = x and fecha > v_hoy) then   -- generado a mano para un día posterior (aunque sea otro)
        v_res := v_res || jsonb_build_array(jsonb_build_object('ruta', x, 'estado', 'ya_generado'));
        continue;
      end if;
      select coalesce(jsonb_agg(jsonb_build_object('vt', k.vt, 'vn', k.vn)) filter (where k.viene or g.fecha is null
                       or (g.fecha + coalesce(nullif(btrim(g.hora), ''), '00:00')::time) <= v_corte), '[]'::jsonb),
             count(*) filter (where not k.viene and g.fecha is not null and (g.fecha + coalesce(nullif(btrim(g.hora), ''), '00:00')::time) > v_corte)
        into v_ventas, v_tarde
        from reparto_privado.erp_candidatas(v_dia) k
        left join reparto_gw_venta g on g.venta_tienda_codigo = k.vt and g.venta_numero = k.vn
       where k.ruta = x and k.principal and k.en_gw is null;
      if v_ventas = '[]'::jsonb then
        v_res := v_res || jsonb_build_array(jsonb_build_object('ruta', x, 'estado', 'nada', 'tarde', v_tarde));
        continue;
      end if;
      select a.repartidor_codigo into v_rep from reparto a
        join repartidor d on d.codigo = a.repartidor_codigo and not d.deshabilitado
       where a.generado_erp and a.ruta_codigo = x and a.repartidor_codigo is not null order by a.fecha desc, a.numero desc limit 1;
      r := fn_reparto_erp_generar(x, v_dia, v_rep, v_ventas);
      v_generadas := v_generadas + 1;
      v_res := v_res || jsonb_build_array(r || jsonb_build_object('ruta', x, 'estado', 'generado', 'repartidor', v_rep, 'tarde', v_tarde,
        'importe', (select coalesce(sum(g.total), 0) from reparto_linea l join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo
                     and g.venta_numero = l.venta_numero where l.tienda_terminal_codigo = r ->> 'tienda' and l.numero = (r ->> 'numero')::bigint
                     and l.estado <> 'anulado')));
    exception when others then
      v_fallos := v_fallos + 1;
      v_res := v_res || jsonb_build_array(jsonb_build_object('ruta', x, 'estado', 'error', 'error', sqlerrm));
    end;
  end loop;

  if v_generadas + v_fallos > 0 then
    select string_agg(format('<tr><td style="padding:2px 8px"><b>Ruta %s</b> · %s</td><td style="padding:2px 8px">%s</td></tr>',
             e ->> 'ruta', coalesce(rr.descripcion, ''),
             case e ->> 'estado'
               when 'generado' then format('Generado nº %s-%s · %s venta(s) · %s € · repartidor: %s%s%s', e ->> 'tienda', e ->> 'numero',
                                           e ->> 'nuevas', replace(to_char((e ->> 'importe')::numeric, 'FM9999990.00'), '.', ','),
                                           coalesce(nullif(rp.nombre_corto, ''), rp.nombre, 'lo elige él en la app'),
                                           case when (e ->> 'cerrados') <> '[]' then ' · cerrado el anterior' else '' end,
                                           case when (e ->> 'tarde')::int > 0 then format(' · %s después del corte, para el siguiente', e ->> 'tarde') else '' end)
               when 'ya_generado' then 'Ya estaba generado a mano: no se ha tocado'
               when 'nada' then 'Nada que repartir' || case when (e ->> 'tarde')::int > 0 then format(' (%s después del corte, para el siguiente)', e ->> 'tarde') else '' end
               else '<b style="color:#b00020">NO SE HA PODIDO GENERAR:</b> ' || coalesce(e ->> 'error', '') end), ''),
           string_agg(format('Ruta %s: %s', e ->> 'ruta', case e ->> 'estado' when 'generado' then format('generado %s-%s (%s ventas)', e ->> 'tienda', e ->> 'numero', e ->> 'nuevas')
                      when 'ya_generado' then 'ya estaba hecho' when 'nada' then 'nada que repartir' else 'ERROR ' || coalesce(e ->> 'error', '') end), ' · ')
      into v_html, v_txt
      from jsonb_array_elements(v_res) e
      left join ruta_reparto rr on rr.codigo = e ->> 'ruta'
      left join repartidor rp on rp.codigo = e ->> 'repartidor';
    v_asunto := format('Repartos generados automáticamente para el %s%s', to_char(v_dia, 'DD/MM'),
                       case when v_fallos > 0 then format(' · %s con error', v_fallos) else '' end);
    v_html := format('<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px"><p>A las %s nadie había generado algunos repartos del <b>%s</b>, así que los ha generado el ERP con lo propuesto por defecto (ventas hasta las %s).</p>'
                     || '<table style="border-collapse:collapse">%s</table><p style="color:#555">Se pueden revisar y cambiar en Ventas → Repartos → Control de Repartos. Hora, días y festivos: Archivo → Parámetros, clave <i>reparto.auto</i>.</p></div>',
                     to_char(v_local, 'HH24:MI'), (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'])[extract(isodow from v_dia)::int] || ' ' || to_char(v_dia, 'DD/MM/YYYY'), coalesce(cfg ->> 'hora_corte', '15:00'), v_html);
    -- Destinatarios: reparto.auto.correos (direcciones); si no hay, el correo de cada empleado de reparto.auto.avisar.
    for v_email in select btrim(x) from jsonb_array_elements_text(cfg -> 'correos') x where btrim(x) like '%@%'
                   union
                   select (select e.email from empleado e
                            where lower(split_part(btrim(e.nombre), ' ', 1)) = lower(q) and coalesce(e.activo, true) and coalesce(e.email, '') like '%@%'
                            order by (e.codigo = upper(q)) desc, e.codigo limit 1)
                     from jsonb_array_elements_text(coalesce(cfg -> 'avisar', '["Rober"]'::jsonb)) q
                    where jsonb_array_length(coalesce(cfg -> 'correos', '[]'::jsonb)) = 0 loop
      continue when v_email is null;
      insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
      values (v_email, v_asunto, v_html, 'reparto_auto',
              coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
    end loop;
    insert into incidencia (tipo, titulo, descripcion, pantalla, prioridad, estado, reportado_por, asignado)
    values ('tarea', v_asunto, v_txt || E'\n\nRevísalos en Control de Repartos y cierra esta tarea.', '/repartos',
            case when v_fallos > 0 then 'alta' else 'normal' end, 'abierta', 'Reparto automático',
            (select string_agg(initcap(t), ' / ') from jsonb_array_elements_text(coalesce(cfg -> 'avisar', '["Rober"]'::jsonb)) t));
    insert into coordinacion_notas (de, para, texto) values ('nexa', 'rober', v_asunto || ': ' || v_txt);
  end if;
  return jsonb_build_object('ok', true, 'dia', v_dia, 'generadas', v_generadas, 'fallos', v_fallos, 'rutas', v_res);
end $function$;
revoke all on function public.fn_reparto_auto(boolean) from public, anon, authenticated;

-- La pantalla «Generar repartos» (y NEXA) también se salta los festivos al proponer el día (Rober, 7/12/2026: generó
-- para el 8/12 sin darse cuenta de que era festivo).
create or replace function reparto_privado.erp_siguiente_dia()
returns date language sql stable set search_path to 'public', 'pg_temp' as $f$
  select d::date from generate_series(fn_app_rep_hoy() + 1, fn_app_rep_hoy() + 20, interval '1 day') d
   where extract(isodow from d) not in (6, 7)
     and not (coalesce((select valor -> 'festivos' from parametro where clave = 'reparto.auto'), '[]'::jsonb) ? d::date::text)
   order by d limit 1
$f$;

do $$ begin perform cron.unschedule('erp_reparto_auto'); exception when others then null; end $$;
select cron.schedule('erp_reparto_auto', '*/10 * * * *', 'select public.fn_reparto_auto()');

-- Correo del aviso a ventas@ (Rober, 7/12/2026), también si el parámetro ya existía.
update public.parametro set valor = valor || '{"correos": ["ventas@ofipapelsl.com"]}'::jsonb where clave = 'reparto.auto' and not valor ? 'correos';
