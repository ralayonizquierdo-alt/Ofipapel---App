-- Rendimiento (Rober, 27/12/2026). YA APLICADO en producción ese mismo día.
-- 1) «Última copia» de gw_caja_movimiento leía la tabla entera (~1 millón de filas, 1,4 s); con el índice, <1 ms.
--    En producción se creó con CONCURRENTLY, que no vale dentro de una transacción.
create index if not exists gw_caja_movimiento_copiado_en_idx on public.gw_caja_movimiento (copiado_en);

-- 2) Las categorías de la web se recalculaban cada 10 minutos (5,5 s cada vez): ahora cada hora, en el minuto 37.
--    Un cambio puede tardar hasta una hora en verse. Para verlo ya: select public.web_categorias_rehacer();
select cron.alter_job(jobid, schedule := '37 * * * *') from cron.job where jobname = 'web_categorias_cache';
