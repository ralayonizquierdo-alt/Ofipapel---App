-- Segunda «Ruta 3» en Control de Repartos (Rober, 3/12/2026): el 900056 (ruta 03, fecha 3/12) se generó y se cerró
-- el 2/12 a las 19:41 sin repartidor ni nada marcado, antes de que entrara erp_cerrar con ocultado automático
-- (20261202_reparto_cerrar_sin_movimiento_se_oculta). Sus 33 pedidos están en 900057 (31, Carlos) y 900058 (2).
update public.reparto set oculto = true, actualizado_en = now()
 where tienda_terminal_codigo = '47' and numero = 900056 and generado_erp and repartidor_codigo is null;
