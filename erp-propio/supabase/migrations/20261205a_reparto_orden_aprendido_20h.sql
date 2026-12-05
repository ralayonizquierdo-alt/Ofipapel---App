-- El aprendizaje del orden de reparto pasa de las 21:47 a las 20:00 (Rober, 5/12/2026: a esa hora ya no se generan
-- rutas y el día de reparto está terminado). pg_cron va en UTC: 20:00 en Canarias en invierno, 21:00 en verano.
select cron.alter_job(jobid, schedule := '0 20 * * *') from cron.job where jobname = 'erp_reparto_orden_aprendido';
