-- Repaso automático de «factura-a-pedido» (APLICADA el 23/12/2026): solo trabaja para los proveedores con «automatico»
-- en su regla (hoy, Cial-Sur 08010). Va 4 minutos después de E-milio (correo-proveedores, minuto :03), que guarda el albarán.
select cron.unschedule(jobid) from cron.job where jobname = 'erp_albaran_a_pedido';
select cron.schedule('erp_albaran_a_pedido', '7-59/10 * * * *', $c$
select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/factura-a-pedido', body := '{}'::jsonb,
         headers := public.fn_cabeceras_internas(), timeout_milliseconds := 300000)
$c$);
