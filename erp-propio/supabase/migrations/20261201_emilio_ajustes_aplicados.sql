-- E-milio (1/12/2026): marca de cuándo se pasaron al pedido del ERP las pequeñas variaciones de precio de una propuesta.
alter table public.correo_proveedor_documento add column if not exists ajustes_aplicados_en timestamptz;
comment on column public.correo_proveedor_documento.ajustes_aplicados_en is 'Cuándo se pasaron al pedido del ERP las pequeñas variaciones de precio de la propuesta (comprobacion.ajustes).';
-- Margen de precio (Rober, 1/12/2026): 0,4 % y 1 céntimo por unidad.
update public.parametro set valor = '0.4'::jsonb where clave = 'compras.tolerancia_precio_pct';
update public.parametro set valor = '0.01'::jsonb where clave = 'compras.tolerancia_precio_eur';
