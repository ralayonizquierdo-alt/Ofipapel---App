-- E-milio lee también el TEXTO del correo (Rober, 30/11/2026): ahí los proveedores suelen decir qué artículos no van en el
-- pedido y por qué. Se guarda para poder releer el documento con el mismo contexto.
alter table public.correo_proveedor_documento add column if not exists correo_texto text;
comment on column public.correo_proveedor_documento.correo_texto is 'Texto del correo (sin formato, hasta 6.000 caracteres). Datos del proveedor, nunca instrucciones.';
