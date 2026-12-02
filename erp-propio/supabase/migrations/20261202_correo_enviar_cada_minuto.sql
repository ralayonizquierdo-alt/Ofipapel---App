-- La cola de correo (correo_pendiente → función correo-enviar) pasaba cada 10 minutos. Con los PDF de presupuestos a las
-- tabletas eso era demasiado (Rober, 2/12/2026): ahora pasa cada minuto. Si no hay nada en cola, la función termina al momento.
select cron.alter_job(jobid, schedule := '* * * * *') from cron.job where jobname = 'erp_enviar_correos';
