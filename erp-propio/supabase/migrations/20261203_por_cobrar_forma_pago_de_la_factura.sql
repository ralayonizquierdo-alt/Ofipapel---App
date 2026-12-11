-- Incidencias de reparto: la forma de pago la manda la FACTURA, no el albarán (Rober, 3/12/2026: «estas facturas aparecen
-- como incidencias, ¿por qué?»). Casos: albarán «CONTADO WEB» o «Pago CONTADO» que la oficina factura después como
-- «Transferencia INMEDIATA» (a menudo porque el repartidor marcó «paga por banco»). Salían como «Contado · entregada, sin
-- liquidar todavía», pero desde el 2/12 lo que va por banco no es incidencia del reparto. Si la venta tiene factura en el
-- espejo (gw_factura), se usa su forma de pago (tipo_credito); si no, la de la venta como hasta ahora.
-- El 3/12 cambiaron 9 facturas (~945 €); ninguna estaba marcada como cobrada en mano por el repartidor.
do $$
declare d text := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
begin
  if position('fpf.tipo_credito' in d) > 0 then return; end if;
  d := replace(d, '''forma_pago'', g.forma_pago_texto', '''forma_pago'', coalesce(nullif(fpf.tipo_credito, ''''), g.forma_pago_texto)');
  d := replace(d, '      left join reparto_gw_venta g on r.origen = ''geminiswin'' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero',
                  '      left join reparto_gw_venta g on r.origen = ''geminiswin'' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero' || chr(10)
               || '      left join lateral (select f.tipo_credito from gw_factura f where g.factura_numero is not null and f.numero::text = split_part(btrim(g.factura_numero), '' '', 1) limit 1) fpf on true');
  if position('fpf.tipo_credito' in d) = 0 or position('left join lateral' in d) = 0 then raise exception 'No se pudo cambiar reparto_privado.por_cobrar'; end if;
  execute d;
end $$;
