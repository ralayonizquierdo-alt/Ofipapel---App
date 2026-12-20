-- Rober, 19/12/2026: «E-milio no ha procesado la propuesta de Grafoplás». Venía escrita en el correo, sin adjunto.
-- La función correo-proveedores-texto recoge esos correos, los guarda como PDF y le deja a E-milio la orden «releer».
-- Pasa 2 minutos antes que E-milio (que pasa en los minutos 3, 13, 23…).
select cron.schedule('erp_correo_proveedores_texto', '1-59/10 * * * *', $$select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/correo-proveedores-texto', body := '{}'::jsonb, headers := public.fn_cabeceras_internas(), timeout_milliseconds := 120000)$$);
