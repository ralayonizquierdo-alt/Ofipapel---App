-- Hoja de entrega en oficina impresa sola (Rober, 30/12/2026): el ordenador de la oficina que tenga activado «Imprimir
-- aquí las hojas» en Control de Repartos imprime la hoja de cada repartidor en cuanto pulsa «He terminado el reparto».
-- Esta función la reserva antes de imprimir: si hay dos pantallas abiertas, solo la imprime una.
create or replace function public.fn_reparto_hoja_marcar_impresa(p_tienda text, p_numero bigint, p_repartidor text, p_equipo text default null)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_n int;
begin
  if not (fn_puede('/repartos') or fn_es_administrador()) then
    raise exception 'No tienes permiso de Repartos.' using errcode = '42501';
  end if;
  update reparto_hoja_oficina
     set impreso_en = now(), impreso_equipo = left(coalesce(nullif(p_equipo, ''), 'Control de Repartos'), 80), error = null
   where tienda_terminal_codigo = p_tienda and numero = p_numero and repartidor_codigo = p_repartidor
     and impreso_en is null and reabierto_en is null;
  get diagnostics v_n = row_count;
  return v_n > 0;
end $$;
revoke all on function public.fn_reparto_hoja_marcar_impresa(text, bigint, text, text) from public, anon;
grant execute on function public.fn_reparto_hoja_marcar_impresa(text, bigint, text, text) to authenticated, service_role;
