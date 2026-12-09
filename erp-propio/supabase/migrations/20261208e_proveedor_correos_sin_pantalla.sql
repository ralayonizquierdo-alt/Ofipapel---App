-- Correos de proveedores: sin pantalla de repaso (Rober, 08/12/2026: «la pantalla de repaso yo no la haría en el gestor
-- porque son más botones que luego nunca más vuelves a usar; preparar un documento con todos los proveedores, te coloco
-- los emails, los actualizamos una sola vez y ya está»).
-- Se quitan la tabla de avance y las funciones de la pantalla. Queda proveedor_correo (la carga se hace una vez desde
-- el documento que rellena Rober) y fn_proveedor_correo_para, que usan el borrador del pedido y la reclamación de roturas.

drop function if exists public.fn_proveedor_correo_repaso_lista();
drop function if exists public.fn_proveedor_correo_guardar(text, jsonb, text, text);
drop function if exists public.fn_proveedor_correo_reabrir(text);
drop table if exists public.proveedor_correo_repaso;
