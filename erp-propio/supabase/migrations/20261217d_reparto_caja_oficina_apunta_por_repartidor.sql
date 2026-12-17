-- Reparto: la oficina puede apuntar cobros en la caja de un repartidor (Rober, 17/12/2026). En modo oficina
-- «Añadir factura o abono a mi caja» decía «Modo oficina: esto no se guarda» y no había forma de apuntar, por ejemplo,
-- el talón de EL KILO que cobró Juan. Ahora buscar / apuntar / listar aceptan p_repartidor: si quien llama es
-- supervisor o caja de administración, actúa en nombre de ese repartidor; cualquier otro sigue actuando como él mismo.

create or replace function reparto_privado.sesion_como(p_token uuid, p_repartidor text)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); v_ok boolean;
begin
  if nullif(btrim(p_repartidor), '') is null or btrim(p_repartidor) = v_rep then return v_rep; end if;
  select coalesce(supervisor, false) or coalesce(solo_caja, false) into v_ok from repartidor_pin where repartidor_codigo = v_rep;
  if not coalesce(v_ok, false) then raise exception 'Solo la oficina puede apuntar en la caja de otro repartidor.' using errcode = '42501'; end if;
  if not exists (select 1 from repartidor_pin where repartidor_codigo = btrim(p_repartidor)) then raise exception 'Ese repartidor no existe.'; end if;
  return btrim(p_repartidor);
end $$;
revoke all on function reparto_privado.sesion_como(uuid, text) from public, anon, authenticated;

do $$
declare f text; d text; n text; o oid;
begin
  foreach f in array array['fn_app_rep_cobro_buscar', 'fn_app_rep_cobros_posteriores', 'fn_app_rep_cobro_posterior'] loop
    select p.oid into o from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace
       and pg_get_function_identity_arguments(p.oid) not like '%p_repartidor%';
    if o is null then continue; end if;  -- ya migrada
    d := pg_get_functiondef(o);
    n := regexp_replace(d, '\)\n RETURNS', ', p_repartidor text DEFAULT NULL::text)' || chr(10) || ' RETURNS');
    n := replace(n, 'reparto_privado.sesion(p_token)', 'reparto_privado.sesion_como(p_token, p_repartidor)');
    if n = d or n not like '%sesion_como(p_token, p_repartidor)%' then raise exception '%: patrón no encontrado', f; end if;
    execute 'drop function public.' || f || '(' || pg_get_function_identity_arguments(o) || ')';
    execute n;
    execute format('grant execute on function public.%I to anon, authenticated', f);
  end loop;
end $$;
