-- Cerrar las Edge Functions que se podían poner en marcha sin ninguna clave (Rober, 6/12/2026: «tienes permiso para
-- cerrarlo, pero asegúrate de hacerlo bien y que no afecte a nada»): fotografo, correo-proveedores y correo-enviar.
-- Tienen verify_jwt = false porque las despierta la base de datos (pg_net), y no comprobaban quién llamaba: cualquiera
-- que supiera la dirección podía gastar IA y SerpApi o vaciar la cola de correos antes de tiempo.
--
-- Ahora cada una acepta solo:
--   · la clave interna (cabecera x-interna-clave): generada aquí al azar, vive SOLO en el Vault (ni en el repo ni en
--     notas). La mandan las tareas programadas y fn_fotografo_lanzar, leyéndola con fn_cabeceras_internas();
--   · la clave de servicio (Authorization: Bearer …): otras Edge Functions (clave-recuperar, presupuestos-pdf-ingesta);
--   · la sesión de un empleado: correo-enviar (Ventas y Roturas la despiertan al enviar) y fotografo (con permiso del
--     Gestor de Pedidos, como ya era).
-- Sin nada de eso: 401 y no hacen nada.

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'funciones_internas_clave',
  'Clave interna para despertar Edge Functions desde la base de datos (cabecera x-interna-clave)')
where not exists (select 1 from vault.secrets where name = 'funciones_internas_clave');

-- La comprueban las funciones (con la clave de servicio).
create or replace function public.fn_clave_interna_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce(length(p_clave) >= 32 and p_clave = (select decrypted_secret from vault.decrypted_secrets
                                                       where name = 'funciones_internas_clave' limit 1), false)
$function$;
revoke all on function public.fn_clave_interna_ok(text) from public, anon, authenticated;
grant execute on function public.fn_clave_interna_ok(text) to service_role;

-- Cabeceras para net.http_post desde la base. Nadie de fuera puede llamarla (daría la clave).
create or replace function public.fn_cabeceras_internas()
returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object('Content-Type', 'application/json', 'x-interna-clave',
    (select decrypted_secret from vault.decrypted_secrets where name = 'funciones_internas_clave' limit 1))
$function$;
revoke all on function public.fn_cabeceras_internas() from public, anon, authenticated, service_role;

create or replace function public.fn_fotografo_lanzar()
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if not fn_fotografo_hay_trabajo() then return false; end if;
  perform net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/fotografo',
          body := '{"accion":"auto"}'::jsonb, timeout_milliseconds := 180000,
          headers := fn_cabeceras_internas());
  return true;
end $function$;

-- Las mismas tareas, mismo horario; solo cambian las cabeceras.
select cron.schedule('erp_enviar_correos', '* * * * *', $cron$select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-enviar', body := '{}'::jsonb,
         headers := public.fn_cabeceras_internas()) where exists (select 1 from public.correo_pendiente where enviado_en is null and intentos < 5)$cron$);
select cron.schedule('erp_correo_proveedores', '3-59/10 * * * *', $cron$select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-proveedores', body := '{}'::jsonb,
         headers := public.fn_cabeceras_internas(), timeout_milliseconds := 300000)$cron$);
