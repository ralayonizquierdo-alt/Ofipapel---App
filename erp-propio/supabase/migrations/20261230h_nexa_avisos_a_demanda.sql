-- NEXA crea avisos por correo A DEMANDA, con cualquier dato del ERP (Rober, 29/12/2026).
-- Antes solo conocía cinco apartados fijos y, para lo demás, acababa preparando un correo suelto.
-- Ahora cada aviso puede llevar «apartados»: un título, una consulta de solo lectura y las columnas que se enseñan.
-- · La consulta se ejecuta SIEMPRE con los permisos (RLS) de quien creó el aviso, por el mismo filtro de NEXA
--   (fn_nexa_consulta: un único SELECT, solo tablas del ERP, 200 filas). Si esa persona deja de ser administrador, no sale.
-- · Un apartado que falle no tumba el correo: sale el motivo en su sitio.
-- · Todos los avisos llevan ya el mismo diseño que el informe diario de Virgilio.
alter table public.aviso_diario
  add column if not exists apartados jsonb not null default '[]'::jsonb,
  add column if not exists dias smallint[] not null default '{1,2,3,4,5}',
  add column if not exists solo_si_hay boolean not null default false,
  add column if not exists persona text;  -- si va puesta, el aviso es el informe de Virgilio de esa persona (más sus apartados)

-- El informe de Virgilio admite apartados añadidos y deja de decir una hora fija.
do $do$
declare v text;
begin
  if to_regprocedure('public.fn_virgilio_informe_html(text,text)') is null then
    v := pg_get_functiondef('public.fn_virgilio_informe_html(text)'::regprocedure);
    v := replace(v, 'fn_virgilio_informe_html(p_persona text)', 'fn_virgilio_informe_html(p_persona text, p_extra text)');
    v := replace(v, '|| v_tarjetas || ''</td></tr>''', '|| v_tarjetas || coalesce(p_extra, '''') || ''</td></tr>''');
    v := replace(v, 'Un único informe al día, a las 7:30.', 'Para cambiar la hora, los días o añadir apartados, pídeselo a NEXA.');
    if v not like '%coalesce(p_extra%' or v not like '%pídeselo a NEXA%' then raise exception 'El informe de Virgilio ha cambiado: revisar.'; end if;
    execute v;
  end if;
  v := pg_get_functiondef('public.fn_virgilio_informe_diario(boolean)'::regprocedure);
  if v not like '%aviso_diario%' then  -- quien tiene su informe en aviso_diario ya lo recibe por ahí (también si lo ha quitado)
    v := replace(v, 'continue when v_email is null;', 'continue when v_email is null or exists (select 1 from aviso_diario d where lower(d.persona) = lower(v_quien));');
    if v not like '%aviso_diario%' then raise exception 'El envío del informe ha cambiado: revisar.'; end if;
    execute v;
  end if;
end $do$;
revoke all on function public.fn_virgilio_informe_html(text, text) from public, anon, authenticated;

-- Ejecuta la consulta como «authenticated» (es su dueño): se aplican las reglas de acceso de la persona puesta en la sesión.
create or replace function public.fn_aviso_diario_consulta(p_sql text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  return fn_nexa_consulta(p_sql);
end $$;
revoke all on function public.fn_aviso_diario_consulta(text) from public, anon, authenticated;
grant execute on function public.fn_aviso_diario_consulta(text) to postgres;
grant create on schema public to authenticated;
alter function public.fn_aviso_diario_consulta(text) owner to authenticated;
revoke create on schema public from authenticated;

-- Saca un apartado: {filas, total} o {error}. Todo lo que toca la sesión se deshace al salir (subtransacción).
create or replace function public.fn_aviso_diario_apartado(p_aviso bigint, p_ap jsonb, p_creador text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_uid uuid; v_sql text; v_cols text; v_det text; v_clave text := nullif(btrim(p_ap ->> 'clave'), '');
begin
  select e.auth_user_id into v_uid from empleado e join rol r on r.id = e.rol_id
   where e.codigo = p_creador and e.activo and r.es_administrador;
  if v_uid is null then return jsonb_build_object('error', 'quien creó este aviso ya no es administrador'); end if;
  select string_agg(format('q.%I', c), ', ' order by o) into v_cols from jsonb_array_elements_text(p_ap -> 'columnas') with ordinality t(c, o);
  v_sql := format(E'select %s%s from (%s\n) q', v_cols, case when v_clave is null then '' else format(', q.%I::text as "__clave"', v_clave) end,
                  regexp_replace(p_ap ->> 'sql', '[[:space:];]+$', ''));
  if v_clave is not null then
    v_sql := v_sql || format(' where not exists (select 1 from aviso_diario_dado d where d.aviso_id = %s and d.seccion = %L and d.clave = q.%I::text)',
                             coalesce(p_aviso, 0), 'x:' || (p_ap ->> 'titulo'), v_clave);
  end if;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    v_det := fn_aviso_diario_consulta(v_sql)::text;
    raise exception 'listo' using errcode = 'AV001';
  exception
    when sqlstate 'AV001' then return v_det::jsonb;
    when others then return jsonb_build_object('error', sqlerrm);
  end;
end $$;
revoke all on function public.fn_aviso_diario_apartado(bigint, jsonb, text) from public, anon, authenticated;

-- Un valor como se lee en español: fechas dd/mm/aaaa, decimales con coma, sí/no.
create or replace function public.fn_aviso_diario_valor(p jsonb)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select case jsonb_typeof(p)
    when 'null' then '' when 'boolean' then case when p = 'true'::jsonb then 'Sí' else 'No' end
    when 'number' then case when p #>> '{}' like '%.%' then translate(to_char((p #>> '{}')::numeric, 'FM999,999,999,990.00'), '.,', ',.') else p #>> '{}' end
    else case when p #>> '{}' ~ '^\d{4}-\d\d-\d\d$' then to_char((p #>> '{}')::date, 'DD/MM/YYYY')
              when p #>> '{}' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d' then to_char((p #>> '{}')::timestamptz at time zone 'Atlantic/Canary', 'DD/MM/YYYY HH24:MI')
              else fn_html(p #>> '{}') end end
$$;
revoke all on function public.fn_aviso_diario_valor(jsonb) from public, anon, authenticated;

drop function if exists public.fn_aviso_diario_cuerpo(bigint, text[]);
create function public.fn_aviso_diario_cuerpo(p_aviso bigint, p_secciones text[] default null, out html text, out total integer, out errores integer, out claves jsonb)
returns record language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  f constant text := 'font-family:Segoe UI,Arial,sans-serif;';
  c constant text := 'font-family:Segoe UI,Arial,sans-serif;font-size:13px;line-height:19px;color:#1d2430;padding:7px 8px;border-top:1px solid #edf0f4;vertical-align:top;';
  v_local timestamp := now() at time zone 'Atlantic/Canary';
  v_dia text := (array['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'])[extract(dow from now() at time zone 'Atlantic/Canary')::int + 1];
  a aviso_diario; s text; ap jsonb; r jsonb; v_filas text; v_n integer; v_web boolean; v_i integer := 0;
  v_titulo text; v_nota text; v_cab text[]; v_tarj text := ''; v_cuerpo text;
begin
  total := 0; errores := 0; claves := '[]'::jsonb;
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  for s, ap in
    select x, null::jsonb from unnest(coalesce(p_secciones, a.secciones)) x
    union all select null, y from jsonb_array_elements(case when p_secciones is null then a.apartados else '[]'::jsonb end) y
  loop
    v_nota := null; v_filas := null;
    if ap is null then
      v_web := s in ('web_sin_marcar', 'web_sin_compra');
      if v_web then select string_agg(n.fila, ''), count(*) into v_filas, v_n from fn_aviso_diario_web(a.id, s) n;
      else select string_agg(n.fila, ''), count(*) into v_filas, v_n from fn_aviso_diario_nuevo(a.id, s) n; end if;
      if v_web and v_n = 0 then continue; end if;
      v_titulo := case s when 'articulos_nuevos' then 'Artículos nuevos, liquidados y con stock' when 'pedidos_liquidados' then 'Pedidos liquidados en GeminisWin'
                         when 'web_sin_marcar' then 'Artículos nuevos liquidados sin marcar para la web'
                         when 'web_sin_compra' then 'En la web sin haberse comprado' else 'Imágenes nuevas de producto' end;
      v_nota := case s when 'web_sin_marcar' then 'Compra ya liquidada en GeminisWin y sin la casilla Web en la ficha. Los que no tienen foto o precio van arriba: no marcarlos todavía. Cada artículo sale hasta que se marque.'
                       when 'web_sin_compra' then 'Con la casilla Web marcada y sin ninguna compra liquidada (sobrepedidos incluidos).' end;
      v_cab := case s when 'articulos_nuevos' then array['Código','Descripción','Stock','Compra']
                      when 'pedidos_liquidados' then array['Compra','Proveedor','Liquidado','Total','Factura']
                      when 'web_sin_marcar' then array['Código','Referencia','Descripción','Proveedor','Compra','Foto','Precio','']
                      when 'web_sin_compra' then array['Código','Referencia','Descripción','Proveedor','Compra','Foto','Precio']
                      else array['Artículo','Descripción','Fichero','Foto'] end;
      v_filas := replace(replace(replace(v_filas, '<td style="', '<TD style="' || c), '<td', '<td style="' || c || '"'), '<TD', '<td');
    else
      v_titulo := ap ->> 'titulo'; v_nota := nullif(ap ->> 'nota', '');
      v_cab := array(select jsonb_array_elements_text(ap -> 'columnas'));
      r := fn_aviso_diario_apartado(a.id, ap, a.creado_por);
      if r ? 'error' then
        errores := errores + 1; v_n := 0;
        v_nota := 'No se ha podido sacar este apartado hoy: ' || (r ->> 'error');
      else
        v_n := (r ->> 'total')::integer;
        select string_agg('<tr>' || (select string_agg('<td style="' || c || case when jsonb_typeof(x.f -> h) = 'number' then 'text-align:right;white-space:nowrap' else '' end || '">'
                 || fn_aviso_diario_valor(x.f -> h) || '</td>', '' order by o) from unnest(v_cab) with ordinality t(h, o)) || '</tr>', '' order by x.n)
          into v_filas from jsonb_array_elements(r -> 'filas') with ordinality x(f, n);
        if v_n > 200 then v_nota := concat_ws(' ', v_nota, 'Se enseñan las 200 primeras de ' || v_n || '.'); end if;
        if nullif(btrim(ap ->> 'clave'), '') is not null then
          claves := claves || coalesce((select jsonb_agg(jsonb_build_object('s', 'x:' || v_titulo, 'c', x -> '__clave')) from jsonb_array_elements(r -> 'filas') x where x ->> '__clave' is not null), '[]'::jsonb);
        end if;
      end if;
    end if;
    total := total + v_n; v_i := v_i + 1;
    if v_n > 0 then
      v_cuerpo := '<tr><td style="padding:0 16px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>'
        || (select string_agg('<th align="left" style="' || f || 'font-size:12px;color:#55606d;background:#f6f8fb;padding:7px 8px">' || fn_html(h) || '</th>', '' order by o) from unnest(v_cab) with ordinality t(h, o))
        || '</tr>' || v_filas || '</table></td></tr>';
    elsif ap is not null and r ? 'error' then v_cuerpo := '';
    else v_cuerpo := '<tr><td style="padding:0 16px 14px;' || f || 'font-size:13px;color:#137333">Nada nuevo.</td></tr>'; end if;
    v_tarj := v_tarj
      || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #dfe5ec;border-left:5px solid '
      || case when ap is not null and r ? 'error' then '#c0392b' else '#1f5fa8' end || ';border-radius:6px;background:#ffffff">'
      || '<tr><td style="padding:14px 16px 8px;' || f || 'font-size:16px;font-weight:bold;color:#14263d">' || v_i || '. ' || fn_html(v_titulo) || ' (' || v_n || ')</td></tr>'
      || case when v_nota is not null then '<tr><td style="padding:0 16px 10px;' || f || 'font-size:13px;line-height:20px;color:#55606d">' || fn_html(v_nota) || '</td></tr>' else '' end
      || v_cuerpo || '</table>';
  end loop;
  if a.persona is not null then
    total := total + (select count(*) from vigilancia_aviso w join incidencia i on i.id = w.incidencia_id
      where i.estado in ('abierta', 'en_curso') and w.cantidad > 0
        and exists (select 1 from unnest(string_to_array(coalesce(w.persona, ''), ' / ')) x where lower(btrim(x)) = lower(a.persona)));
    html := fn_virgilio_informe_html(a.persona, v_tarj);
    return;
  end if;
  html := '<!doctype html><html><body style="margin:0;padding:0;background:#eef2f6">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6"><tr><td align="center" style="padding:20px 10px">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:720px">'
    || '<tr><td style="background:#0f2a4a;border-radius:8px 8px 0 0;padding:18px 20px;' || f || 'color:#ffffff">'
    || '<div style="font-size:20px;font-weight:bold">' || fn_html(a.nombre) || '</div>'
    || '<div style="font-size:13px;opacity:.85;padding-top:2px">' || v_dia || ' ' || to_char(v_local, 'DD/MM/YYYY') || ' · Virgilio</div></td></tr>'
    || '<tr><td style="background:#ffffff;padding:16px 20px;border-bottom:1px solid #dfe5ec;' || f || 'font-size:15px;color:#14263d">'
    || case when total = 0 and errores = 0 then '<b style="color:#137333">Sin novedades.</b>' when total = 1 then 'Hay <b>1</b> novedad.' else 'Hay <b>' || total || '</b> novedades.' end
    || case when errores > 0 then ' <span style="color:#c0392b">Un apartado no se ha podido sacar.</span>' else '' end
    || '</td></tr><tr><td style="padding:18px 0 4px">' || v_tarj || '</td></tr>'
    || '<tr><td style="padding:6px 4px;' || f || 'font-size:11px;line-height:17px;color:#8a94a0">Virgilio solo mira y avisa: nunca cambia nada. Los datos salen del ERP (los de compras y artículos, de su copia de GeminisWin). '
    || 'Para cambiar o quitar este aviso, pídeselo a NEXA.</td></tr></table></td></tr></table></body></html>';
end $$;
revoke all on function public.fn_aviso_diario_cuerpo(bigint, text[]) from public, anon, authenticated;

create or replace function public.fn_aviso_diario_enviar(p_aviso bigint, p_marcar boolean, p_para text[] default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a aviso_diario; s text; c record; v_local timestamp := now() at time zone 'Atlantic/Canary'; v_dest text;
begin
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  select * into c from fn_aviso_diario_cuerpo(a.id);
  if p_marcar then
    foreach s in array a.secciones loop
      if s not in ('web_sin_marcar', 'web_sin_compra') then
        insert into aviso_diario_dado (aviso_id, seccion, clave) select a.id, s, n.clave from fn_aviso_diario_nuevo(a.id, s) n on conflict do nothing;
      end if;
    end loop;
    insert into aviso_diario_dado (aviso_id, seccion, clave)
    select a.id, x ->> 's', x ->> 'c' from jsonb_array_elements(c.claves) x on conflict do nothing;
    if a.solo_si_hay and c.total = 0 and c.errores = 0 then return 0; end if;
  end if;
  foreach v_dest in array coalesce(p_para, a.para) loop
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_dest, a.nombre || ' · ' || to_char(v_local, 'DD/MM') || ' · ' || case when a.persona is not null then case c.total when 0 then 'todo en orden' when 1 then '1 aviso' else c.total || ' avisos' end when c.total = 0 then 'sin novedades' when c.total = 1 then '1 novedad' else c.total || ' novedades' end, c.html, 'aviso_diario',
            coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
  end loop;
  return c.total;
end $$;
revoke all on function public.fn_aviso_diario_enviar(bigint, boolean, text[]) from public, anon, authenticated;

create or replace function public.fn_aviso_diario_pasada()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_local timestamp := now() at time zone 'Atlantic/Canary'; r record; n integer := 0;
begin
  for r in select id from aviso_diario where activo and coalesce(ultimo_envio, date '2000-01-01') < v_local::date
              and extract(isodow from v_local)::smallint = any (dias)
              and v_local::time >= hora and v_local::time < hora + interval '3 hours' loop
    update aviso_diario set ultimo_envio = v_local::date where id = r.id;
    perform fn_aviso_diario_enviar(r.id, true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fn_aviso_diario_pasada() from public, anon, authenticated;

-- Crear o cambiar. En un aviso que ya existe, lo que no se diga se queda como estaba.
drop function if exists public.fn_aviso_diario_poner(text, text, text[], text);
create or replace function public.fn_aviso_diario_poner(p_nombre text, p_para text default null, p_secciones text[] default null, p_hora text default null,
  p_apartados jsonb default null, p_dias integer[] default null, p_solo_si_hay boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a aviso_diario; v_para text[]; v_nuevo boolean; v_mal text; ap jsonb; r jsonb; v_ver text := ''; v_emp text := fn_empleado_actual();
  v_nombres constant text[] := array['lunes','martes','miércoles','jueves','viernes','sábado','domingo'];
begin
  if not fn_es_administrador() then raise exception 'Solo un administrador puede crear avisos por correo.' using errcode = '42501'; end if;
  if nullif(btrim(p_nombre), '') is null then raise exception 'Dale un nombre al aviso.'; end if;
  select * into a from aviso_diario where lower(nombre) = lower(btrim(p_nombre));
  v_nuevo := not found;
  if p_para is not null or v_nuevo then
    select array_agg(distinct lower(btrim(x))) into v_para from regexp_split_to_table(coalesce(p_para, ''), '[,; ]+') x where btrim(x) <> '';
    select x into v_mal from unnest(v_para) x where x !~ '^[^@\s<>"]+@[^@\s<>"]+\.[a-z]{2,}$' limit 1;
    if v_para is null or v_mal is not null then raise exception 'Dime a qué correo va (el que has puesto no vale: %).', coalesce(v_mal, 'ninguno'); end if;
  else v_para := a.para; end if;
  p_secciones := coalesce(p_secciones, a.secciones, '{}');
  p_apartados := coalesce(p_apartados, a.apartados, '[]'::jsonb);
  p_dias := coalesce(p_dias, a.dias::integer[], '{1,2,3,4,5}');
  select x into v_mal from unnest(p_secciones) x where x not in ('articulos_nuevos', 'pedidos_liquidados', 'imagenes_nuevas', 'web_sin_marcar', 'web_sin_compra') limit 1;
  if v_mal is not null then
    raise exception 'Apartados ya hechos: articulos_nuevos, pedidos_liquidados, imagenes_nuevas, web_sin_marcar, web_sin_compra. «%» no es uno de ellos: móntalo tú en p_apartados con su consulta.', v_mal;
  end if;
  if jsonb_typeof(p_apartados) <> 'array' or jsonb_array_length(p_apartados) > 10 then raise exception 'p_apartados es una lista de hasta 10 apartados {titulo, sql, columnas, nota, clave}.'; end if;
  if a.persona is null and cardinality(p_secciones) = 0 and jsonb_array_length(p_apartados) = 0 then raise exception 'El aviso no lleva ningún apartado.'; end if;
  if cardinality(p_dias) = 0 or exists (select 1 from unnest(p_dias) d where d is null or d not between 1 and 7) then raise exception 'p_dias: 1 = lunes … 7 = domingo.'; end if;
  if (select count(distinct x ->> 'titulo') from jsonb_array_elements(p_apartados) x) <> jsonb_array_length(p_apartados) then raise exception 'Cada apartado necesita un título distinto.'; end if;

  if v_nuevo then
    insert into aviso_diario (nombre, para, secciones, hora, creado_por, apartados, dias, solo_si_hay)
    values (btrim(p_nombre), v_para, p_secciones, coalesce(p_hora, '08:00')::time, v_emp, p_apartados, p_dias, coalesce(p_solo_si_hay, false)) returning * into a;
  else  -- las consultas pasan a ir con los permisos de quien lo cambia
    update aviso_diario set para = v_para, secciones = p_secciones, hora = coalesce(p_hora::time, hora), apartados = p_apartados, dias = p_dias,
           solo_si_hay = coalesce(p_solo_si_hay, solo_si_hay), creado_por = v_emp, activo = true, actualizado_en = now() where id = a.id returning * into a;
  end if;

  for ap in select x from jsonb_array_elements(p_apartados) x loop
    if nullif(btrim(ap ->> 'titulo'), '') is null or nullif(btrim(ap ->> 'sql'), '') is null or jsonb_typeof(ap -> 'columnas') is distinct from 'array' or jsonb_array_length(ap -> 'columnas') = 0 then
      raise exception 'Cada apartado lleva titulo, sql y columnas (los nombres que devuelve la consulta, en el orden en que se enseñan).';
    end if;
    if ap ->> 'sql' ~* '(contrase|passw|hash|token|secret|api_key|\mclave_(privada|api))' then raise exception 'Un aviso no puede llevar claves ni contraseñas.'; end if;
    r := fn_aviso_diario_apartado(a.id, ap, v_emp);
    if r ? 'error' then raise exception 'El apartado «%» falla: %', ap ->> 'titulo', r ->> 'error'; end if;
    v_ver := v_ver || format(' · %s: %s ahora mismo', ap ->> 'titulo', r ->> 'total');
  end loop;

  update aviso_diario set web_desde = coalesce(web_desde, (now() at time zone 'Atlantic/Canary')::date)
   where id = a.id and secciones && array['web_sin_marcar', 'web_sin_compra'];
  if v_nuevo then  -- lo de antes de hoy no se cuenta como nuevo
    insert into aviso_diario_dado (aviso_id, seccion, clave)
    select a.id, 'pedidos_liquidados', p.oficina || '-' || p.numero from gw_pedido_proveedor p where p.estado_pedido = 7 and p.fecha_l < current_date
    union select a.id, 'imagenes_nuevas', f.id::text from foto_articulo_nuevo f where f.estado = 'escrita' and f.escrita_en < current_date
    union select a.id, 'articulos_nuevos', l.articulo_codigo from gw_pedido_proveedor_linea l join gw_pedido_proveedor p on p.oficina = l.oficina and p.numero = l.numero
           where p.estado_pedido = 7 and p.fecha_l < current_date and l.articulo_codigo is not null
             and exists (select 1 from articulo_almacen_stock t where t.articulo_codigo = l.articulo_codigo and t.cantidad_actual > 0)
    on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true, 'aviso', format('Hecho: «%s» saldrá a las %s (%s)%s para %s%s.', a.nombre, to_char(a.hora, 'HH24:MI'),
    (select string_agg(v_nombres[d], ', ' order by d) from unnest(a.dias) d), case when a.solo_si_hay then ', solo si hay algo que contar,' else '' end, array_to_string(a.para, ', '), v_ver));
end $$;

-- La prueba va a quien la pide, no a los destinatarios, salvo que se diga otro correo.
create or replace function public.fn_aviso_diario_probar(p_nombre text, p_para text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint; v_n integer; v_para text := lower(nullif(btrim(p_para), ''));
begin
  if not fn_es_administrador() then raise exception 'Solo un administrador puede probar avisos.' using errcode = '42501'; end if;
  select id into v_id from aviso_diario where lower(nombre) = lower(btrim(p_nombre));
  if v_id is null then raise exception 'No hay ningún aviso que se llame «%».', p_nombre; end if;
  if v_para is null then select lower(nullif(btrim(email), '')) into v_para from empleado where codigo = fn_empleado_actual(); end if;
  if v_para is null then raise exception 'Tu ficha de empleado no tiene correo: dime a cuál mando la prueba.'; end if;
  v_n := fn_aviso_diario_enviar(v_id, false, array[v_para]);
  return jsonb_build_object('ok', true, 'aviso', format('Enviada una prueba a %s con %s novedades. No cuenta como dado.', v_para, v_n));
end $$;

drop function if exists public.fn_avisos_diarios();
create function public.fn_avisos_diarios()
returns table(nombre text, para text, hora text, secciones text, activo boolean, ultimo_envio date, dias text, solo_si_hay boolean, apartados jsonb, informe_virgilio_de text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select a.nombre, array_to_string(a.para, ', '), to_char(a.hora, 'HH24:MI'), array_to_string(a.secciones, ', '), a.activo, a.ultimo_envio,
         array_to_string(a.dias, ','), a.solo_si_hay, a.apartados, a.persona
    from aviso_diario a where fn_es_administrador() order by a.activo desc, a.nombre
$$;
revoke all on function public.fn_aviso_diario_poner(text, text, text[], text, jsonb, integer[], boolean), public.fn_aviso_diario_probar(text, text), public.fn_avisos_diarios() from public, anon;
grant execute on function public.fn_aviso_diario_poner(text, text, text[], text, jsonb, integer[], boolean), public.fn_aviso_diario_probar(text, text), public.fn_avisos_diarios() to authenticated;

update nexa_operacion set descripcion = 'Crear o cambiar un aviso automático por correo, con cualquier dato del ERP (Virgilio)',
  notas = 'p_nombre, p_para (correos con coma), p_hora HH:MM, p_dias [1=lunes…7=domingo] (por defecto de lunes a viernes), p_solo_si_hay, p_secciones (ya hechas: articulos_nuevos, pedidos_liquidados, imagenes_nuevas, web_sin_marcar, web_sin_compra) y p_apartados [{titulo, sql, columnas:[nombres que devuelve la consulta, en orden], nota, clave}]. clave = columna que identifica cada fila: con ella cada cosa se cuenta una sola vez; sin ella sale la lista entera cada vez. En el sql: nombres legibles entre comillas dobles (codigo as "Código"), importes con round(x, 2), fechas relativas a current_date (nunca fijas) y order by. En un aviso que ya existe, lo que no se pase se queda igual; p_apartados y p_secciones sustituyen la lista entera. Solo administradores.'
 where codigo = 'funcion:fn_aviso_diario_poner';
update nexa_operacion set notas = 'Sin p_para, la prueba le llega solo a quien la pide.' where codigo = 'funcion:fn_aviso_diario_probar';

update nexa_memoria set texto = 'VIRGILIO, avisos automáticos por correo A DEMANDA: si un administrador pide un aviso, informe o correo que se repita («cada día», «los lunes», «avisa a Luis de…»), NUNCA uses preparar_correo: usa proponer_cambio con fn_aviso_diario_poner (mira antes sus notas con describir_funciones «aviso»). Sale solo, con el diseño del informe de Virgilio, y puede llevar CUALQUIER dato del ERP. Prueba antes la consulta con consultar_bd. Si falta el correo o la hora, pregúntalo. Al crearlo, ofrece una prueba: fn_aviso_diario_probar(nombre), que llega solo a quien la pide.'
 where texto like 'VIRGILIO, avisos diarios por correo%';
insert into nexa_memoria (ambito, texto, usuario_id)
select 'global', 'VIRGILIO, avisos por correo ya montados: «Informe de Virgilio» (el de Rober: avisos de Virgilio, y admite apartados añadidos) y «Novedades para gerencia» (el de Luis). Cada uno se cambia por su nombre, sin tocar el otro: hora, días, destinatarios y apartados, con fn_aviso_diario_poner. Antes de cambiar apartados mira fn_avisos_diarios() y pasa la lista completa. Quitar: fn_aviso_diario_quitar(nombre).', (select usuario_id from nexa_memoria where ambito = 'global' order by id limit 1)
 where not exists (select 1 from nexa_memoria where texto like 'VIRGILIO, avisos por correo ya montados%');

-- El informe que ya recibía Rober pasa a ser un aviso más, con su misma hora y días. El correo sale de su ficha.
insert into aviso_diario (nombre, para, hora, secciones, dias, persona, creado_por, ultimo_envio)
select 'Informe de Virgilio', array[lower(btrim(e.email))], '07:30', '{}', '{1,2,3,4,5,6}', 'Rober', e.codigo, (now() at time zone 'Atlantic/Canary')::date
  from empleado e where e.codigo = 'ROBER' and coalesce(e.email, '') like '%@%'
on conflict (nombre) do nothing;

-- Importes y cantidades con coma decimal, como en el resto.
do $do$
declare v text := pg_get_functiondef('public.fn_aviso_diario_nuevo(bigint,text)'::regprocedure);
begin
  if v not like '%translate(%' then
    v := replace(v, 'trim(to_char(s.stock, ''FM999G990D##''))', 'rtrim(translate(to_char(s.stock, ''FM999,990.##''), ''.,'', '',.''), '','')');
    v := replace(v, 'trim(to_char(p.total, ''FM999G999G990D00''))', 'translate(to_char(p.total, ''FM999,999,990.00''), ''.,'', '',.'')');
    execute v;
  end if;
end $do$;
