-- Rutas duplicadas en Control de Repartos (Rober, 2/12/2026): el 1/12 se generaron y cerraron sin tocar las rutas 04 y 07
-- (900046, 900047, 900051, 900052) y quedaron como repartos cerrados con todo «no entregado», al lado del bueno.
update public.reparto set oculto = true, actualizado_en = now()
 where tienda_terminal_codigo = '47' and numero in (900046, 900047, 900051, 900052) and generado_erp and repartidor_codigo is null;

-- Para que no vuelva a pasar: cerrar un reparto del ERP en el que no se ha hecho NADA (sin repartidor y ningún pedido
-- marcado, intentado, entregado ni liquidado) no lo deja como un reparto «todo no entregado»: se oculta y sus pedidos
-- quedan libres (anulado en ese reparto) para el siguiente.
create or replace function reparto_privado.erp_cerrar(p_tienda text, p_numero bigint)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_n int;
begin
  if exists (select 1 from reparto r where r.tienda_terminal_codigo = p_tienda and r.numero = p_numero and r.generado_erp and r.estado = 2 and r.repartidor_codigo is null)
     and not exists (select 1 from reparto_linea l where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero
                       and (l.estado not in ('pendiente', 'viene_anterior', 'anulado') or l.intento1_en is not null or l.entregado_en is not null
                            or l.liquidado_en is not null or l.marcado_por is not null)) then
    update reparto_linea set estado = 'anulado', estado_observaciones = coalesce(estado_observaciones || ' · ', '') || 'Reparto cerrado sin salir', actualizado_en = now()
     where tienda_terminal_codigo = p_tienda and numero = p_numero and estado in ('pendiente', 'viene_anterior');
    update reparto set estado = 4, oculto = true, fecha_hora_reparto = now(), actualizado_en = now()
     where tienda_terminal_codigo = p_tienda and numero = p_numero;
    return 0;
  end if;
  update reparto_linea set estado = 'no_entregado', estado_observaciones = coalesce(estado_observaciones || ' · ', '') || 'Sin marcar al cerrar', actualizado_en = now()
   where tienda_terminal_codigo = p_tienda and numero = p_numero and estado in ('pendiente', 'viene_anterior');
  get diagnostics v_n = row_count;
  update reparto r set estado = 4, fecha_hora_reparto = now(), actualizado_en = now(),
         total_ventas = (select coalesce(sum(g.total), 0) from reparto_linea l join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
                          where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado <> 'anulado'),
         total_pagado = (select coalesce(sum(g.total_pagado), 0) from reparto_linea l join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
                          where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado <> 'anulado')
   where r.tienda_terminal_codigo = p_tienda and r.numero = p_numero and r.generado_erp and r.estado = 2;
  return v_n;
end $function$;
