-- Anular (Nulo) una venta alcanza también sus repartos siguientes (18/12/2026, Rober).
--
-- Caso: factura 1106301 (venta 54/2474496, Antiquities Tenerife). El 16/12 Juan la dejó «no entregada» (el cliente no la
-- había pedido); esa noche pasó sola al reparto del 17, y allí Juan, sin opción de anular, la marcó «entregada con
-- incidencia · Anulado». El 17 David la anuló desde el reparto del 16: la línea del 17 siguió «entregada», a Juan le
-- seguía saliendo y contaba 22,99 € de contado por cobrar.
--
-- Ahora anular (o deshacer la anulación) se aplica a la línea elegida y a las de la MISMA venta en repartos de fecha
-- posterior que no estén liquidadas. Deshacer solo devuelve las que se anularon en esa misma operación.

create or replace function public.fn_reparto_linea_nulo(p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_motivo text, p_ok boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_fecha date; v_en timestamptz; v_n int;
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if p_ok and coalesce(btrim(p_motivo), '') = '' then raise exception 'Indica por qué se anula.'; end if;
  select r.fecha, l.nulo_en into v_fecha, v_en
    from reparto_linea l join reparto r using (tienda_terminal_codigo, numero)
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.venta_tienda_codigo = p_vt and l.venta_numero = p_vn;
  if not found then raise exception 'Ese pedido no está en el reparto.'; end if;

  update reparto_linea l
     set nulo_en = case when p_ok then now() end,
         nulo_por = case when p_ok then coalesce(fn_empleado_actual(), 'ERP') end,
         nulo_motivo = case when p_ok then left(btrim(p_motivo), 500) end,
         nulo_validado_en = null, nulo_validado_por = null,
         estado = case when p_ok then 'anulado' else 'no_entregado' end,
         actualizado_en = now()
    from reparto r
   where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
     and l.venta_tienda_codigo = p_vt and l.venta_numero = p_vn
     and ((l.tienda_terminal_codigo = p_tienda and l.numero = p_numero)
          or (r.fecha > v_fecha and l.liquidacion_id is null
              and (p_ok or l.nulo_en = v_en)))
     and (p_ok or l.nulo_en is not null);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'Ese pedido no está anulado.'; end if;
  return jsonb_build_object('ok', true, 'lineas', v_n);
end $function$;
