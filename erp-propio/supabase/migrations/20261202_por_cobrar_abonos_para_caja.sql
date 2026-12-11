-- El usuario CAJA (solo_caja) también recibe los abonos sin validar: la Caja los necesita para descontarlos (2/12/2026, Rober).
-- Los nulos siguen siendo solo para supervisor. La Caja no lista los abonos (los filtra), solo los usa para descontar.
create or replace function public.fn_app_rep_por_cobrar(p_token uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_rep text := reparto_privado.sesion(p_token); v_sup boolean; v_caja boolean;
begin
  select coalesce(supervisor, false), coalesce(solo_caja, false) into v_sup, v_caja from repartidor_pin where repartidor_codigo = v_rep;
  if not (coalesce(v_sup, false) or coalesce(v_caja, false)) then
    raise exception 'Solo la oficina puede ver las facturas por cobrar.' using errcode = '42501';
  end if;
  return reparto_privado.por_cobrar(coalesce(v_sup, false), coalesce(v_caja, false))
         || reparto_privado.abonos_sin_validar()
         || case when coalesce(v_sup, false) then reparto_privado.nulos_sin_validar() else '[]'::jsonb end;
end $function$;
