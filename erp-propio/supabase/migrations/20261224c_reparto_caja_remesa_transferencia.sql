-- Caja del repartidor (Rober, 24/12/2026): «Añadir a mi caja» admite también facturas de remesa o transferencia.
-- Si el cliente la paga en mano al repartidor, tiene que poder apuntarla (antes: «los de remesa o transferencia los
-- cobra el banco»). Ojo en oficina: cobrada en mano, hay que quitarla de la remesa en GeminisWin para no cobrarla dos veces.
-- Bizum sigue fuera (no pasa por el repartidor). Lo demás, igual que en 20261221d.

create or replace function reparto_privado.cobro_posterior_lineas(p_rep text, p_texto text, p_mias boolean)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'rt', x.rt, 'rn', x.rn, 'vt', x.vt, 'vn', x.vn, 'factura', x.factura, 'cliente', x.cliente, 'total', x.total,
           'pagado', x.pagado, 'forma_pago', x.forma_pago, 'medio', x.medio, 'fecha', x.fecha, 'ruta', x.ruta,
           'entregado_en', x.entregado_en, 'mia', x.cobro_posterior_por is not null) order by x.fecha desc, x.factura), '[]'::jsonb)
    from (
      select l.tienda_terminal_codigo rt, l.numero rn, l.venta_tienda_codigo vt, l.venta_numero vn, g.factura_numero factura,
             coalesce(nullif(g.nombre_cliente, ''), l.contacto, 'Sin nombre') cliente, g.total, coalesce(g.total_pagado, 0) pagado,
             g.forma_pago_texto forma_pago, l.cobro_medio medio, r.fecha, r.ruta_codigo ruta, l.entregado_en, l.cobro_posterior_por
        from reparto_linea l
        join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
        join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
       where l.estado = 'entregado' and l.incidencia is null and l.cobro_descartado_en is null and not r.oculto
         and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005 and not reparto_privado.gw_factura_pagada(g.factura_numero)
         and coalesce(g.forma_pago_texto, '') !~* 'bizum'
         and not exists (select 1 from reparto_linea n join reparto r2 on r2.tienda_terminal_codigo = n.tienda_terminal_codigo and r2.numero = n.numero
                          where n.venta_tienda_codigo = l.venta_tienda_codigo and n.venta_numero = l.venta_numero and n.estado <> 'anulado'
                            and (n.tienda_terminal_codigo, n.numero) <> (l.tienda_terminal_codigo, l.numero)
                            and (r2.fecha > r.fecha or (r2.fecha = r.fecha and n.numero > l.numero)))
         and case when p_mias then l.cobro_posterior_por = p_rep
                  else (l.cobro_posterior_por is null
                        and (l.motivo_no_cobro is not null or l.marcado_por is null or l.entregado_en is null or g.total < 0 /* abono_entregado */
                             or coalesce(g.forma_pago_texto, '') ~* '(remesa|transfer|confirming|pagar[eé]|efecto)' /* banco_en_mano */)
                        and length(regexp_replace(coalesce(p_texto, ''), '\D', '', 'g')) >= 4
                        and (regexp_replace(coalesce(g.factura_numero, ''), '\D', '', 'g') like regexp_replace(p_texto, '\D', '', 'g') || '%' or g.venta_numero::text = regexp_replace(p_texto, '\D', '', 'g') /* albaran_credito */)) end
       limit 30) x
$function$;

create or replace function reparto_privado.cobro_suelto_lineas(p_rep text, p_texto text, p_mias boolean)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'rt', 'SUELTO', 'rn', 0, 'vt', g.venta_tienda_codigo, 'vn', g.venta_numero, 'factura', g.factura_numero,
           'cliente', coalesce(nullif(g.nombre_cliente, ''), 'Sin nombre'), 'total', g.total, 'pagado', coalesce(g.total_pagado, 0),
           'forma_pago', g.forma_pago_texto, 'medio', s.medio, 'fecha', g.fecha, 'ruta', null, 'entregado_en', null,
           'mia', s.id is not null, 'suelto', true) order by g.fecha desc, g.factura_numero), '[]'::jsonb)
    from (select * from reparto_gw_venta g
           where g.borrada_gw_en is null and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005 and not reparto_privado.gw_factura_pagada(g.factura_numero)
             and coalesce(g.forma_pago_texto, '') !~* 'bizum'
             and not exists (select 1 from reparto_linea l where l.venta_tienda_codigo = g.venta_tienda_codigo and l.venta_numero = g.venta_numero and l.estado <> 'anulado')
             and case when p_mias then exists (select 1 from reparto_cobro_suelto s where s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero
                                                  and s.repartidor_codigo = p_rep and s.liquidacion_id is null)
                      else (not exists (select 1 from reparto_cobro_suelto s where s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero)
                            and g.fecha > current_date - 365
                            and length(regexp_replace(coalesce(p_texto, ''), '\D', '', 'g')) >= 4
                            and (regexp_replace(coalesce(g.factura_numero, ''), '\D', '', 'g') like regexp_replace(p_texto, '\D', '', 'g') || '%' or g.venta_numero::text = regexp_replace(p_texto, '\D', '', 'g') /* albaran_credito */)) end
           limit 30) g
    left join reparto_cobro_suelto s on s.venta_tienda_codigo = g.venta_tienda_codigo and s.venta_numero = g.venta_numero and s.liquidacion_id is null
$function$;
