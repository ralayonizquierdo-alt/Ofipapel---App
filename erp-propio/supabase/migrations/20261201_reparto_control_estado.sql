-- Control de repartos (1/12/2026, pedido de Rober): cambiar el ESTADO de un pedido desde la pantalla de control, sin pasar por la
-- app del repartidor: pendiente, entregado, entregado con incidencia o no entregado. Hace lo mismo que fn_app_rep_marcar (los mismos
-- campos y los mismos tipos de incidencia y de motivo), y deja constancia en las observaciones de que se marcó desde oficina.
-- No toca lo liquidado ni lo anulado (para anular sigue el «Nulo»).
create or replace function public.fn_reparto_control_estado(
  p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_estado text, p_detalle text default null, p_nota text default null)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare l reparto_linea; v_nota text := nullif(trim(left(p_nota, 500)), ''); v_obs text; v_antes text;
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if p_estado not in ('pendiente', 'entregado', 'incidencia', 'no_entregado') then raise exception 'Estado no válido.'; end if;
  select * into l from reparto_linea
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn for update;
  if not found then raise exception 'Ese pedido no está en el reparto.'; end if;
  if l.estado in ('liquidado', 'anulado') then raise exception 'Ese pedido ya está %: no se puede cambiar.', l.estado; end if;
  v_antes := nullif(trim(coalesce(l.estado_observaciones, '')), '');

  if p_estado = 'entregado' then
    update reparto_linea set estado = 'entregado', incidencia = null, motivo_no_entrega = null, nota_repartidor = coalesce(v_nota, nota_repartidor),
           entregado_en = coalesce(entregado_en, now()),
           estado_observaciones = 'Marcado como entregado desde oficina' || coalesce(' (antes: ' || v_antes || ')', '')
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  elsif p_estado = 'incidencia' then
    if p_detalle is null or p_detalle not in ('faltan', 'devuelve', 'no_corresponde', 'otro') then raise exception 'Elige el tipo de incidencia.'; end if;
    if p_detalle = 'otro' and v_nota is null then raise exception 'Explica la incidencia.'; end if;
    v_obs := 'Incidencia: ' || case p_detalle when 'faltan' then 'faltan artículos' when 'devuelve' then 'devuelve artículos'
                                              when 'no_corresponde' then 'no corresponde con lo pedido' else 'otra' end
             || coalesce(' · ' || v_nota, '') || ' · marcado desde oficina';
    update reparto_linea set estado = 'entregado', incidencia = p_detalle, motivo_no_entrega = null, nota_repartidor = coalesce(v_nota, nota_repartidor),
           entregado_en = coalesce(entregado_en, now()), estado_observaciones = v_obs
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  elsif p_estado = 'no_entregado' then
    if p_detalle is null or p_detalle not in ('no_contesta', 'direccion', 'ausente', 'cerrado', 'otro') then raise exception 'Elige el motivo.'; end if;
    if p_detalle = 'otro' and v_nota is null then raise exception 'Explica qué ha pasado.'; end if;
    v_obs := 'No entregado: ' || case p_detalle when 'no_contesta' then 'nadie contesta' when 'direccion' then 'la dirección no coincide'
                                                when 'ausente' then 'cliente ausente' when 'cerrado' then 'cerrado' else 'otro' end
             || coalesce(' · ' || v_nota, '') || ' · marcado desde oficina';
    update reparto_linea set estado = 'no_entregado', incidencia = null, motivo_no_entrega = p_detalle, nota_repartidor = coalesce(v_nota, nota_repartidor),
           intento1_en = coalesce(intento1_en, now()), entregado_en = null, estado_observaciones = v_obs
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  else -- pendiente: como «deshacer» de la app
    update reparto_linea set estado = case when reparto_anterior_numero is not null then 'viene_anterior' else 'pendiente' end,
           incidencia = null, motivo_no_entrega = null, nota_repartidor = null, entregado_en = null,
           intento1_en = null, intento2_en = null, estado_observaciones = null, marcado_lat = null, marcado_lng = null
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_reparto_control_estado(text, bigint, text, bigint, text, text, text) from public, anon;
grant execute on function public.fn_reparto_control_estado(text, bigint, text, bigint, text, text, text) to authenticated;
