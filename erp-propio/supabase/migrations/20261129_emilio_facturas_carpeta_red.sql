-- Facturas de proveedor de E-milio a la carpeta de red (Rober, 29/11/2026):
-- \\SERVER-OFIPAPEL\Aplicaciones\ARCHIVOS OFIPAPEL\COMPRAS PROVEEDORES (GENERAL)\PEDIDOS Proveedores MAYOR\FACTURAS ORIGINALES del PROVEEDOR ¡¡¡¡
-- La copia la hace scripts/correo/copiar_correo.py (entrada «factura» de copiar_correo.json, en el PC; nota 185 a Cowork).
update public.parametro set valor = '["tarifa","factura"]'::jsonb where clave = 'correo.copiar_tipos';
update public.agente_funcion set texto = 'Preparo las facturas finales de los proveedores con su nombre ordenado («AAAA-MM · PROVEEDOR · Nº») y las copio a la carpeta de red «FACTURAS ORIGINALES del PROVEEDOR», en Compras proveedores → Pedidos proveedores mayor.', actualizado_en = now()
 where agente = 'correo_proveedores' and texto like 'Preparo las facturas finales%';

-- Tarifas (Rober, 29/11/2026): la carpeta buena es la privada de Compras, no «Archivos Ofipapel\Tarifas proveedores»:
-- \\SERVER-OFIPAPEL\Aplicaciones\ARCHIVOS OFIPAPEL\COMPRAS PROVEEDORES (GENERAL)\PEDIDOS Proveedores MAYOR\ACCESO PRIVADO COMPRAS (Robert)\TARIFAS Proveedores
update public.agente_funcion set texto = 'Reconozco las tarifas de precios que mandan los proveedores y las guardo en el ERP con su proveedor y su fecha, para que el Gestor de compras pida cada artículo al más barato. Además las copio a la carpeta de red de Compras «TARIFAS Proveedores» (acceso privado de Robert), siempre con el nombre del proveedor delante (por ejemplo, «FAIBO TARIFA 2027 CANARIAS»).', actualizado_en = now()
 where agente = 'correo_proveedores' and texto like 'Reconozco las tarifas de precios%';
update public.agente set que_hace = replace(que_hace, 'la carpeta de red «Tarifas proveedores»', 'la carpeta de red de Compras «TARIFAS Proveedores»') where codigo = 'correo_proveedores';
