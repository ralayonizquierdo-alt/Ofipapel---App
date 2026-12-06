-- Puerta única de la API: con sesión, solo empleados activos (Rober, 6/12/2026: «que prime la seguridad»).
--
-- Problema: 145 funciones SECURITY DEFINER (contabilidad, conciliación, remesas, recálculos…) y 315 reglas de tabla
-- dejaban hacer cosas a CUALQUIERA con sesión, sin mirar si es empleado. Hoy solo tienen sesión los empleados, pero
-- bastaría una cuenta de otro tipo (un cliente de la web, una cuenta de Finanzas…) para que ese hueco se abriera.
--
-- Solución: antes de cada petición a la API (PostgREST, pgrst.db_pre_request) se ejecuta fn_api_portero():
--   · sin sesión (anon) o servidor (service_role): pasa; para eso ya están los permisos de cada función.
--   · con sesión (authenticated): solo pasa un empleado ACTIVO o la cuenta de Cowork. Cualquier otro → 403.
-- Una sola comprobación cubre todas las funciones y tablas, también las que se creen en el futuro.
-- No cubre Storage ni Realtime (no pasan por la API de datos): esos se revisan aparte.
-- Las llamadas internas entre funciones no pasan por aquí (no son peticiones a la API).

create or replace function public.fn_api_portero()
returns void
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_rol text := coalesce(current_setting('request.jwt.claims', true)::json->>'role', '');
begin
  if v_rol <> 'authenticated' then
    return;
  end if;
  if exists (select 1 from empleado e where e.auth_user_id = auth.uid() and e.activo) or public.fn_es_cowork() then
    return;
  end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', 'ERP01', 'message', 'Acceso solo para empleados del ERP.')::text,
    detail = json_build_object('status', 403, 'headers', json_build_object())::text;  -- esta versión de la API exige 'headers'
end
$function$;
revoke all on function public.fn_api_portero() from public;
grant execute on function public.fn_api_portero() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.fn_api_portero';
notify pgrst, 'reload config';

-- Segunda capa: 24 funciones SECURITY DEFINER sin comprobación propia que nadie llama desde fuera (ni el ERP, ni
-- las Edge Functions, ni los scripts, ni políticas, vistas o funciones INVOKER; comprobado el 6/12/2026). Solo las
-- usan otras funciones por dentro, como propietario, así que no necesitan permiso de ejecución para nadie más.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as f
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = any (string_to_array(
       'fn_auditoria_fila fn_concilia_apunte_usado fn_conformidad_al_dia fn_contab_cfg fn_contab_cobro_en_ticket '
       'fn_contab_cuenta_cliente fn_contab_cuenta_cobro fn_contab_cuenta_igic fn_contab_cuenta_impagado '
       'fn_contab_cuenta_proveedor fn_contab_cuenta_transportista fn_contab_desglose_factura fn_contab_desglose_fprov '
       'fn_contab_desglose_venta fn_contab_subcuenta fn_contab_tipo_igic fn_contanet_carga_tmp fn_empleado_nombre_corto '
       'fn_parametro_texto fn_proveedores_hermanos fn_tarifa_ajustar_unidad fn_ultimo_numero_usado '
       'fn_verifactu_emitir_venta fn_verifactu_nif_emisor', ' '))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
end $$;
