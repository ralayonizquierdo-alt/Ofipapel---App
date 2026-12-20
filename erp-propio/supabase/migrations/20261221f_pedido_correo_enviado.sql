-- Rober, 19/12/2026: la lista de pedidos decía «Correo preparado: envíalo» de un pedido que ya había enviado desde
-- Outlook. El ERP solo sabía que había un borrador. Ahora la función «pedido-proveedor-enviado» mira el buzón (solo
-- lectura) y apunta aquí cuándo salió el correo.
alter table public.pedido_proveedor_correo add column if not exists enviado_en timestamptz;
comment on column public.pedido_proveedor_correo.enviado_en is 'Cuándo salió el correo desde Outlook (lo apunta la función pedido-proveedor-enviado). Vacío = sigue en Borradores o no se sabe.';
