-- «El cliente no lo quiere» vuelve a salir cada día (Rober, 26/12/2026): «mientras no se anule o se quite del reparto,
-- vuelve a salir al día siguiente». Hasta ahora (20261128_reparto_no_lo_quiere) no pasaba al reparto siguiente hasta que
-- la oficina pulsara «↻ Volver a repartir». Se quita esa exclusión de reparto_privado.erp_candidatas: la línea es un
-- no entregado y entra como cualquier otro. Deja de salir al anularla (⊘ Nulo), al quitarla del reparto o cuando
-- GeminisWin la borra (fn_reparto_gw_ventas_borradas). En la app se elige en «Entregado con incidencia» y se ve en amarillo.
do $$
declare
  v_def text := pg_get_functiondef('reparto_privado.erp_candidatas'::regproc);
  v_quitar text := $a$
     and not exists (select 1 from reparto_linea q where q.venta_tienda_codigo = g.venta_tienda_codigo and q.venta_numero = g.venta_numero
                        and q.estado = 'no_entregado' and q.motivo_no_entrega = 'no_lo_quiere' and q.reenviar_en is null)$a$;
begin
  if position(v_quitar in v_def) = 0 then
    if v_def like '%no_lo_quiere%' then
      raise exception 'reparto_privado.erp_candidatas: no encuentro la exclusión de «no lo quiere»; no se cambia nada.';
    end if;
    return;
  end if;
  execute replace(v_def, v_quitar, '');
end $$;
