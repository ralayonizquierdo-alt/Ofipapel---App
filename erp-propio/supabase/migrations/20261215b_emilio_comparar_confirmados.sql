-- Rober 15/12/2026: E-milio SÍ compara los albaranes y facturas con el pedido ya «Confirmado» en GeminisWin
-- (estado_pedido = 3): siempre hay algún problema de stock o imprevisto y se quiere ver antes de que llegue el pedido.
-- Deshace la regla del 2/12/2026 (migración emilio_no_comparar_pedidos_confirmados, aplicada sin fichero en el repo),
-- que borraba la comparación de esos pedidos. Se mantiene la otra regla: proveedores de correo.sin_pedido_automatico.
create or replace function public.fn_correo_sin_pedido_automatico() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if new.pedido_por like '%nico pedido abierto%'
     and exists (select 1 from public.parametro p where p.clave = 'correo.sin_pedido_automatico' and p.valor ? new.proveedor_codigo) then
    new.pedido_origen := null; new.pedido_tienda := null; new.pedido_numero := null; new.pedido_por := null;
    new.comprobacion := null; new.diferencias := null;
  end if;
  return new;
end $$;
