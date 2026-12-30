-- Un pedido con una propuesta subida a mano no se podía eliminar: la propuesta lo sujetaba (Rober, 30/12/2026, 01-68).
-- Al eliminar el pedido se van con él sus propuestas, igual que sus líneas, correos y envíos a Gemma.
alter table public.compra_propuesta drop constraint compra_propuesta_pedido_tienda_pedido_numero_fkey;
alter table public.compra_propuesta add constraint compra_propuesta_pedido_tienda_pedido_numero_fkey
  foreign key (pedido_tienda, pedido_numero) references public.pedido_proveedor(tienda_terminal_codigo, numero) on delete cascade;
