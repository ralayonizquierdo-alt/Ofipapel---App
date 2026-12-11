-- Si en GeminisWin se le quita el «Reparto» a una venta, sale de la ruta del ERP (Rober, 6/12/2026: «he despinchado el
-- botón de reparto de esta venta, ¿por qué no se le quita al repartidor?»). Antes, quitarlo solo la sacaba de la propuesta;
-- si el reparto ya estaba generado, seguía en la app del repartidor.
-- Solo se quita si el repartidor no la ha tocado (pendiente o viene del anterior). Si ya la marcó, se queda: lo decide oficina.
create or replace function public.fn_trg_reparto_gw_venta_sin_reparto() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(new.gw_estado, 0) = 0 and coalesce(old.gw_estado, 0) <> 0 then
    update reparto_linea l
       set estado = 'anulado', actualizado_en = now(),
           estado_observaciones = 'Quitada: en GeminisWin ya no lleva reparto'
      from reparto r
     where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
       and r.generado_erp and r.estado = 2
       and l.venta_tienda_codigo = new.venta_tienda_codigo and l.venta_numero = new.venta_numero
       and l.estado in ('pendiente', 'viene_anterior')
       and l.entregado_en is null and l.intento1_en is null;
  end if;
  return new;
end $function$;

drop trigger if exists trg_reparto_gw_venta_sin_reparto on public.reparto_gw_venta;
create trigger trg_reparto_gw_venta_sin_reparto after update of gw_estado on public.reparto_gw_venta
  for each row execute function public.fn_trg_reparto_gw_venta_sin_reparto();
