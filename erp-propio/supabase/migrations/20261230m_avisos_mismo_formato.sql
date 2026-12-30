-- Todos los correos de Virgilio (informe de Rober, avisos a demanda como el de Luis y avisos urgentes) con el mismo
-- formato: cabecera azul, frase con el total y tarjetas con una lista. Sin tablas de columnas: en el móvil no cabían (Rober, 30/12/2026).

create or replace function public.fn_virgilio_marco(p_titulo text, p_para text, p_intro text, p_cuerpo text, p_pie text)
returns text language sql stable set search_path to 'public', 'pg_temp' as $$
  select '<!doctype html><html><body style="margin:0;padding:0;background:#eef2f6">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6"><tr><td align="center" style="padding:20px 10px">'
    || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px">'
    || '<tr><td style="background:#0f2a4a;border-radius:8px 8px 0 0;padding:18px 20px;font-family:Segoe UI,Arial,sans-serif;color:#ffffff">'
    || '<div style="font-size:20px;font-weight:bold">' || fn_html(p_titulo) || '</div>'
    || '<div style="font-size:13px;opacity:.85;padding-top:2px">'
    || (array['Domingo','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado'])[extract(dow from now() at time zone 'Atlantic/Canary')::int + 1]
    || ' ' || to_char(now() at time zone 'Atlantic/Canary', 'DD/MM/YYYY') || coalesce(' · para ' || fn_html(nullif(p_para, '')), '') || '</div></td></tr>'
    || '<tr><td style="background:#ffffff;padding:16px 20px;border-bottom:1px solid #dfe5ec;font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#14263d">' || p_intro || '</td></tr>'
    || '<tr><td style="padding:18px 0 4px">' || p_cuerpo || '</td></tr>'
    || '<tr><td style="padding:6px 4px;font-family:Segoe UI,Arial,sans-serif;font-size:11px;line-height:17px;color:#8a94a0">' || fn_html(p_pie) || '</td></tr></table></td></tr></table></body></html>'
$$;

-- p_lineas ya viene en HTML; p_titulo y p_nota, en texto.
create or replace function public.fn_virgilio_tarjeta(p_titulo text, p_nota text, p_lineas text[], p_urgente boolean default false, p_vacio text default null)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border:1px solid #dfe5ec;border-left:5px solid '
    || case when p_urgente then '#c0392b' else '#1f5fa8' end || ';border-radius:6px;background:#ffffff">'
    || '<tr><td style="padding:14px 16px 6px;font-family:Segoe UI,Arial,sans-serif;font-size:16px;font-weight:bold;color:#14263d">' || fn_html(p_titulo)
    || case when p_urgente then ' <span style="font-size:11px;font-weight:bold;color:#fff;background:#c0392b;border-radius:3px;padding:2px 6px;vertical-align:middle">URGENTE</span>' else '' end || '</td></tr>'
    || case when coalesce(p_nota, '') <> '' then '<tr><td style="padding:0 16px 10px;font-family:Segoe UI,Arial,sans-serif;font-size:13px;line-height:20px;color:#55606d">' || fn_html(p_nota) || '</td></tr>' else '' end
    || case when cardinality(p_lineas) > 0 then
         '<tr><td style="padding:0 16px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">'
         || (select string_agg('<tr><td style="font-family:Segoe UI,Arial,sans-serif;font-size:13px;line-height:20px;color:#1d2430;padding:7px 10px;border-top:1px solid #edf0f4;background:'
                               || case when o % 2 = 0 then '#f6f8fb' else '#ffffff' end || '">• ' || l || '</td></tr>', '' order by o) from unnest(p_lineas) with ordinality t(l, o))
         || '</table></td></tr>'
       when p_vacio is not null then '<tr><td style="padding:0 16px 14px;font-family:Segoe UI,Arial,sans-serif;font-size:13px;color:#137333">' || fn_html(p_vacio) || '</td></tr>'
       else '' end || '</table>'
$$;

-- Una fila en una línea: «150981 · LÁPIZ BICOLOR · Stock: 6 · Compra: 41-95883». Lleva el nombre de la columna lo que solo no se entiende.
create or replace function public.fn_virgilio_linea(p_cab text[], p_valores text[])
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select string_agg(case when o = 1 or coalesce(p_cab[o], '') = '' then v
                         when t in ('Sí', 'No', '—') or (t ~ '\d' and t !~ '[[:space:]]') or t ~ '^[\d.,:/ %€-]+$'
                           then fn_html(upper(left(replace(p_cab[o], '_', ' '), 1)) || substr(replace(p_cab[o], '_', ' '), 2)) || ': ' || v
                         else v end, '  ·  ' order by o)
    from (select v, o, btrim(regexp_replace(v, '<[^>]*>', '', 'g')) t from unnest(p_valores) with ordinality x(v, o)) y
   where t <> ''
$$;
revoke all on function public.fn_virgilio_marco(text, text, text, text, text), public.fn_virgilio_tarjeta(text, text, text[], boolean, text), public.fn_virgilio_linea(text[], text[]) from public, anon, authenticated;

create or replace function public.fn_aviso_diario_cuerpo(p_aviso bigint, p_secciones text[] default null, out html text, out total integer, out errores integer, out claves jsonb)
returns record language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  a aviso_diario; s text; ap jsonb; r jsonb; v_lineas text[]; v_n integer; v_web boolean; v_i integer := 0; v_base integer := 0; v_error boolean;
  v_titulo text; v_nota text; v_cab text[]; v_tarj text := ''; v_para text;
begin
  total := 0; errores := 0; claves := '[]'::jsonb;
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  if a.persona is not null then  -- sus avisos van delante: los apartados siguen la numeración
    select count(*) into v_base from vigilancia_aviso w join incidencia i on i.id = w.incidencia_id
     where i.estado in ('abierta', 'en_curso') and w.cantidad > 0
       and exists (select 1 from unnest(string_to_array(coalesce(w.persona, ''), ' / ')) x where lower(btrim(x)) = lower(a.persona));
    v_i := v_base;
  end if;
  for s, ap in
    select x, null::jsonb from unnest(coalesce(p_secciones, a.secciones)) x
    union all select null, y from jsonb_array_elements(case when p_secciones is null then a.apartados else '[]'::jsonb end) y
  loop
    v_nota := null; v_lineas := null; v_error := false;
    if ap is null then
      v_web := s in ('web_sin_marcar', 'web_sin_compra');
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
      select array_agg(fn_virgilio_linea(v_cab, c.v) order by t.o), count(*) into v_lineas, v_n
        from (select n.fila, n.o from fn_aviso_diario_nuevo(a.id, s) with ordinality n(clave, fila, o) where not v_web
              union all select n.fila, n.o from fn_aviso_diario_web(a.id, s) with ordinality n(clave, fila, o) where v_web) t
        cross join lateral (select array_agg(m.x[1] order by m.o) v from regexp_matches(t.fila, '<td[^>]*?>(.*?)</td>', 'g') with ordinality m(x, o)) c;
      if v_web and v_n = 0 then continue; end if;
      v_lineas := array(select replace(replace(l, '<b>Listo para marcar</b>', '<b style="color:#137333">Listo para marcar</b>'), '<b>No marcar todavía</b>', '<b style="color:#c0392b">No marcar todavía</b>')
                          from unnest(v_lineas) with ordinality x(l, o) order by o);
    else
      v_titulo := ap ->> 'titulo'; v_nota := nullif(ap ->> 'nota', '');
      v_cab := array(select jsonb_array_elements_text(ap -> 'columnas'));
      r := fn_aviso_diario_apartado(a.id, ap, a.creado_por);
      if r ? 'error' then
        errores := errores + 1; v_n := 0; v_error := true;
        v_nota := 'No se ha podido sacar este apartado hoy: ' || (r ->> 'error');
      else
        v_n := (r ->> 'total')::integer;
        select array_agg(fn_virgilio_linea(v_cab, (select array_agg(coalesce(fn_aviso_diario_valor(x.f -> h), '') order by o) from unnest(v_cab) with ordinality t(h, o))) order by x.n)
          into v_lineas from jsonb_array_elements(r -> 'filas') with ordinality x(f, n);
        if v_n > 200 then v_nota := concat_ws(' ', v_nota, 'Se enseñan las 200 primeras de ' || v_n || '.'); end if;
        if nullif(btrim(ap ->> 'clave'), '') is not null then
          claves := claves || coalesce((select jsonb_agg(jsonb_build_object('s', 'x:' || v_titulo, 'c', x -> '__clave')) from jsonb_array_elements(r -> 'filas') x where x ->> '__clave' is not null), '[]'::jsonb);
        end if;
      end if;
    end if;
    total := total + v_n; v_i := v_i + 1;
    v_tarj := v_tarj || fn_virgilio_tarjeta(v_i || '. ' || v_titulo || case when v_error then '' else ': ' || v_n end, v_nota, v_lineas, v_error, case when v_error then null else 'Nada nuevo.' end);
  end loop;
  if a.persona is not null then
    total := total + v_base;
    html := fn_virgilio_informe_html(a.persona, v_tarj);
    return;
  end if;
  select string_agg(coalesce((select split_part(btrim(e.nombre), ' ', 1) from empleado e where lower(btrim(e.email)) = lower(d) and coalesce(e.activo, true) order by e.codigo limit 1), d), ', ' order by o)
    into v_para from unnest(a.para) with ordinality t(d, o);
  html := fn_virgilio_marco(a.nombre, v_para,
    case when total = 0 and errores = 0 then '<b style="color:#137333">Todo en orden.</b> No hay nada nuevo.'
         when total = 0 then 'No hay nada nuevo.' when total = 1 then 'Tienes <b>1 novedad</b>.' else 'Tienes <b>' || total || ' novedades</b>.' end
    || case when errores > 0 then ' <span style="color:#c0392b">' || case when errores = 1 then 'Un apartado no se ha' else errores || ' apartados no se han' end || ' podido sacar.</span>' else '' end,
    v_tarj, 'Virgilio solo mira y avisa: nunca cambia nada. Los datos salen del ERP (los de compras y artículos, de su copia de GeminisWin). Para cambiar o quitar este aviso, pídeselo a NEXA.');
end $$;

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
            fn_virgilio_marco('Aviso de Virgilio', v_quien, 'Tienes <b>1 aviso urgente</b>.',
              fn_virgilio_tarjeta(p_titulo, null, array(select fn_html(btrim(l)) from unnest(string_to_array(coalesce(p_descripcion, ''), E'\n')) with ordinality x(l, o) where btrim(l) <> '' order by o), true),
              'Está también en «Mis tareas pendientes» del ERP y se cierra solo cuando queda resuelto. Virgilio solo mira y avisa: nunca cambia nada.'),
            'virgilio', coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
