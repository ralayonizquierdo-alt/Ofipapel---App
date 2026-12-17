-- Informe diario de Virgilio: «Estado de los agentes» con TODOS los agentes y puentes,
-- no solo Virgilio, E-milio y el bot de WhatsApp.
-- Solo lee. Cada fila: nombre · Funcionando / Parado (con la última señal).

create or replace function public.fn_virgilio_estado_extra(f text)
returns text
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v text := '';
  h timestamp := now() at time zone 'Atlantic/Canary';
  noche boolean := (now() at time zone 'Atlantic/Canary')::time < '07:20';
  t timestamptz;
  v_ok boolean;
  n int;
  g record;
  c record;

  -- una fila de la tabla
  fila text := '<tr><td style="' || f || 'font-size:13px;padding:5px 0;color:#1d2430">%s</td><td style="' || f
            || 'font-size:13px;padding:5px 0;text-align:right;color:%s">%s</td></tr>';
  verde text := '#137333';
  rojo  text := '#c0392b';
begin
  -- Espejo de GeminisWin (empieza sobre las 5:50)
  select max(en) into t from espejo_gw_pasada;
  v_ok := t > now() - interval '2 hours';
  v := v || format(fila, 'Espejo de GeminisWin', case when v_ok then verde else rojo end,
       case when v_ok then 'Funcionando' else 'Parado desde ' || coalesce(to_char(t at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—') end);

  -- Sr. Puente: reparto (trabaja de 7:00 a 21:00)
  select max(en) into t from reparto_gw_pasada;
  v_ok := t > now() - interval '45 minutes' or (noche and t > now() - interval '11 hours');
  v := v || format(fila, 'Sr. Puente · reparto', case when v_ok then verde else rojo end,
       case when v_ok then 'Funcionando' else 'Parado desde ' || coalesce(to_char(t at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—') end);

  -- Sr. Puente: presupuestos y pedidos hacia GeminisWin (latido)
  select max(ultimo_latido) into t from reparto_privado.puente_presupuestos;
  if t is not null then
    v_ok := t > now() - interval '45 minutes' or (noche and t > now() - interval '11 hours');
    v := v || format(fila, 'Sr. Puente · GeminisWin', case when v_ok then verde else rojo end,
         case when v_ok then 'Funcionando' else 'Parado desde ' || to_char(t at time zone 'Atlantic/Canary', 'DD/MM HH24:MI') end);
  end if;

  -- Puente de contabilidad (última carga recibida y volcada)
  select * into c from cn_carga order by id desc limit 1;
  if found then
    v_ok := c.estado = 'completa' and coalesce((c.volcado->>'ok')::boolean, true) and c.error is null;
    v := v || format(fila, 'Puente de contabilidad', case when v_ok then verde else rojo end,
         case when v_ok then 'Última carga ' else 'Con error · ' end
         || coalesce(to_char(coalesce(c.terminada_en, c.empezada_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—'));
  end if;

  -- Gemma (PC de Rober): alguna pasada buena en el último día laborable
  select max(en) into t from agente_actividad a where a.agente = 'geminis_pc' and a.ok;
  v_ok := t > now() - (case when extract(isodow from h) = 1 then interval '74 hours' else interval '26 hours' end);
  v := v || format(fila, 'Gemma', case when v_ok then verde else rojo end,
       case when v_ok then 'Funcionando · ' else 'Sin señal desde ' end
       || coalesce(to_char(t at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—'));

  -- Fotógrafo: su tarea automática corre cada 10 minutos
  select * into g from agente where codigo = 'fotografo';
  select max(r.start_time) into t from cron.job_run_details r join cron.job j on j.jobid = r.jobid
   where j.jobname = 'erp_fotografo_emparejar' and r.status = 'succeeded';
  v_ok := g.ultimo_error is null and t > now() - interval '40 minutes';
  v := v || format(fila, 'Fotógrafo', case when v_ok then verde else rojo end,
       case when v_ok then 'Funcionando'
            when g.ultimo_error is not null then 'Con error'
            else 'Parado desde ' || coalesce(to_char(t at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'), '—') end);

  -- Envío de correos
  select count(*) into n from correo_pendiente where enviado_en is null and creado_en < now() - interval '30 minutes';
  v := v || format(fila, 'Envío de correos', case when n = 0 then verde else rojo end,
       case when n = 0 then 'Funcionando' else n || ' sin enviar' end);

  -- Tareas automáticas del servidor
  select count(*) into n from cron.job_run_details where start_time > now() - interval '24 hours' and status = 'failed';
  v := v || format(fila, 'Tareas automáticas', case when n = 0 then verde else rojo end,
       case when n = 0 then 'Funcionando' else n || ' fallos en 24 h' end);

  return v;
end $fn$;

revoke all on function public.fn_virgilio_estado_extra(text) from public, anon, authenticated;

-- Engancharla al informe, justo antes de montar el correo.
do $do$
declare d text := pg_get_functiondef('public.fn_virgilio_informe_html'::regproc);
        ancla text := E'\n  return ''<!doctype html>';
begin
  if position('fn_virgilio_estado_extra' in d) > 0 then return; end if;
  if position(ancla in d) = 0 then raise exception 'No encuentro dónde enganchar el estado de los agentes'; end if;
  execute replace(d, ancla, E'\n  v_estado := v_estado || fn_virgilio_estado_extra(f);' || ancla);
end $do$;
