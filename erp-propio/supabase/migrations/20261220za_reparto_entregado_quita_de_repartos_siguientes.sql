-- Marcar «entregado» desde la oficina en un reparto viejo quita la venta de los repartos posteriores (18/12/2026, Rober).
--
-- Caso: Cafetería Palmelita, factura 1105748 (ruta 07). Rober la marcó entregada en el reparto del 17/12, pero ya había
-- pasado al del 18/12 como «viene_anterior» y allí seguía pendiente.
--
-- Solo se quitan las líneas posteriores que nadie ha tocado (pendiente / viene_anterior) y sin liquidar; se quitan como
-- «Quitar del reparto» (estado anulado + quitado_en/por), así que se ven y se pueden rastrear. Complementa 20261220z.

do $mig$
declare d text; nuevo text;
begin
  d := pg_get_functiondef('public.fn_reparto_control_estado(text, bigint, text, bigint, text, text, text)'::regprocedure);
  if position('ya entregado en el reparto del' in d) = 0 then
    nuevo := replace(d, E'  if p_estado in (''incidencia'', ''no_entregado'') then\n',
         E'  if p_estado = ''entregado'' then\n'
      || E'    select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;\n'
      || E'    update reparto_linea x\n'
      || E'       set estado = ''anulado'', quitado_en = now(), quitado_por = coalesce(fn_empleado_actual(), auth.uid()::text), actualizado_en = now(),\n'
      || E'           estado_observaciones = ''Quitado del reparto: ya entregado en el reparto del '' || to_char(r.fecha, ''DD/MM'') || '' (marcado desde oficina)''\n'
      || E'      from reparto y\n'
      || E'     where y.tienda_terminal_codigo = x.tienda_terminal_codigo and y.numero = x.numero\n'
      || E'       and x.venta_tienda_codigo = p_vt and x.venta_numero = p_vn and x.estado in (''pendiente'', ''viene_anterior'') and x.liquidacion_id is null\n'
      || E'       and (y.fecha > r.fecha or (y.fecha = r.fecha and y.numero > r.numero));\n'
      || E'    if found then v_pasa := ''Quitado también del reparto siguiente, donde seguía pendiente.''; end if;\n'
      || E'  end if;\n\n'
      || E'  if p_estado in (''incidencia'', ''no_entregado'') then\n');
    if nuevo = d then raise exception 'fn_reparto_control_estado no tiene el texto esperado'; end if;
    execute nuevo;
  end if;
end $mig$;
