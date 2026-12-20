-- PROPUESTA, SIN APLICAR (Rober, 20/12/2026): lanzar cada 10 minutos la función «factura-a-pedido», que crea el pedido
-- del ERP desde la factura que E-milio ya guardó, solo para los proveedores con la regla activa
-- (compra_proveedor_factura_pedido.activo). Mismo mecanismo que «erp_correo_comparar»: pg_cron + pg_net, con la clave
-- interna que fn_cabeceras_internas() lee del Vault (aquí no va ninguna clave).
-- Solo llama cuando hay algo que hacer (no gasta nada en vacío). La condición es la misma que usa la función para
-- elegir: factura reciente de un proveedor con regla, sin pedido enlazado, no descartada, sin pedido ya creado y sin
-- un aviso anterior de esta misma función (descuadre o fallo: esas se reintentan a mano, no en bucle).
-- Antes de aplicarla tiene que estar desplegada la función «factura-a-pedido» (sin verificación de JWT, como
-- correo-comparar: la entrada la protege la clave interna).
select cron.schedule('erp_factura_a_pedido', '*/10 * * * *', $cron$select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/factura-a-pedido', body := '{}'::jsonb,
         headers := public.fn_cabeceras_internas(), timeout_milliseconds := 300000)
  where exists (select 1 from public.correo_proveedor_documento d
                  join public.compra_proveedor_factura_pedido g on g.proveedor_codigo = d.proveedor_codigo and g.activo
                 where d.tipo = 'factura' and d.pedido_numero is null and d.estado <> 'descartado'
                   and d.creado_en > now() - interval '10 days'
                   and (d.error is null or d.error not like 'Pedido desde la factura: %')
                   and not exists (select 1 from public.compra_factura_pedido c
                                    where c.documento_id = d.id and c.estado = 'creado'))$cron$);
