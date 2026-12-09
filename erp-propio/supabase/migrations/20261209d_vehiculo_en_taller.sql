-- Vehículo en el taller (Rober, 9/12/2026): el vehículo va con el repartidor (su habitual), pero a veces cambia,
-- p. ej. si el suyo entra al taller. «En taller» lo quita de las listas y del automático; los repartos abiertos que
-- lo llevaban se quedan sin vehículo para que el repartidor elija otro en la app al fichar. Al volver, lo recuperan.

alter table public.vehiculo add column if not exists en_taller boolean not null default false;

create or replace function reparto_privado.vehiculo_defecto(p_rep text, p_ruta text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select r.vehiculo_codigo from repartidor r join vehiculo v on v.codigo = r.vehiculo_codigo and not v.deshabilitado and not v.en_taller where r.codigo = p_rep),
    (select r.vehiculo_codigo from ruta_reparto r join vehiculo v on v.codigo = r.vehiculo_codigo and not v.deshabilitado and not v.en_taller where r.codigo = p_ruta))
$$;

create or replace function public.fn_vehiculo_no_disponible() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.en_taller or new.deshabilitado) and not (old.en_taller or old.deshabilitado) then
    perform set_config('erp.vehiculo_auto', '1', true);
    update reparto r set vehiculo_codigo = reparto_privado.vehiculo_defecto(r.repartidor_codigo, r.ruta_codigo), vehiculo_confirmado_en = null
     where r.estado = 2 and r.fecha >= fn_app_rep_hoy() and r.vehiculo_codigo = new.codigo;
    perform set_config('erp.vehiculo_auto', '', true);
  elsif not (new.en_taller or new.deshabilitado) and (old.en_taller or old.deshabilitado) then
    perform set_config('erp.vehiculo_auto', '1', true);
    update reparto r set vehiculo_codigo = reparto_privado.vehiculo_defecto(r.repartidor_codigo, r.ruta_codigo)
     where r.estado = 2 and r.fecha >= fn_app_rep_hoy() and not r.vehiculo_manual and r.vehiculo_codigo is null
       and reparto_privado.vehiculo_defecto(r.repartidor_codigo, r.ruta_codigo) = new.codigo;
    perform set_config('erp.vehiculo_auto', '', true);
  end if;
  return new;
end $$;
drop trigger if exists trg_vehiculo_no_disponible on public.vehiculo;
create trigger trg_vehiculo_no_disponible after update of en_taller, deshabilitado on public.vehiculo for each row execute function fn_vehiculo_no_disponible();

create or replace function public.fn_app_rep_vehiculos(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return jsonb_build_object(
    'habitual', (select vehiculo_codigo from repartidor where codigo = v_rep),
    'habitual_taller', (select v.matricula from repartidor r join vehiculo v on v.codigo = r.vehiculo_codigo where r.codigo = v_rep and v.en_taller),
    'lista', coalesce((select jsonb_agg(jsonb_build_object('codigo', codigo, 'matricula', matricula, 'descripcion', descripcion) order by matricula)
                         from vehiculo where not deshabilitado and not en_taller), '[]'::jsonb));
end $$;

create or replace function public.fn_app_rep_vehiculo(p_token uuid, p_vehiculo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token); v_n int;
begin
  if p_vehiculo is null or not exists (select 1 from vehiculo where codigo = p_vehiculo and not deshabilitado and not en_taller) then
    return jsonb_build_object('ok', false, 'error', 'Ese vehículo no existe, está de baja o en el taller.');
  end if;
  perform set_config('erp.origen', 'App reparto · ' || v_rep || ' · vehículo', true);
  update reparto set vehiculo_codigo = p_vehiculo, vehiculo_confirmado_en = now()
   where estado = 2 and repartidor_codigo = v_rep and fecha <= fn_app_rep_hoy() and not oculto;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'repartos', v_n, 'matricula', (select matricula from vehiculo where codigo = p_vehiculo));
end $$;
