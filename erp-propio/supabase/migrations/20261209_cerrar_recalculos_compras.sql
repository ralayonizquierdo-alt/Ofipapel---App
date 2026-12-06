-- Cerrar dos funciones de recálculo de Compras que podía ejecutar cualquiera desde internet (rol anon), sin sesión.
-- (Rober, 6/12/2026: «ciérralas cuanto antes».)
--
-- Ambas son SECURITY DEFINER y BORRAN y rehacen una tabla entera (compra_articulo_proveedor_hist y
-- compra_temporada_mes): un desconocido podía lanzarlas en bucle y cargar la base. Nadie las llama desde la web
-- ni desde el ERP: solo fn_compras_politica_calcular, que se ejecuta como propietario y por eso no necesita este
-- permiso. Se quita a todos menos al servidor.
revoke execute on function public.fn_compras_historial_recalcular() from public, anon, authenticated;
revoke execute on function public.fn_compras_temporada_recalcular() from public, anon, authenticated;
grant execute on function public.fn_compras_historial_recalcular() to service_role;
grant execute on function public.fn_compras_temporada_recalcular() to service_role;
