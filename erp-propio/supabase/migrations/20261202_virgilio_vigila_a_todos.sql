-- Virgilio vigila que los demás hacen su trabajo y nada se cae (Rober, 2/12/2026: «incluido el bot de WhatsApp»).
-- Se amplía su función 3 («que el sistema funcione»): mismos avisos (tarea + correo a Rober), nuevas comprobaciones.
--
--   Ya miraba: espejo de GeminisWin · puente del reparto · tareas del servidor (pg_cron) · listados diarios de Gemma ·
--              errores de E-milio.
--   Nuevo:
--   · E-milio parado: ningún buzón leído en 40 min.
--   · Correos atascados: sin salir tras 30 min o con 3+ intentos fallidos (presupuestos, avisos, recordatorios…).
--   · Copias a la red (PC de Rober, «Copiar tarifas del correo»): facturas/tarifas/plantillas sin copiar tras 2 h (L–V).
--   · Envío de presupuestos (PC de Rober): sin latido en 25 min en horario de oficina (desde que el programa nuevo lo mande).
--   · Gemma y Sr. Puente: notas o encargos sin atender (L–V desde las 10:30: las de la víspera, ya; las del día, a las 4 h).
--   · Encargos de NEXA sin terminar en 24 h.
--   · Bot de WhatsApp (Whacimara, otro servidor): cada pasada le pregunta a su comprobación de salud
--     (/.netlify/functions/whatsapp-salud, parámetro vigilante.whatsapp_salud_url) y avisa si no contesta o dice que
--     algo falla (token de Meta caducado, pausa general, fallos al contestar…). Sin URL en el parámetro, no se mira.
--   · Y quién vigila al vigilante: una tarea aparte cada 30 min escribe a Rober si Virgilio lleva 30 min sin pasar o
--     da error (como mucho un correo cada 4 h).

-- Latido del programa de presupuestos del PC.
alter table reparto_privado.puente_presupuestos add column if not exists ultimo_latido timestamptz;
alter table reparto_privado.puente_presupuestos add column if not exists latido_pendientes integer;
alter table reparto_privado.puente_presupuestos add column if not exists latido_equipo text;

create or replace function public.fn_presupuestos_latido(p_pendientes integer, p_equipo text)
returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
  update reparto_privado.puente_presupuestos set ultimo_latido = now(), latido_pendientes = p_pendientes, latido_equipo = nullif(p_equipo, '')
   where id = (select min(id) from reparto_privado.puente_presupuestos)
$$;
revoke all on function public.fn_presupuestos_latido(integer, text) from public, anon, authenticated;
grant execute on function public.fn_presupuestos_latido(integer, text) to service_role;

-- Sonda del bot de WhatsApp (pg_net es asíncrono: en cada pasada se lee la respuesta de la anterior y se lanza otra).
create table if not exists public.vigilancia_sonda (
  clave text primary key,
  peticion_id bigint,
  pedida_en timestamptz,
  ultima_ok timestamptz,
  ultimo_estado text
);
alter table public.vigilancia_sonda enable row level security;
revoke all on public.vigilancia_sonda from anon, authenticated;

insert into public.parametro (clave, valor) values ('vigilante.whatsapp_salud_url', 'null'::jsonb) on conflict (clave) do nothing;

create or replace function public.fn_virgilio_sonda_whatsapp()
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_url text := (select valor #>> '{}' from parametro where clave = 'vigilante.whatsapp_salud_url');
  s vigilancia_sonda; r record; v_problema text; j jsonb;
begin
  if coalesce(v_url, '') = '' then return null; end if;
  select * into s from vigilancia_sonda where clave = 'whatsapp';
  if found and s.peticion_id is not null then
    select status_code, content, timed_out, error_msg into r from net._http_response where id = s.peticion_id;
    if found then
      if r.status_code = 200 then
        begin j := r.content::jsonb; exception when others then j := null; end;
        if j is null then v_problema := 'El bot de WhatsApp contesta algo raro a la comprobación de salud.';
        elsif not coalesce((j->>'ok')::boolean, false) then
          v_problema := 'Bot de WhatsApp: ' || coalesce((select string_agg(x, ' ') from jsonb_array_elements_text(j->'problemas') x), 'dice que algo falla.');
        end if;
      else
        v_problema := format('El bot de WhatsApp no responde bien (%s).', coalesce(r.status_code::text, case when r.timed_out then 'sin respuesta' else left(coalesce(r.error_msg, 'error'), 80) end));
      end if;
      update vigilancia_sonda set ultima_ok = case when v_problema is null then now() else ultima_ok end, ultimo_estado = coalesce(v_problema, 'ok') where clave = 'whatsapp';
    elsif s.pedida_en < now() - interval '15 minutes' then
      v_problema := 'El bot de WhatsApp no ha contestado a la comprobación de salud.';
      update vigilancia_sonda set ultimo_estado = v_problema where clave = 'whatsapp';
    else
      v_problema := nullif(s.ultimo_estado, 'ok');
    end if;
  end if;
  insert into vigilancia_sonda (clave, peticion_id, pedida_en)
  values ('whatsapp', net.http_get(url := v_url, timeout_milliseconds := 20000), now())
  on conflict (clave) do update set peticion_id = excluded.peticion_id, pedida_en = excluded.pedida_en;
  return v_problema;
end $$;
revoke all on function public.fn_virgilio_sonda_whatsapp() from public, anon, authenticated;

create or replace function public.fn_virgilio_sistema_extra()
returns table(problema text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with ahora as (select now() at time zone 'Atlantic/Canary' as h),
  oficina as (select extract(isodow from h) <= 5 and h::time between '08:30' and '19:30' as si from ahora)
  -- E-milio parado
  select 'E-milio no lee el correo desde el ' || to_char(max(v.ultima_pasada) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') || '.'
    from correo_vigilancia v join agente a on a.codigo = 'correo_proveedores' and a.activo
  having coalesce(max(v.ultima_pasada), '-infinity') < now() - interval '40 minutes'
  union all
  -- Correos atascados
  select format('Hay %s correos del ERP sin salir (el más antiguo, «%s», del %s). %s', count(*), left(min(asunto), 60),
                to_char(min(creado_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), coalesce('Error: ' || left(max(error), 120), ''))
    from correo_pendiente where enviado_en is null and (intentos >= 3 or creado_en < now() - interval '30 minutes')
  having count(*) > 0
  union all
  -- Copias a la red sin hacer (programa del PC de Rober)
  select format('Hay %s documentos de proveedores sin copiar a la carpeta de red desde hace más de 2 h (¿tarea «Copiar tarifas del correo» del PC de Rober parada?).', count(*))
    from correo_proveedor_documento, oficina
   where oficina.si and nombre_ordenado is not null and copiado_en is null and tipo in ('tarifa', 'factura', 'plantilla')
     and creado_en < now() - interval '2 hours' and creado_en > now() - interval '7 days'
  having count(*) > 0
  union all
  -- Envío de presupuestos (PC de Rober)
  select 'El envío de presupuestos a los comerciales está parado: el PC de Rober no da señal desde el '
         || to_char(p.ultimo_latido at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') || ' (¿apagado o sesión cerrada?).'
    from reparto_privado.puente_presupuestos p, oficina
   where oficina.si and p.id = (select min(id) from reparto_privado.puente_presupuestos)
     and p.ultimo_latido is not null and p.ultimo_latido < now() - interval '25 minutes'
  union all
  -- Gemma / Sr. Puente sin atender sus notas
  select format('%s lleva más de 4 horas sin atender %s nota%s (la más antigua, del %s). ¿Su PC está apagado o su tarea parada?',
                case n.para when 'gemma' then 'Gemma (PC de Rober)' else 'El Sr. Puente (PC de Mónica)' end, count(*), case when count(*) = 1 then '' else 's' end,
                to_char(min(n.creado_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'))
    from coordinacion_notas n, oficina, ahora
   where oficina.si and ahora.h::time >= '10:30' and n.leido_en is null and n.para in ('gemma', 'sr-puente')
     and n.creado_en < now() - interval '2 hours' and n.creado_en > now() - interval '7 days'
     -- las de la víspera, en cuanto ha pasado su primera pasada del día; las del día, a las 4 horas
     and (n.creado_en < (date_trunc('day', ahora.h) + time '09:00') at time zone 'Atlantic/Canary' or n.creado_en < now() - interval '4 hours')
   group by n.para
  union all
  -- Encargos de NEXA sin terminar
  select format('%s encargo%s de NEXA a %s sin terminar desde hace más de un día.', count(*), case when count(*) = 1 then '' else 's' end, a.nombre)
    from agente_orden o join agente a on a.codigo = o.agente
   where o.estado = 'pendiente' and o.pedida_en < now() - interval '24 hours' and o.pedida_en > now() - interval '14 days'
   group by a.nombre
$$;
revoke all on function public.fn_virgilio_sistema_extra() from public, anon, authenticated;

-- Engancharlo en la función 3 de la pasada (mismo aviso «sistema»).
do $$
declare d text := pg_get_functiondef('public.fn_virgilio_pasada'::regproc);
begin
  if position('fn_virgilio_sistema_extra' in d) = 0 then
    d := replace(d,
      'select coalesce(array_agg(problema), ''{}'') into v_sis from fn_virgilio_sistema() where fn_virgilio_activa(''sistema'');',
      'select coalesce(array_agg(problema), ''{}'') into v_sis from (select problema from fn_virgilio_sistema() union all select problema from fn_virgilio_sistema_extra()) t where fn_virgilio_activa(''sistema'') and problema is not null;' || E'\n' ||
      '    if fn_virgilio_activa(''sistema'') then declare v_wa text := fn_virgilio_sonda_whatsapp(); begin if v_wa is not null then v_sis := v_sis || v_wa; end if; end; end if;');
    if position('fn_virgilio_sistema_extra' in d) = 0 then raise exception 'No encuentro dónde enganchar las comprobaciones nuevas'; end if;
    execute d;
  end if;
end $$;

-- Quién vigila al vigilante.
create or replace function public.fn_vigilar_al_vigilante()
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a agente; v_ult timestamptz := (select (valor #>> '{}')::timestamptz from parametro where clave = 'vigilante.alarma_propia_en');
begin
  select * into a from agente where codigo = 'vigilante';
  if not found or not a.activo then return; end if;  -- parado a propósito: no se avisa
  if coalesce(a.ultima_pasada, '-infinity') > now() - interval '30 minutes' and a.ultimo_error is null then return; end if;
  if v_ult is not null and v_ult > now() - interval '4 hours' then return; end if;
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
  select e.email, 'Virgilio se ha parado',
         '<p style="font-family:Arial,sans-serif">Virgilio, el vigilante del ERP, ' ||
         case when a.ultimo_error is not null then 'da error en su pasada: ' || replace(replace(left(a.ultimo_error, 300), '&', '&amp;'), '<', '&lt;')
              else 'no pasa desde el ' || coalesce(to_char(a.ultima_pasada at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), 'principio') end ||
         '. Mientras siga así no avisará de nada. Díselo a Claude Code.</p>',
         'vigilar_vigilante', 'compras@ofipapelsl.com'
    from empleado e where e.codigo = 'ROBER' and coalesce(e.email, '') like '%@%';
  insert into parametro (clave, valor) values ('vigilante.alarma_propia_en', to_jsonb(now())) on conflict (clave) do update set valor = excluded.valor;
end $$;
revoke all on function public.fn_vigilar_al_vigilante() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'erp_vigilar_al_vigilante') then
    perform cron.schedule('erp_vigilar_al_vigilante', '19,49 * * * *', 'select public.fn_vigilar_al_vigilante()');
  end if;
end $$;

update public.agente_funcion
   set texto = '3. Que todo funcione y cada uno haga su trabajo: el espejo de GeminisWin, el puente del reparto, las tareas automáticas, '
            || 'E-milio, el envío de correos y de presupuestos, las copias a la red, Gemma, el Sr. Puente, los encargos de NEXA y el bot de WhatsApp. Si algo se para, aviso.',
       actualizado_en = now()
 where agente = 'vigilante' and clave = 'sistema';
