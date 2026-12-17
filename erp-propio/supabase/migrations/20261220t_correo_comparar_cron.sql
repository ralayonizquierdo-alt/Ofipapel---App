-- Rober, 17/12/2026: E-milio comparaba mal (doblaba o partía cantidades cuando el precio cambiaba mucho, no veía el
-- descuento de cabecera de Pilot, contaba los regalos como pedido). La comparación corregida vive, de momento, en la
-- función aparte «correo-comparar», que repasa las comparaciones pendientes que aún no llevan la marca «v: 2».
-- Solo llama cuando hay algo que repasar (no gasta nada en vacío).
select cron.schedule('erp_correo_comparar', '*/2 * * * *', $cron$select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-comparar', body := '{}'::jsonb,
         headers := public.fn_cabeceras_internas(), timeout_milliseconds := 300000)
  where exists (select 1 from public.correo_proveedor_documento d
                 where d.tipo in ('propuesta', 'albaran', 'factura') and d.estado = 'nuevo' and d.propuesta_aplicada_en is null
                   and d.pedido_numero is not null and d.comprobacion is not null
                   and d.creado_en > now() - interval '10 days' and d.comprobacion->>'v' is null)$cron$);
