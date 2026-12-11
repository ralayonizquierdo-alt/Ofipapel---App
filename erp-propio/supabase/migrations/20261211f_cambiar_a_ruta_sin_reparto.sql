-- Cambiar de ruta a una ruta que hoy no tiene reparto (Rober, 11/12/2026). La ruta 12 (COMERCIALES) no: esas las lleva el comercial y salen en «Comerciales»,
-- COMERCIALES, que nunca ha tenido reparto). Devuelve el reparto abierto de hoy de esa ruta, o lo crea (sin
-- repartidor: se asigna después en Control de Repartos), para que el ERP mueva la línea con fn_reparto_cambiar_ruta.
create or replace function public.fn_reparto_hoy_de_ruta(p_ruta text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_tienda text := coalesce((select valor #>> '{}' from parametro where clave = 'reparto.erp_tienda'), '47');
  s reparto;
begin
  if not fn_puede('/repartos') then raise exception 'Sin permiso de Repartos.' using errcode = '42501'; end if;
  if not exists (select 1 from ruta_reparto where codigo = p_ruta and not deshabilitada) then
    raise exception 'La ruta % no existe o está deshabilitada.', p_ruta;
  end if;
  perform pg_advisory_xact_lock(hashtext('reparto_erp_' || p_ruta));
  select * into s from reparto
   where ruta_codigo = p_ruta and estado = 2 and fecha = fn_app_rep_hoy() and not oculto
   order by numero desc limit 1;
  if not found then
    insert into reparto (tienda_terminal_codigo, numero, ruta_codigo, fecha, repartidor_codigo, estado, origen, generado_erp)
    values (v_tienda, 900000 + fn_siguiente_numero(v_tienda, 'reparto', ''), p_ruta, fn_app_rep_hoy(), null, 2, 'geminiswin', true)
    returning * into s;
  end if;
  return jsonb_build_object('tienda', s.tienda_terminal_codigo, 'numero', s.numero);
end $$;
revoke all on function public.fn_reparto_hoy_de_ruta(text) from public, anon;
grant execute on function public.fn_reparto_hoy_de_ruta(text) to authenticated;
