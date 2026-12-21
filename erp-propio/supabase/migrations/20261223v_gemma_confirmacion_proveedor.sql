-- Junto al Excel de cada pedido para Gemma va también la confirmación del proveedor que llegó por correo
-- (Grafoplás y similares no mandan factura). Aquí solo se apunta cuándo y dónde se copió; la copia la hace
-- el programa del PC a través de la función «correo-copias».
alter table public.compra_pedido_gw_envio
  add column if not exists confirmacion_copiada_en timestamptz,
  add column if not exists confirmacion_ruta text;
comment on column public.compra_pedido_gw_envio.confirmacion_copiada_en is 'Cuándo se dejó en la carpeta de Gemma la confirmación del proveedor (PDF del correo) de este pedido.';
