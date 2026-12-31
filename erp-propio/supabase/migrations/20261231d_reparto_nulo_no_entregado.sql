-- Una venta anulada (NULO) no puede volver a quedar «entregada» en ningún reparto (Rober, 31/12/2026). Caso: la factura
-- 1107312 se anuló en el reparto del 30/12, y después, desde la oficina, la línea del 29/12 pasó de «con incidencia» a
-- «entregado»: la caja del repartidor la contó como 1,50 € cobrados en efectivo. Se comprueba en la tabla (vale para la
-- oficina, la app y cualquier otro camino), solo al pasar a «entregado» sin incidencia.
create or replace function reparto_privado.trg_nulo_no_entregado()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if exists (select 1 from reparto_linea o
              where o.venta_tienda_codigo = new.venta_tienda_codigo and o.venta_numero = new.venta_numero
                and o.nulo_en is not null
                and not (o.tienda_terminal_codigo = new.tienda_terminal_codigo and o.numero = new.numero)) then
    raise exception 'Esa venta está anulada (NULO) en otro reparto: no se puede marcar como entregada. Si el nulo era un error, quítalo antes.';
  end if;
  return new;
end $$;
revoke all on function reparto_privado.trg_nulo_no_entregado() from public, anon, authenticated;
drop trigger if exists trg_reparto_linea_nulo_no_entregado on public.reparto_linea;
create trigger trg_reparto_linea_nulo_no_entregado
  before update of estado, incidencia on public.reparto_linea
  for each row
  when (new.estado = 'entregado' and new.incidencia is null and (old.estado is distinct from 'entregado' or old.incidencia is not null))
  execute function reparto_privado.trg_nulo_no_entregado();
