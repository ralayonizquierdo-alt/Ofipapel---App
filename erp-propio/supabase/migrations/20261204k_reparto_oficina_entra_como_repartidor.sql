-- OFICINA entra como repartidor (Rober, 4/12/2026): con la entrada «OFICINA» de la app de reparto se puede abrir
-- cualquier ruta abierta y verla exactamente como la ve el repartidor, para revisar cómo está programado todo.
--  · No se le asigna la ruta aunque la abra (reparto() no la toma ni exige ser el dueño).
--  · No guarda nada de lo que haga como repartidor: entregar, comprobar, ordenar, traspasos, teléfono, fichar, GPS…
--    Lo frena un trigger en las tablas del reparto mientras la sesión es de un supervisor (erp.solo_ver).
--  · Lo que la oficina YA hacía sigue funcionando (cambiar de ruta, validar, caja): esas funciones marcan erp.oficina.

-- 1) La sesión de un supervisor queda «solo para mirar».
create or replace function reparto_privado.sesion(p_token uuid)
returns text
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v text;
begin
  select repartidor_codigo into v from reparto_app_sesion where token = p_token and caduca_en > now();
  if v is null then raise exception 'sesion_caducada' using errcode = '28000', hint = 'Vuelve a entrar con tu PIN.'; end if;
  perform set_config('erp.origen', 'App reparto · ' || v, true);
  if coalesce((select supervisor from repartidor_pin where repartidor_codigo = v), false) then
    perform set_config('erp.solo_ver', '1', true);
  end if;
  return v;
end $function$;

-- 2) Abrir una ruta: al supervisor nunca se le asigna ni se le exige ser el dueño.
create or replace function reparto_privado.reparto(p_rep text, p_tienda text, p_numero integer)
returns reparto
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r reparto;
begin
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found then raise exception 'Ese reparto no existe.'; end if;
  if r.estado <> 2 then raise exception 'Ese reparto ya está cerrado.'; end if;
  if coalesce((select supervisor from repartidor_pin where repartidor_codigo = p_rep), false) then
    return r;
  end if;
  if r.repartidor_codigo is null then
    if coalesce((select prueba from repartidor_pin where repartidor_codigo = p_rep), false) and coalesce(r.ruta_codigo, '') not in ('99', '11') then
      raise exception 'Un repartidor de prueba no puede coger una ruta real.';
    end if;
    update reparto set repartidor_codigo = p_rep where tienda_terminal_codigo = p_tienda and numero = p_numero;
    r.repartidor_codigo := p_rep;
  elsif r.repartidor_codigo <> p_rep and not reparto_privado.comparte(p_tienda, p_numero, p_rep) then
    raise exception 'Esta ruta la lleva otro repartidor (%).', coalesce((select nombre_corto from repartidor where codigo = r.repartidor_codigo), r.repartidor_codigo);
  end if;
  return r;
end $function$;

-- 3) Freno: con la sesión de oficina, nada de lo que hace un repartidor se guarda.
create or replace function public.fn_trg_reparto_solo_ver() returns trigger
language plpgsql set search_path to 'public' as $function$
begin
  if current_setting('erp.solo_ver', true) = '1' and coalesce(current_setting('erp.oficina', true), '') <> '1' then
    raise exception 'Modo oficina: estás viendo la ruta como un repartidor. No se guarda nada.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $function$;

do $$
declare t text;
begin
  foreach t in array array['reparto', 'reparto_linea', 'reparto_traspaso', 'reparto_posicion', 'reparto_cambio_ruta',
                           'reparto_cliente_telefono', 'reparto_orden_recordado', 'reparto_compartido', 'reparto_liquidacion',
                           'reparto_aviso_leido', 'reparto_gps_estado', 'fichaje_evento'] loop
    execute format('drop trigger if exists trg_%s_solo_ver on public.%I', t, t);
    execute format('create trigger trg_%s_solo_ver before insert or update or delete on public.%I
                      for each row execute function public.fn_trg_reparto_solo_ver()', t, t);
  end loop;
end $$;

-- 4) Lo que la oficina sí hace (cambiar de ruta, validar, liquidar, deshacer liquidación) se sigue guardando.
do $$
declare f regprocedure; d text;
begin
  foreach f in array array['public.fn_app_rep_oficina_cambiar_ruta(uuid,text,integer,text,integer,text,integer,text)',
                           'public.fn_app_rep_validar(uuid,text,bigint,text,bigint)',
                           'public.fn_app_rep_liquidar(uuid,jsonb,numeric,text,numeric)',
                           'public.fn_app_rep_liquidacion_anular(uuid,bigint)']::regprocedure[] loop
    d := pg_get_functiondef(f);
    if position('erp.oficina' in d) = 0 then
      d := regexp_replace(d, E'\nbegin\n', E'\nbegin\n  perform set_config(''erp.oficina'', ''1'', true);\n');
      execute d;
    end if;
  end loop;
end $$;
