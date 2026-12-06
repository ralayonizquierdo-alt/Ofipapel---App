-- La función web-buscador-ia (la IA del buscador) solo arranca con una clave interna (Rober, 6/12/2026:
-- «hay que bloquear eso»). Antes cualquiera que supiera su dirección podía ponerla en marcha.
-- La clave se genera aquí mismo, al azar, y vive solo en el Vault de Supabase: no está en el repo ni en ninguna nota.
-- fn_web_ia_lanzar (el cron de la noche y el propio encadenado) la manda en la cabecera x-buscador-clave, y la
-- función la comprueba con fn_web_ia_clave_ok antes de hacer nada; sin ella responde 401 y no gasta IA.

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'web_buscador_ia_clave',
  'Clave interna para despertar la Edge Function web-buscador-ia')
where not exists (select 1 from vault.secrets where name = 'web_buscador_ia_clave');

create or replace function public.fn_web_ia_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce(length(p_clave) >= 32 and p_clave = (select decrypted_secret from vault.decrypted_secrets
                                                       where name = 'web_buscador_ia_clave' limit 1), false)
$function$;
revoke all on function public.fn_web_ia_clave_ok(text) from public, anon, authenticated;
grant execute on function public.fn_web_ia_clave_ok(text) to service_role;

create or replace function public.fn_web_ia_lanzar()
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare v_clave text;
begin
  if not exists (select 1 from fn_web_ia_pendientes(1)) then return false; end if;
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'web_buscador_ia_clave' limit 1;
  if v_clave is null then raise exception 'Falta la clave interna del buscador en el Vault.'; end if;
  perform net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/web-buscador-ia',
          body := '{}'::jsonb, timeout_milliseconds := 150000,
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-buscador-clave', v_clave));
  return true;
end $function$;
revoke all on function public.fn_web_ia_lanzar() from public, anon, authenticated;
grant execute on function public.fn_web_ia_lanzar() to service_role;
