-- Caja del repartidor en modo oficina (Rober, 24/12/2026): «Añadir a mi caja» daba «Modo oficina: estás viendo la ruta
-- como un repartidor. No se guarda nada.». La oficina (supervisor o solo caja) sí puede apuntar en la caja de otro
-- repartidor (20261217d), pero sesion_como no marcaba erp.oficina y el trigger de solo lectura lo bloqueaba.
create or replace function reparto_privado.sesion_como(p_token uuid, p_repartidor text)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); v_ok boolean;
begin
  if nullif(btrim(p_repartidor), '') is null or btrim(p_repartidor) = v_rep then return v_rep; end if;
  select coalesce(supervisor, false) or coalesce(solo_caja, false) into v_ok from repartidor_pin where repartidor_codigo = v_rep;
  if not coalesce(v_ok, false) then raise exception 'Solo la oficina puede apuntar en la caja de otro repartidor.' using errcode = '42501'; end if;
  if not exists (select 1 from repartidor_pin where repartidor_codigo = btrim(p_repartidor)) then raise exception 'Ese repartidor no existe.'; end if;
  perform set_config('erp.oficina', '1', true);  -- oficina_apunta_caja
  return btrim(p_repartidor);
end $$;
revoke all on function reparto_privado.sesion_como(uuid, text) from public, anon, authenticated;
