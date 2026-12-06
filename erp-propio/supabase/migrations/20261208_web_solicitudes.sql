-- Formularios de la web nueva (Rober, 6/12/2026: «al pinchar en solicitar presupuesto no se abre nada»).
--
-- Hasta hoy los formularios de la web eran de adorno: «Solicitar presupuesto» no abría nada, «Coste por copia» no
-- enviaba nada y «Contacto» enseñaba «mensaje enviado» SIN mandar nada. Ahora los tres llaman a
-- fn_web_enviar_solicitud, que:
--   1. guarda la petición en web_solicitud (para que no se pierda aunque falle el correo), y
--   2. deja un correo en correo_pendiente para el buzón de la empresa (lo manda «correo-enviar» cada 10 minutos).
-- Rober eligió «aviso por correo» (no al panel de Presupuestos). Buzón: web_ajuste «correo_solicitudes» (privado);
-- si no está, el «Correo remitente» de Archivo → Datos de Empresa.
--
-- Seguridad (la llama cualquiera desde la web, sin sesión):
--   · La web NO lee ni escribe la tabla: solo ejecuta la función (SECURITY DEFINER, comprueba todo).
--   · Trampa anti-robots: un campo oculto que una persona deja vacío. Si viene relleno, se contesta «ok» y no se guarda.
--   · Límite: 3 por correo y hora, y 20 por conexión (IP) y hora. La IP no se guarda: solo su huella (md5).
--   · NO se envía acuse al cliente: si no, cualquiera podría usarnos para mandar correos a quien quisiera.
--   · Textos con tope de longitud y escapados en el HTML del correo.

create table if not exists public.web_solicitud (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('presupuesto', 'contacto', 'coste_copia')),
  nombre text not null,
  empresa text,
  email text not null,
  telefono text,
  mensaje text not null,
  datos jsonb not null default '{}'::jsonb,
  huella_ip text,
  correo_id bigint,
  atendida_en timestamptz,
  atendida_por text,
  creado_en timestamptz not null default now()
);
comment on table public.web_solicitud is 'Web nueva: peticiones de los formularios (presupuesto, contacto, coste por copia). Solo entran por fn_web_enviar_solicitud.';
create index if not exists web_solicitud_creado_idx on public.web_solicitud (creado_en desc);
create index if not exists web_solicitud_email_idx on public.web_solicitud (lower(email), creado_en desc);
create index if not exists web_solicitud_ip_idx on public.web_solicitud (huella_ip, creado_en desc);

alter table public.web_solicitud enable row level security;
drop policy if exists web_solicitud_lee on public.web_solicitud;
create policy web_solicitud_lee on public.web_solicitud for select to authenticated
  using ((select public.fn_puede('/web/contenidos')));
drop policy if exists web_solicitud_atiende on public.web_solicitud;
create policy web_solicitud_atiende on public.web_solicitud for update to authenticated
  using ((select public.fn_puede('/web/contenidos'))) with check ((select public.fn_puede('/web/contenidos')));
revoke all on public.web_solicitud from anon;
drop trigger if exists trg_auditoria_web_solicitud on public.web_solicitud;
create trigger trg_auditoria_web_solicitud after insert or update or delete on public.web_solicitud
  for each row execute function public.fn_auditoria_trigger();

insert into public.web_ajuste (clave, valor, descripcion, publico)
select 'correo_solicitudes', to_jsonb(e.correo_remitente),
       'Buzón al que llegan los formularios de la web (presupuesto, contacto, coste por copia).', false
  from public.empresa e where e.correo_remitente is not null
 order by e.codigo limit 1
on conflict (clave) do nothing;

create or replace function public.fn_web_enviar_solicitud(
  p_tipo text, p_nombre text, p_email text, p_mensaje text,
  p_telefono text default null, p_empresa text default null, p_datos jsonb default '{}'::jsonb, p_trampa text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_tipo text := lower(trim(coalesce(p_tipo, '')));
  v_nombre text := left(trim(coalesce(p_nombre, '')), 120);
  v_email text := lower(left(trim(coalesce(p_email, '')), 160));
  v_tel text := nullif(left(trim(coalesce(p_telefono, '')), 40), '');
  v_emp text := nullif(left(trim(coalesce(p_empresa, '')), 160), '');
  v_msg text := left(trim(coalesce(p_mensaje, '')), 4000);
  v_datos jsonb := case when jsonb_typeof(p_datos) = 'object' and length(p_datos::text) <= 4000 then p_datos else '{}'::jsonb end;
  v_ip text;
  v_huella text;
  v_para text;
  v_id bigint;
  v_correo bigint;
  v_titulo text;
  v_extra text := '';
  k text;
  v text;
begin
  -- Robot: el campo oculto viene relleno. Se contesta como si nada para no darle pistas.
  if coalesce(trim(p_trampa), '') <> '' then
    return jsonb_build_object('ok', true);
  end if;
  if v_tipo not in ('presupuesto', 'contacto', 'coste_copia') then
    return jsonb_build_object('ok', false, 'error', 'Tipo de formulario no válido.');
  end if;
  if length(v_nombre) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Escribe tu nombre.');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    return jsonb_build_object('ok', false, 'error', 'Revisa el correo electrónico: no parece correcto.');
  end if;
  if length(v_msg) < 5 then
    return jsonb_build_object('ok', false, 'error', 'Cuéntanos qué necesitas.');
  end if;

  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1);
  exception when others then v_ip := '';
  end;
  v_huella := case when v_ip <> '' then md5('web_solicitud:' || trim(v_ip)) end;

  if (select count(*) from web_solicitud where lower(email) = v_email and creado_en > now() - interval '1 hour') >= 3
     or (v_huella is not null and (select count(*) from web_solicitud where huella_ip = v_huella and creado_en > now() - interval '1 hour') >= 20) then
    return jsonb_build_object('ok', false, 'error', 'Has enviado varias peticiones seguidas. Espera un rato o llámanos.');
  end if;

  insert into web_solicitud (tipo, nombre, empresa, email, telefono, mensaje, datos, huella_ip)
  values (v_tipo, v_nombre, v_emp, v_email, v_tel, v_msg, v_datos, v_huella)
  returning id into v_id;

  v_para := coalesce((select valor #>> '{}' from web_ajuste where clave = 'correo_solicitudes'),
                     (select correo_remitente from empresa order by codigo limit 1));
  if v_para is not null then
    v_titulo := case v_tipo when 'presupuesto' then 'Petición de presupuesto'
                            when 'coste_copia' then 'Petición de oferta de coste por copia'
                            else 'Mensaje de contacto' end;
    for k, v in select key, value #>> '{}' from jsonb_each(v_datos) loop
      if coalesce(v, '') <> '' then
        v_extra := v_extra || '<tr><td style="padding:3px 12px 3px 0;color:#666">' || public.fn_html_escapar(left(k, 60))
                   || '</td><td>' || public.fn_html_escapar(left(v, 300)) || '</td></tr>';
      end if;
    end loop;
    insert into correo_pendiente (para, asunto, cuerpo_html, origen)
    values (v_para, left('Web: ' || v_titulo || ' de ' || v_nombre || coalesce(' (' || v_emp || ')', ''), 200),
      '<div style="font-family:Arial,sans-serif;font-size:14px">'
      || '<p><b>' || v_titulo || '</b> desde la web nueva (nº ' || v_id || ').</p>'
      || '<table style="font-size:14px;border-collapse:collapse">'
      || '<tr><td style="padding:3px 12px 3px 0;color:#666">Nombre</td><td>' || public.fn_html_escapar(v_nombre) || '</td></tr>'
      || coalesce('<tr><td style="padding:3px 12px 3px 0;color:#666">Empresa</td><td>' || public.fn_html_escapar(v_emp) || '</td></tr>', '')
      || '<tr><td style="padding:3px 12px 3px 0;color:#666">Correo</td><td>' || public.fn_html_escapar(v_email) || '</td></tr>'
      || coalesce('<tr><td style="padding:3px 12px 3px 0;color:#666">Teléfono</td><td>' || public.fn_html_escapar(v_tel) || '</td></tr>', '')
      || v_extra || '</table>'
      || '<p style="white-space:pre-wrap;border-left:3px solid #33b540;padding-left:10px">' || public.fn_html_escapar(v_msg) || '</p>'
      || '<p style="color:#888;font-size:12px">Contesta directamente al correo del cliente. No le hemos enviado ninguna confirmación por correo.</p></div>',
      'web_solicitud')
    returning id into v_correo;
    update web_solicitud set correo_id = v_correo where id = v_id;
  end if;

  return jsonb_build_object('ok', true, 'numero', v_id);
end
$function$;

create or replace function public.fn_html_escapar(t text)
returns text language sql immutable set search_path to 'public' as $$
  select replace(replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;')
$$;

revoke all on function public.fn_web_enviar_solicitud(text, text, text, text, text, text, jsonb, text) from public;
grant execute on function public.fn_web_enviar_solicitud(text, text, text, text, text, text, jsonb, text) to anon, authenticated;
