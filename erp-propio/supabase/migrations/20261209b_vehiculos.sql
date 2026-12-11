-- Vehículos de reparto (Rober, 9/12/2026): ficha con matrícula y vencimientos (ITV, seguro, revisión, renting),
-- vehículo habitual por ruta y por repartidor, y vehículo de cada reparto (se pone solo al generarlo: el del
-- repartidor y, si no tiene, el de la ruta; se puede cambiar ese día en Control de Repartos o en la app).
-- Sin kilómetros por ahora.

create table if not exists public.vehiculo (
  codigo text primary key,
  matricula text not null,
  descripcion text,
  tipo text not null default 'furgoneta' check (tipo in ('furgoneta', 'turismo', 'camion', 'moto', 'otro')),
  carga_kg numeric,
  volumen_m3 numeric,
  propiedad text not null default 'propio' check (propiedad in ('propio', 'renting', 'alquiler')),
  renting_empresa text,
  renting_hasta date,
  itv_hasta date,
  seguro_compania text,
  seguro_poliza text,
  seguro_hasta date,
  revision_proxima date,
  deshabilitado boolean not null default false,
  observaciones text,
  imagen_url text,
  imagen_modo smallint,
  actualizado_en timestamptz not null default now()
);
create unique index if not exists vehiculo_matricula_uk on public.vehiculo (upper(regexp_replace(matricula, '[^A-Za-z0-9]', '', 'g')));

alter table public.vehiculo enable row level security;
drop policy if exists autenticados_leen_vehiculo on public.vehiculo;
create policy autenticados_leen_vehiculo on public.vehiculo for select to authenticated using (true);
drop policy if exists permiso_alta_vehiculo on public.vehiculo;
create policy permiso_alta_vehiculo on public.vehiculo for insert to authenticated with check ((select fn_puede('/vehiculos')));
drop policy if exists permiso_modifica_vehiculo on public.vehiculo;
create policy permiso_modifica_vehiculo on public.vehiculo for update to authenticated using ((select fn_puede('/vehiculos'))) with check ((select fn_puede('/vehiculos')));
drop policy if exists permiso_borra_vehiculo on public.vehiculo;
create policy permiso_borra_vehiculo on public.vehiculo for delete to authenticated using ((select fn_puede('/vehiculos')));

drop trigger if exists trg_auditoria_vehiculo on public.vehiculo;
create trigger trg_auditoria_vehiculo after insert or update or delete on public.vehiculo for each row execute function fn_auditoria_trigger();

create or replace function public.fn_vehiculo_actualizado() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin new.actualizado_en := now(); new.matricula := upper(btrim(new.matricula)); return new; end $$;
drop trigger if exists trg_vehiculo_actualizado on public.vehiculo;
create trigger trg_vehiculo_actualizado before insert or update on public.vehiculo for each row execute function fn_vehiculo_actualizado();

-- Vehículo habitual
alter table public.ruta_reparto add column if not exists vehiculo_codigo text references public.vehiculo (codigo) on update cascade on delete set null;
alter table public.repartidor add column if not exists vehiculo_codigo text references public.vehiculo (codigo) on update cascade on delete set null;
-- Vehículo de cada reparto. vehiculo_manual: alguien lo eligió a mano (no se pisa al cambiar repartidor o ruta).
alter table public.reparto add column if not exists vehiculo_codigo text references public.vehiculo (codigo) on update cascade on delete set null;
alter table public.reparto add column if not exists vehiculo_manual boolean not null default false;
alter table public.reparto add column if not exists vehiculo_confirmado_en timestamptz;
create index if not exists reparto_vehiculo_idx on public.reparto (vehiculo_codigo) where vehiculo_codigo is not null;

create or replace function public.fn_reparto_vehiculo_defecto() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('erp.vehiculo_auto', true), '') = '1' then
    new.vehiculo_manual := false; return new;
  end if;
  if tg_op = 'INSERT' then
    if new.vehiculo_codigo is not null then new.vehiculo_manual := true; return new; end if;
  elsif new.vehiculo_codigo is distinct from old.vehiculo_codigo then
    if new.vehiculo_codigo is not null then new.vehiculo_manual := true; return new; end if;
    -- Borrado a mano: vuelve al automático.
  elsif old.vehiculo_manual or (new.repartidor_codigo is not distinct from old.repartidor_codigo and new.ruta_codigo is not distinct from old.ruta_codigo) then
    return new;
  end if;
  new.vehiculo_codigo := reparto_privado.vehiculo_defecto(new.repartidor_codigo, new.ruta_codigo);
  new.vehiculo_manual := false;
  return new;
end $$;

create or replace function reparto_privado.vehiculo_defecto(p_rep text, p_ruta text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select r.vehiculo_codigo from repartidor r join vehiculo v on v.codigo = r.vehiculo_codigo and not v.deshabilitado where r.codigo = p_rep),
    (select r.vehiculo_codigo from ruta_reparto r join vehiculo v on v.codigo = r.vehiculo_codigo and not v.deshabilitado where r.codigo = p_ruta))
$$;

drop trigger if exists trg_reparto_vehiculo on public.reparto;
create trigger trg_reparto_vehiculo before insert or update of vehiculo_codigo, repartidor_codigo, ruta_codigo on public.reparto
  for each row execute function fn_reparto_vehiculo_defecto();

-- Si cambia el vehículo habitual de una ruta o repartidor, los repartos abiertos de hoy en adelante que no
-- se eligieron a mano se ponen al día.
create or replace function public.fn_vehiculo_habitual_cambiado() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.vehiculo_codigo is not distinct from old.vehiculo_codigo then return new; end if;
  perform set_config('erp.vehiculo_auto', '1', true);
  update reparto r set vehiculo_codigo = reparto_privado.vehiculo_defecto(r.repartidor_codigo, r.ruta_codigo)
   where r.estado = 2 and not r.vehiculo_manual and r.fecha >= fn_app_rep_hoy()
     and (case when tg_table_name = 'repartidor' then r.repartidor_codigo else r.ruta_codigo end) = new.codigo
     and r.vehiculo_codigo is distinct from reparto_privado.vehiculo_defecto(r.repartidor_codigo, r.ruta_codigo);
  perform set_config('erp.vehiculo_auto', '', true);
  return new;
end $$;
drop trigger if exists trg_vehiculo_habitual on public.repartidor;
create trigger trg_vehiculo_habitual after update of vehiculo_codigo on public.repartidor for each row execute function fn_vehiculo_habitual_cambiado();
drop trigger if exists trg_vehiculo_habitual on public.ruta_reparto;
create trigger trg_vehiculo_habitual after update of vehiculo_codigo on public.ruta_reparto for each row execute function fn_vehiculo_habitual_cambiado();

-- Permiso de menú (mismos roles que Rutas de Reparto)
insert into public.permiso (codigo, descripcion, modulo, tipo, orden)
values ('/vehiculos', 'Vehículos', 'Ventas', 'menu', 10)
on conflict (codigo) do nothing;
insert into public.rol_permiso (rol_id, permiso_codigo)
select rol_id, '/vehiculos' from public.rol_permiso where permiso_codigo = '/rutas-reparto'
on conflict do nothing;

-- Avisos de vencimiento
insert into public.parametro (clave, valor, descripcion)
values ('vehiculo.avisos', '{"dias": 15, "correos": ["ventas@ofipapelsl.com"], "avisar": ["Rober"]}'::jsonb,
        'Vehículos: días de antelación para avisar de ITV, seguro, revisión y fin de renting; correos y personas a las que se asigna la tarea.')
on conflict (clave) do nothing;

create table if not exists public.vehiculo_aviso (
  vehiculo_codigo text not null references public.vehiculo (codigo) on update cascade on delete cascade,
  tipo text not null,
  fecha date not null,
  avisado_en timestamptz not null default now(),
  primary key (vehiculo_codigo, tipo, fecha)
);
alter table public.vehiculo_aviso enable row level security;
drop policy if exists autenticados_leen_vehiculo_aviso on public.vehiculo_aviso;
create policy autenticados_leen_vehiculo_aviso on public.vehiculo_aviso for select to authenticated using (true);

create or replace function public.fn_vehiculo_avisos() returns integer
language plpgsql security definer set search_path = public, pg_temp as $f$
declare
  cfg jsonb := coalesce((select valor from parametro where clave = 'vehiculo.avisos'), '{}'::jsonb);
  v_hoy date := (now() at time zone 'Atlantic/Canary')::date;
  v_n int; v_txt text; v_html text; v_asunto text; v_email text;
begin
  create temp table if not exists _vaviso (vehiculo_codigo text, matricula text, descripcion text, tipo text, fecha date) on commit drop;
  truncate _vaviso;
  insert into _vaviso
  select v.codigo, v.matricula, v.descripcion, t.tipo, t.fecha
    from vehiculo v
   cross join lateral (values ('ITV', v.itv_hasta), ('Seguro', v.seguro_hasta), ('Revisión', v.revision_proxima), ('Fin de renting', v.renting_hasta)) t(tipo, fecha)
   where not v.deshabilitado and t.fecha is not null
     and t.fecha <= v_hoy + coalesce((cfg ->> 'dias')::int, 15)
     and not exists (select 1 from vehiculo_aviso a where a.vehiculo_codigo = v.codigo and a.tipo = t.tipo and a.fecha = t.fecha);
  select count(*) into v_n from _vaviso;
  if v_n = 0 then return 0; end if;

  select string_agg(format('· %s %s: %s el %s%s', matricula, coalesce('(' || nullif(descripcion, '') || ')', ''), tipo,
                           to_char(fecha, 'DD/MM/YYYY'), case when fecha < v_hoy then ' (YA VENCIDO)' else format(' (faltan %s días)', fecha - v_hoy) end), E'\n' order by fecha),
         string_agg(format('<tr><td style="padding:2px 10px"><b>%s</b> %s</td><td style="padding:2px 10px">%s</td><td style="padding:2px 10px;%s">%s</td></tr>',
                           matricula, coalesce(descripcion, ''), tipo, case when fecha < v_hoy then 'color:#b00020;font-weight:bold' else '' end,
                           to_char(fecha, 'DD/MM/YYYY')), '' order by fecha)
    into v_txt, v_html from _vaviso;
  v_asunto := format('Vehículos: %s vencimiento%s próximo%s', v_n, case when v_n > 1 then 's' else '' end, case when v_n > 1 then 's' else '' end);
  v_html := '<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px"><p>Vencimientos de vehículos de reparto:</p><table style="border-collapse:collapse">'
            || v_html || '</table><p style="color:#555">Al renovar, cambia la fecha en Ventas → Vehículos y no se vuelve a avisar.</p></div>';

  for v_email in select btrim(c.v) from jsonb_array_elements_text(cfg -> 'correos') c(v) where btrim(c.v) like '%@%'
                 union
                 select (select e.email from empleado e
                          where lower(split_part(btrim(e.nombre), ' ', 1)) = lower(q) and coalesce(e.activo, true) and coalesce(e.email, '') like '%@%'
                          order by (e.codigo = upper(q)) desc, e.codigo limit 1)
                   from jsonb_array_elements_text(coalesce(cfg -> 'avisar', '["Rober"]'::jsonb)) q
                  where jsonb_array_length(coalesce(cfg -> 'correos', '[]'::jsonb)) = 0 loop
    continue when v_email is null;
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_email, v_asunto, v_html, 'vehiculo_avisos',
            coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
  end loop;

  insert into incidencia (tipo, titulo, descripcion, pantalla, prioridad, estado, reportado_por, asignado)
  values ('tarea', v_asunto, v_txt || E'\n\nRenueva y pon la nueva fecha en Ventas → Vehículos; después cierra esta tarea.', '/vehiculos',
          case when exists (select 1 from _vaviso where fecha < v_hoy + 3) then 'alta' else 'normal' end, 'abierta', 'Avisos de vehículos',
          (select string_agg(initcap(t), ' / ') from jsonb_array_elements_text(coalesce(cfg -> 'avisar', '["Rober"]'::jsonb)) t));

  insert into vehiculo_aviso (vehiculo_codigo, tipo, fecha) select vehiculo_codigo, tipo, fecha from _vaviso on conflict do nothing;
  return v_n;
end $f$;
revoke all on function public.fn_vehiculo_avisos() from public, anon, authenticated;

do $$ begin perform cron.unschedule('erp_vehiculo_avisos'); exception when others then null; end $$;
select cron.schedule('erp_vehiculo_avisos', '5 7 * * *', 'select public.fn_vehiculo_avisos()');

-- ── App de reparto: ver y confirmar/cambiar el vehículo (sin kilómetros) ──
create or replace function public.fn_app_rep_vehiculos(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return jsonb_build_object(
    'habitual', (select vehiculo_codigo from repartidor where codigo = v_rep),
    'lista', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'matricula', matricula, 'descripcion', descripcion) order by matricula)
                         from vehiculo where not deshabilitado), '[]'::jsonb));
end $$;

create or replace function public.fn_app_rep_vehiculo(p_token uuid, p_vehiculo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token); v_n int;
begin
  if p_vehiculo is null or not exists (select 1 from vehiculo where codigo = p_vehiculo and not deshabilitado) then
    return jsonb_build_object('ok', false, 'error', 'Ese vehículo no existe o está dado de baja.');
  end if;
  perform set_config('erp.origen', 'App reparto · ' || v_rep || ' · vehículo', true);
  update reparto set vehiculo_codigo = p_vehiculo, vehiculo_confirmado_en = now()
   where estado = 2 and repartidor_codigo = v_rep and fecha <= fn_app_rep_hoy() and not oculto;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'repartos', v_n,
    'matricula', (select matricula from vehiculo where codigo = p_vehiculo));
end $$;
grant execute on function public.fn_app_rep_vehiculos(uuid), public.fn_app_rep_vehiculo(uuid, text) to anon, authenticated;

-- Vehículo en la lista de repartos de la app y en la pantalla de seguimiento (TV)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_app_rep_repartos(uuid)'::regprocedure);
  if position('''vehiculo''' in d) = 0 then
    d := replace(d, '''manana'', r.fecha > fn_app_rep_hoy(),',
                 '''manana'', r.fecha > fn_app_rep_hoy(), ''vehiculo'', (select matricula from vehiculo where codigo = r.vehiculo_codigo), ''vehiculo_codigo'', r.vehiculo_codigo, ''vehiculo_confirmado'', r.vehiculo_confirmado_en is not null,');
    if position('''vehiculo''' in d) = 0 then raise exception 'fn_app_rep_repartos: no se encontró dónde añadir el vehículo'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('reparto_privado.seguimiento(date)'::regprocedure);
  if position('''vehiculo''' in d) = 0 then
    d := replace(d, '''ruta_nombre'', coalesce(rr.descripcion, r.ruta_codigo), ''repartidor'', r.repartidor_codigo,',
                 '''ruta_nombre'', coalesce(rr.descripcion, r.ruta_codigo), ''repartidor'', r.repartidor_codigo, ''vehiculo'', (select matricula from vehiculo where codigo = r.vehiculo_codigo),');
    if position('''vehiculo''' in d) = 0 then raise exception 'seguimiento: no se encontró dónde añadir el vehículo'; end if;
    execute d;
  end if;
end $$;

-- Cambiar el vehículo de un reparto desde Control de Repartos (null = vuelve al automático).
create or replace function public.fn_reparto_cambiar_vehiculo(p_tienda text, p_numero bigint, p_vehiculo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_mat text;
begin
  if not fn_puede('/repartos') then raise exception 'Sin permiso de Repartos.' using errcode = '42501'; end if;
  if p_vehiculo is not null and not exists (select 1 from vehiculo where codigo = p_vehiculo) then raise exception 'Ese vehículo no existe.'; end if;
  update reparto set vehiculo_codigo = p_vehiculo where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if not found then raise exception 'No existe el reparto.'; end if;
  select v.matricula into v_mat from reparto r left join vehiculo v on v.codigo = r.vehiculo_codigo where r.tienda_terminal_codigo = p_tienda and r.numero = p_numero;
  return jsonb_build_object('matricula', v_mat);
end $$;
grant execute on function public.fn_reparto_cambiar_vehiculo(text, bigint, text) to authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('reparto_privado.seguimiento(date)'::regprocedure);
  if position('''vehiculo_codigo''' in d) = 0 then
    d := replace(d, '''vehiculo'', (select matricula from vehiculo where codigo = r.vehiculo_codigo),',
                 '''vehiculo'', (select matricula from vehiculo where codigo = r.vehiculo_codigo), ''vehiculo_codigo'', r.vehiculo_codigo,');
    if position('''vehiculo_codigo''' in d) = 0 then raise exception 'seguimiento: no se encontró el vehículo'; end if;
    execute d;
  end if;
end $$;
