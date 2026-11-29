-- Facturas de proveedor de E-milio a la carpeta de red (Rober, 29/11/2026):
-- \\SERVER-OFIPAPEL\Aplicaciones\ARCHIVOS OFIPAPEL\COMPRAS PROVEEDORES (GENERAL)\PEDIDOS Proveedores MAYOR\FACTURAS ORIGINALES del PROVEEDOR ¡¡¡¡
-- La copia la hace scripts/correo/copiar_correo.py (entrada «factura» de copiar_correo.json, en el PC; nota 185 a Cowork).
update public.parametro set valor = '["tarifa","factura"]'::jsonb where clave = 'correo.copiar_tipos';
update public.agente_funcion set texto = 'Preparo las facturas finales de los proveedores con su nombre ordenado («AAAA-MM · PROVEEDOR · Nº») y las copio a la carpeta de red «FACTURAS ORIGINALES del PROVEEDOR», en Compras proveedores → Pedidos proveedores mayor.', actualizado_en = now()
 where agente = 'correo_proveedores' and texto like 'Preparo las facturas finales%';
