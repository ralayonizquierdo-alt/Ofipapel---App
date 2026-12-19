-- App de reparto: entrada con PIN más segura.
--
--  · PIN fácil (1111, 1234, 1212, un año…): no se admite, y quien ya lo tenga tiene que cambiarlo al entrar.
--    Oficina y Caja: mínimo 6 cifras (si hoy tienen menos, la app se lo pide al entrar).
--  · Probar PIN desde fuera: cada bloqueo dura más que el anterior (15 min, 1 h, 4 h, 24 h). Se olvida tras 7 días sin fallos.
--  · Bloquear a un compañero desde fuera: cada móvil en el que ya se ha entrado bien queda como «conocido» y lleva su propia
--    cuenta de fallos. Lo que falle un desconocido no deja fuera al repartidor en su móvil de siempre.
--  · Sesiones: «Salir» cierra de verdad; cambiar el PIN cierra las demás; al volver a entrar en un móvil se cierra la anterior
--    de ese móvil; un repartidor deshabilitado no entra ni sigue dentro.
--
-- Orden: PRIMERO esta migración y DESPUÉS la web. La app antigua sigue funcionando con esta base; la nueva necesita la migración.

-- ------------------------------------------------------------ Columnas y tabla nuevas
alter table public.repartidor_pin
  add column if not exists nivel_bloqueo smallint not null default 0,
  add column if not exists ultimo_fallo timestamptz;

alter table public.reparto_app_sesion
  add column if not exists aparato text,
  -- Cerrada a mano. No se toca caduca_en: titular_en_otra lo usa para saber si el repartidor ha entrado hoy, y salir de la app
  -- no debe dejar sus pedidos «libres» para los compañeros.
  add column if not exists cerrada_en timestamptz,
  -- Entró con un PIN que hay que cambiar: esta sesión solo sirve para cambiarlo.
  add column if not exists solo_cambio boolean not null default false;
create index if not exists reparto_app_sesion_repartidor_idx on public.reparto_app_sesion (repartidor_codigo);
create index if not exists reparto_app_sesion_aparato_idx on public.reparto_app_sesion (aparato) where aparato is not null;

-- Fallos en el PIN de Fichaje: con 10, Fichaje deja de abrir el reparto (fichar sigue igual).
alter table public.fichaje_pin
  add column if not exists fallos_total smallint not null default 0,
  add column if not exists ultimo_fallo timestamptz,
  add column if not exists reparto_cerrado boolean not null default false;

-- Móviles en los que cada repartidor ya ha entrado bien. Se guarda la huella de la clave del móvil, no la clave.
create table if not exists public.reparto_app_aparato (
  repartidor_codigo text not null references public.repartidor (codigo) on delete cascade,
  aparato text not null,
  fallos smallint not null default 0,
  nivel_bloqueo smallint not null default 0,
  bloqueado_hasta timestamptz,
  ultimo_fallo timestamptz,
  creado_en timestamptz not null default now(),
  usado_en timestamptz not null default now(),
  primary key (repartidor_codigo, aparato)
);
alter table public.reparto_app_aparato enable row level security;
revoke all on public.reparto_app_aparato from public, anon, authenticated;

-- ------------------------------------------------------------ Piezas privadas
create or replace function reparto_privado.pin_facil(p_pin text)
returns boolean language sql immutable set search_path to 'pg_catalog' as $function$
  select p_pin is null
      or p_pin ~ '^([0-9])\1+$'            -- 1111
      or p_pin ~ '^([0-9]{2,4})\1+$'       -- 1212, 123123
      or p_pin ~ '^(19|20)[0-9]{2}$'       -- un año
      or p_pin in ('2580', '0852')         -- la columna del medio del teclado
      or position(p_pin in '012345678901234567890') > 0
      or position(p_pin in '098765432109876543210') > 0
$function$;

-- Cifras mínimas: 6 en oficina y Caja (ven todas las rutas y liquidan), 4 en los repartidores.
create or replace function reparto_privado.pin_minimo(p_rep text)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select case when exists (select 1 from repartidor_pin where repartidor_codigo = p_rep and (supervisor or solo_caja)) then 6 else 4 end
$function$;

-- Por qué no vale un PIN nuevo (null = vale).
create or replace function reparto_privado.pin_pega(p_rep text, p_pin text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select case
    when p_pin is null or p_pin !~ '^[0-9]{4,8}$' then 'El PIN nuevo tiene que tener de 4 a 8 cifras.'
    when length(p_pin) < reparto_privado.pin_minimo(p_rep) then 'En oficina y Caja el PIN tiene que tener al menos 6 cifras.'
    when reparto_privado.pin_facil(p_pin) or p_pin = p_rep then 'Ese PIN es demasiado fácil: elige otro.'
  end
$function$;

create or replace function reparto_privado.bloqueo_dura(p_nivel integer)
returns interval language sql immutable set search_path to 'pg_catalog' as $function$
  select case when p_nivel <= 1 then interval '15 minutes' when p_nivel = 2 then interval '1 hour'
              when p_nivel = 3 then interval '4 hours' else interval '24 hours' end
$function$;

-- Huella del móvil (null si la app es antigua o manda algo raro).
create or replace function reparto_privado.aparato_huella(p_aparato text)
returns text language sql immutable set search_path to 'pg_catalog' as $function$
  select case when length(p_aparato) between 32 and 100 then encode(sha256(convert_to(p_aparato, 'UTF8')), 'hex') end
$function$;

create or replace function reparto_privado.aparato_conocido(p_rep text, p_huella text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select exists (select 1 from reparto_app_aparato
                  where repartidor_codigo = p_rep and aparato = p_huella and usado_en > now() - interval '90 days')
$function$;

create or replace function reparto_privado.pin_bloqueado_hasta(p_rep text, p_huella text)
returns timestamptz language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select case when reparto_privado.aparato_conocido(p_rep, p_huella)
              then (select bloqueado_hasta from reparto_app_aparato where repartidor_codigo = p_rep and aparato = p_huella)
              else (select bloqueado_hasta from repartidor_pin where repartidor_codigo = p_rep) end
$function$;

-- Apunta un fallo en la cuenta del móvil conocido o, si no lo es, en la general. Devuelve hasta cuándo queda bloqueado (o null).
create or replace function reparto_privado.pin_fallo(p_rep text, p_huella text)
returns timestamptz language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_hasta timestamptz;
begin
  if reparto_privado.aparato_conocido(p_rep, p_huella) then
    update reparto_app_aparato a set
        fallos = case when a.fallos + 1 >= 5 then 0 else a.fallos + 1 end,
        nivel_bloqueo = n.nivel + case when a.fallos + 1 >= 5 then 1 else 0 end,
        bloqueado_hasta = case when a.fallos + 1 >= 5 then now() + reparto_privado.bloqueo_dura(n.nivel + 1) end,
        ultimo_fallo = now()
      from (select aparato, case when ultimo_fallo > now() - interval '7 days' then least(nivel_bloqueo, 100) else 0 end nivel
              from reparto_app_aparato where repartidor_codigo = p_rep and aparato = p_huella) n
     where a.repartidor_codigo = p_rep and a.aparato = n.aparato
    returning a.bloqueado_hasta into v_hasta;
  else
    update repartidor_pin p set
        fallos = case when p.fallos + 1 >= 5 then 0 else p.fallos + 1 end,
        nivel_bloqueo = n.nivel + case when p.fallos + 1 >= 5 then 1 else 0 end,
        bloqueado_hasta = case when p.fallos + 1 >= 5 then now() + reparto_privado.bloqueo_dura(n.nivel + 1) end,
        ultimo_fallo = now()
      from (select repartidor_codigo, case when ultimo_fallo > now() - interval '7 days' then least(nivel_bloqueo, 100) else 0 end nivel
              from repartidor_pin where repartidor_codigo = p_rep) n
     where p.repartidor_codigo = n.repartidor_codigo
    returning p.bloqueado_hasta into v_hasta;
  end if;
  return v_hasta;
end $function$;

create or replace function reparto_privado.espera_texto(p_hasta timestamptz)
returns text language sql stable set search_path to 'pg_catalog' as $function$
  select case when p_hasta - now() > interval '90 minutes' then ceil(extract(epoch from p_hasta - now()) / 3600)::int || ' horas'
              else greatest(ceil(extract(epoch from p_hasta - now()) / 60)::int, 1) || ' min' end
$function$;

revoke all on function reparto_privado.pin_facil(text), reparto_privado.pin_minimo(text), reparto_privado.pin_pega(text, text),
  reparto_privado.bloqueo_dura(integer), reparto_privado.aparato_huella(text), reparto_privado.aparato_conocido(text, text),
  reparto_privado.pin_bloqueado_hasta(text, text), reparto_privado.pin_fallo(text, text), reparto_privado.espera_texto(timestamptz)
  from public, anon, authenticated;

-- ------------------------------------------------------------ Sesión: cerrada, de cambio de PIN o deshabilitado = fuera
create or replace function reparto_privado.sesion(p_token uuid)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare v text;
begin
  select s.repartidor_codigo into v
    from reparto_app_sesion s join repartidor r on r.codigo = s.repartidor_codigo
   where s.token = p_token and s.caduca_en > now() and s.cerrada_en is null and not s.solo_cambio and not coalesce(r.deshabilitado, false);
  if v is null then raise exception 'sesion_caducada' using errcode = '28000', hint = 'Vuelve a entrar con tu PIN.'; end if;
  perform set_config('erp.origen', 'App reparto · ' || v, true);
  if coalesce((select supervisor from repartidor_pin where repartidor_codigo = v), false) then
    perform set_config('erp.solo_ver', '1', true);
  end if;
  return v;
end $function$;

-- ------------------------------------------------------------ Entrar
-- Se quita la versión de 3 parámetros: con las dos a la vez la API no sabría a cuál llamar. La app antigua, que manda 3, entra en esta.
drop function if exists public.fn_app_rep_login(text, text, text);
create or replace function public.fn_app_rep_login(p_repartidor text, p_pin text, p_dispositivo text default null, p_aparato text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $function$
declare p repartidor_pin; v_token uuid; v_nombre text; v_huella text := reparto_privado.aparato_huella(p_aparato);
  v_hasta timestamptz; v_min integer; v_cambiar boolean; v_motivo text;
begin
  select * into p from repartidor_pin where repartidor_codigo = p_repartidor for update;
  if not found or exists (select 1 from repartidor where codigo = p_repartidor and deshabilitado) then
    raise exception 'Este repartidor no tiene PIN: pídelo en la oficina.';
  end if;
  v_hasta := reparto_privado.pin_bloqueado_hasta(p_repartidor, v_huella);
  if v_hasta > now() then
    raise exception 'Demasiados intentos. Espera % o pide ayuda en la oficina.', reparto_privado.espera_texto(v_hasta);
  end if;
  if p_pin is null or extensions.crypt(p_pin, p.pin_hash) <> p.pin_hash then
    v_hasta := reparto_privado.pin_fallo(p_repartidor, v_huella);
    return jsonb_build_object('ok', false, 'error',
      case when v_hasta > now() then 'PIN incorrecto. Bloqueado ' || reparto_privado.espera_texto(v_hasta) || '.' else 'PIN incorrecto.' end);
  end if;

  v_min := reparto_privado.pin_minimo(p_repartidor);
  v_motivo := case when p.debe_cambiar then 'primera_vez'
                   when reparto_privado.pin_facil(p_pin) or p_pin = p_repartidor then 'facil'
                   when length(p_pin) < v_min then 'corto' end;
  v_cambiar := v_motivo is not null;

  if v_huella is not null then
    -- En este móvil entra otra vez (o entra otro): la sesión anterior del mismo móvil ya no hace falta.
    update reparto_app_sesion set cerrada_en = now() where aparato = v_huella and cerrada_en is null and caduca_en > now();
    insert into reparto_app_aparato (repartidor_codigo, aparato) values (p_repartidor, v_huella)
    on conflict (repartidor_codigo, aparato) do update set fallos = 0, nivel_bloqueo = 0, bloqueado_hasta = null, usado_en = now();
  end if;
  -- La cuenta general: solo se ponen a cero los fallos sueltos. El nivel se olvida a los 7 días, no porque entre el dueño:
  -- si no, quien prueba desde fuera tendría intentos nuevos cada mañana.
  if p.bloqueado_hasta is null or p.bloqueado_hasta <= now() then
    update repartidor_pin set fallos = 0, bloqueado_hasta = null where repartidor_codigo = p_repartidor;
  end if;
  if not v_cambiar then
    update fichaje_pin fp set fallos_total = 0, reparto_cerrado = false
      from fichaje_empleado fe
     where fe.repartidor_codigo = p_repartidor and fp.empleado_codigo = fe.empleado_codigo and (fp.fallos_total <> 0 or fp.reparto_cerrado);
  end if;

  insert into reparto_app_sesion (repartidor_codigo, dispositivo, aparato, solo_cambio)
  values (p_repartidor, left(p_dispositivo, 200), v_huella, v_cambiar) returning token into v_token;
  select coalesce(nullif(nombre_corto, ''), nombre) into v_nombre from repartidor where codigo = p_repartidor;
  return jsonb_build_object('ok', true, 'token', v_token, 'repartidor', p_repartidor, 'nombre', v_nombre,
                            'puede_cambiar_ruta', p.puede_cambiar_ruta, 'fichaje_persona', p.fichaje_persona, 'supervisor', p.supervisor,
                            'debe_cambiar', v_cambiar, 'motivo', v_motivo, 'min_cifras', v_min, 'solo_caja', p.solo_caja);
end $function$;
revoke all on function public.fn_app_rep_login(text, text, text, text) from public;
grant execute on function public.fn_app_rep_login(text, text, text, text) to anon, authenticated, service_role;

-- ------------------------------------------------------------ Salir
-- No falla nunca: si el token ya no vale, no hay nada que cerrar.
create or replace function public.fn_app_rep_salir(p_token uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  update reparto_app_sesion set cerrada_en = now() where token = p_token and cerrada_en is null;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.fn_app_rep_salir(uuid) from public;
grant execute on function public.fn_app_rep_salir(uuid) to anon, authenticated, service_role;

-- ------------------------------------------------------------ Cambiar el PIN desde la app
create or replace function public.fn_app_rep_cambiar_pin(p_token uuid, p_actual text, p_nuevo text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $function$
declare v_rep text; v_huella text; p repartidor_pin; v_hasta timestamptz; v_pega text;
begin
  -- Aquí sí vale la sesión «solo para cambiar el PIN», que reparto_privado.sesion rechaza.
  select s.repartidor_codigo, s.aparato into v_rep, v_huella
    from reparto_app_sesion s join repartidor r on r.codigo = s.repartidor_codigo
   where s.token = p_token and s.caduca_en > now() and s.cerrada_en is null and not coalesce(r.deshabilitado, false);
  if v_rep is null then raise exception 'sesion_caducada' using errcode = '28000', hint = 'Vuelve a entrar con tu PIN.'; end if;
  perform set_config('erp.origen', 'App reparto · ' || v_rep, true);

  select * into p from repartidor_pin where repartidor_codigo = v_rep for update;
  if not found then raise exception 'Este repartidor no tiene PIN: pídelo en la oficina.'; end if;
  v_hasta := reparto_privado.pin_bloqueado_hasta(v_rep, v_huella);
  if v_hasta > now() then raise exception 'Demasiados intentos. Espera %.', reparto_privado.espera_texto(v_hasta); end if;
  if p_actual is null or extensions.crypt(p_actual, p.pin_hash) <> p.pin_hash then
    perform reparto_privado.pin_fallo(v_rep, v_huella);
    return jsonb_build_object('ok', false, 'error', 'El PIN actual no es correcto.');
  end if;
  if p_nuevo = p_actual then return jsonb_build_object('ok', false, 'error', 'El PIN nuevo tiene que ser distinto del actual.'); end if;
  v_pega := reparto_privado.pin_pega(v_rep, p_nuevo);
  if v_pega is not null then return jsonb_build_object('ok', false, 'error', v_pega); end if;

  update repartidor_pin set pin_hash = extensions.crypt(p_nuevo, extensions.gen_salt('bf')), debe_cambiar = false, actualizado_en = now()
   where repartidor_codigo = v_rep;
  -- PIN nuevo: fuera las demás sesiones y los demás móviles conocidos. Esta sigue.
  update reparto_app_sesion set cerrada_en = now() where repartidor_codigo = v_rep and token <> p_token and cerrada_en is null and caduca_en > now();
  update reparto_app_sesion set solo_cambio = false where token = p_token and solo_cambio;
  delete from reparto_app_aparato where repartidor_codigo = v_rep and aparato is distinct from v_huella;
  return jsonb_build_object('ok', true);
end $function$;

-- ------------------------------------------------------------ La oficina pone un PIN
create or replace function public.fn_repartidor_pin_poner(p_repartidor text, p_pin text, p_puede_cambiar_ruta boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare v_pega text;
begin
  if not (fn_puede('/repartidores') or fn_puede('/repartos')) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if not exists (select 1 from repartidor where codigo = p_repartidor) then raise exception 'No existe ese repartidor.'; end if;
  v_pega := reparto_privado.pin_pega(p_repartidor, p_pin);
  if v_pega is not null then raise exception '%', v_pega; end if;
  insert into repartidor_pin (repartidor_codigo, pin_hash, puede_cambiar_ruta)
  values (p_repartidor, extensions.crypt(p_pin, extensions.gen_salt('bf')), coalesce(p_puede_cambiar_ruta, false))
  on conflict (repartidor_codigo) do update set pin_hash = excluded.pin_hash, puede_cambiar_ruta = excluded.puede_cambiar_ruta,
    fallos = 0, bloqueado_hasta = null, nivel_bloqueo = 0, ultimo_fallo = null, actualizado_en = now();
  update reparto_app_sesion set caduca_en = now() where repartidor_codigo = p_repartidor and caduca_en > now();
  delete from reparto_app_aparato where repartidor_codigo = p_repartidor;
  return jsonb_build_object('ok', true);
end $function$;

-- La lista de PIN de la oficina enseña también cifras mínimas y si alguien está probando PIN desde fuera.
create or replace function public.fn_repartidores_app()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select case when fn_puede('/repartidores') or fn_puede('/repartos') then coalesce(jsonb_agg(jsonb_build_object(
           'codigo', r.codigo, 'nombre', coalesce(nullif(r.nombre_corto, ''), r.nombre), 'con_pin', p.repartidor_codigo is not null,
           'puede_cambiar_ruta', coalesce(p.puede_cambiar_ruta, false),
           'min_cifras', case when p.supervisor or p.solo_caja then 6 else 4 end,
           'bloqueos', case when p.ultimo_fallo > now() - interval '7 days' then p.nivel_bloqueo else 0 end)
           order by coalesce(nullif(r.nombre_corto, ''), r.nombre)), '[]'::jsonb) end
    from repartidor r left join repartidor_pin p on p.repartidor_codigo = r.codigo
   where not coalesce(r.deshabilitado, false) $function$;

-- ------------------------------------------------------------ La otra puerta: Fichaje → «Mi reparto»
-- Fichar no cambia (mismo bloqueo de 15 min). Lo que se corta es que Fichaje abra el reparto cuando alguien ha estado probando
-- PIN (10 fallos) o el PIN es fácil. Se recupera entrando una vez en /repartidor con el PIN de reparto.
create or replace function fichaje_privado.pin_ok(p_emp text, p_pin text)
returns boolean language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare p fichaje_pin; v_total integer;
begin
  select * into p from fichaje_pin where empleado_codigo = p_emp for update;
  if not found then raise exception 'No tienes PIN de fichaje: pídelo en la oficina.'; end if;
  if p.bloqueado_hasta > now() then
    raise exception 'Demasiados intentos. Espera % min o pide ayuda en la oficina.', ceil(extract(epoch from p.bloqueado_hasta - now()) / 60)::int;
  end if;
  if p_pin is not null and extensions.crypt(p_pin, p.pin_hash) = p.pin_hash then
    update fichaje_pin set fallos = 0, bloqueado_hasta = null where empleado_codigo = p_emp and (fallos <> 0 or bloqueado_hasta is not null);
    if reparto_privado.pin_facil(p_pin) then perform set_config('fichaje.sin_reparto', '1', true); end if;
    return true;
  end if;
  v_total := case when p.ultimo_fallo > now() - interval '7 days' then least(p.fallos_total, 1000) else 0 end + 1;
  update fichaje_pin set fallos = case when fallos + 1 >= 5 then 0 else fallos + 1 end,
                         bloqueado_hasta = case when fallos + 1 >= 5 then now() + interval '15 minutes' else bloqueado_hasta end,
                         fallos_total = v_total, ultimo_fallo = now(), reparto_cerrado = reparto_cerrado or v_total >= 10
   where empleado_codigo = p_emp;
  return false;
end $function$;

create or replace function fichaje_privado.panel(p_emp text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_dia date := fichaje_privado.hoy(); v_estado text := fichaje_privado.estado(p_emp, v_dia); v_rep text; v_token uuid;
begin
  select repartidor_codigo into v_rep from fichaje_empleado where empleado_codigo = p_emp;
  if v_rep is not null and v_estado = 'trabajando' and coalesce(current_setting('fichaje.sin_reparto', true), '') <> '1'
     and not exists (select 1 from fichaje_pin fp where fp.empleado_codigo = p_emp
                        and (fp.provisional or fp.reparto_cerrado or fp.pin_hash = extensions.crypt('1234', fp.pin_hash)))
     -- Oficina y Caja entran siempre con su propio PIN.
     and not exists (select 1 from repartidor_pin rp where rp.repartidor_codigo = v_rep and (rp.supervisor or rp.solo_caja)) then
    insert into reparto_app_sesion (repartidor_codigo, dispositivo) values (v_rep, 'Fichaje') returning token into v_token;
  end if;
  return jsonb_build_object(
    'ok', true, 'empleado', p_emp,
    'nombre', (select coalesce(nullif(nombre_corto, ''), nombre) from empleado where codigo = p_emp),
    'estado', v_estado, 'siguientes', to_jsonb(fichaje_privado.siguientes(v_estado)),
    'hoy', coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'en', en, 'origen', origen) order by en, id)
                       from fichaje_evento where empleado_codigo = p_emp and dia = v_dia and anulado_por is null), '[]'::jsonb),
    -- Semana en curso (lunes a hoy), para el resumen de horas de «Mi fichaje».
    'semana', coalesce((select jsonb_agg(jsonb_build_object('tipo', tipo, 'en', en, 'dia', dia) order by en, id)
                          from fichaje_evento where empleado_codigo = p_emp and anulado_por is null
                           and dia between date_trunc('week', v_dia)::date and v_dia), '[]'::jsonb),
    'repartidor', v_rep, 'reparto_token', v_token);
end $function$;
