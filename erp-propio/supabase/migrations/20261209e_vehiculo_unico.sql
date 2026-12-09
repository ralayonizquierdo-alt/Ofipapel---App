-- Un mismo vehículo no lo pueden tener dos repartidores (Rober, 9/12/2026):
-- 1) como habitual, solo un repartidor por vehículo;
-- 2) en el día, un vehículo no puede ir en repartos abiertos de dos repartidores distintos con la misma fecha
--    (una ruta compartida es un solo reparto: no cuenta). Si el choque sale del automático, el reparto se queda
--    sin vehículo (lo elige el repartidor en la app); si alguien lo elige a mano, se le dice quién lo lleva.

create unique index if not exists repartidor_vehiculo_uk on public.repartidor (vehiculo_codigo) where vehiculo_codigo is not null;

create or replace function public.fn_reparto_vehiculo_unico() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_quien text;
begin
  if new.vehiculo_codigo is null or new.estado <> 2 or new.repartidor_codigo is null then return new; end if;
  select coalesce(nullif(rp.nombre_corto, ''), rp.nombre, o.repartidor_codigo) into v_quien
    from reparto o left join repartidor rp on rp.codigo = o.repartidor_codigo
   where o.vehiculo_codigo = new.vehiculo_codigo and o.estado = 2 and o.fecha = new.fecha and not o.oculto
     and o.repartidor_codigo is not null and o.repartidor_codigo <> new.repartidor_codigo
     and (o.tienda_terminal_codigo, o.numero) <> (new.tienda_terminal_codigo, new.numero)
   limit 1;
  if v_quien is null then return new; end if;
  if not new.vehiculo_manual then
    new.vehiculo_codigo := null;
    return new;
  end if;
  raise exception 'El vehículo % ya lo lleva % ese día. Un vehículo no puede ir con dos repartidores.',
    (select matricula from vehiculo where codigo = new.vehiculo_codigo), v_quien using errcode = '23505';
end $$;
drop trigger if exists trg_reparto_vehiculo_unico on public.reparto;
-- Va después de trg_reparto_vehiculo (orden alfabético), que es el que decide el vehículo automático.
create trigger trg_reparto_vehiculo_unico before insert or update of vehiculo_codigo, repartidor_codigo, fecha, estado on public.reparto
  for each row execute function fn_reparto_vehiculo_unico();

-- App: cada vehículo de la lista dice si hoy ya lo lleva otro repartidor (no se puede elegir).
create or replace function public.fn_app_rep_vehiculos(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return jsonb_build_object(
    'habitual', (select vehiculo_codigo from repartidor where codigo = v_rep),
    'habitual_taller', (select v.matricula from repartidor r join vehiculo v on v.codigo = r.vehiculo_codigo where r.codigo = v_rep and v.en_taller),
    'lista', coalesce((select jsonb_agg(jsonb_build_object('codigo', v.codigo, 'matricula', v.matricula, 'descripcion', v.descripcion,
                                                           'lo_lleva', (select coalesce(nullif(rp.nombre_corto, ''), rp.nombre) from reparto o join repartidor rp on rp.codigo = o.repartidor_codigo
                                                                         where o.vehiculo_codigo = v.codigo and o.estado = 2 and not o.oculto and o.fecha = fn_app_rep_hoy() and o.repartidor_codigo <> v_rep limit 1))
                                        order by v.matricula)
                         from vehiculo v where not v.deshabilitado and not v.en_taller), '[]'::jsonb));
end $$;

-- Confirmación diaria obligatoria al empezar la ruta (Rober, 9/12/2026): la app pide el vehículo antes de entrar
-- en la ruta de hoy. Se pasa el reparto elegido porque puede que aún no sea suyo (lo coge al entrar).
drop function if exists public.fn_app_rep_vehiculo(uuid, text);
create or replace function public.fn_app_rep_vehiculo(p_token uuid, p_vehiculo text, p_tienda text default null, p_numero bigint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token); v_n int;
begin
  if p_vehiculo is null or not exists (select 1 from vehiculo where codigo = p_vehiculo and not deshabilitado and not en_taller) then
    return jsonb_build_object('ok', false, 'error', 'Ese vehículo no existe, está de baja o en el taller.');
  end if;
  perform set_config('erp.origen', 'App reparto · ' || v_rep || ' · vehículo', true);
  update reparto set vehiculo_codigo = p_vehiculo, vehiculo_confirmado_en = now()
   where estado = 2 and not oculto
     and ((repartidor_codigo = v_rep and fecha <= fn_app_rep_hoy())
          or (tienda_terminal_codigo = p_tienda and numero = p_numero and (repartidor_codigo is null or repartidor_codigo = v_rep)));
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'repartos', v_n, 'matricula', (select matricula from vehiculo where codigo = p_vehiculo));
end $$;
grant execute on function public.fn_app_rep_vehiculo(uuid, text, text, bigint) to anon, authenticated;

-- «Confirmado» = confirmado HOY (hay repartos de GeminisWin que siguen abiertos varios días).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_app_rep_repartos(uuid)'::regprocedure);
  if position('vehiculo_confirmado_en is not null' in d) > 0 then
    d := replace(d, 'r.vehiculo_confirmado_en is not null', 'coalesce((r.vehiculo_confirmado_en at time zone ''Atlantic/Canary'')::date = fn_app_rep_hoy(), false)');
    execute d;
  end if;
end $$;
