-- Abonos y facturas a cero «pendientes de validar en almacén»: solo cuando de verdad se han entregado (Rober, 7/12/2026,
-- CEE en Adeje, factura 1105416: el repartidor la marcó con incidencia «Cerrado por festividad», pasó al reparto siguiente
-- y seguía saliendo como incidencia). Si la venta está en un reparto posterior, la línea vieja no cuenta: sale abajo, en
-- su reparto, y vuelve a la lista cuando el repartidor la entregue allí.
do $$
declare d text := pg_get_functiondef('reparto_privado.abonos_sin_validar()'::regprocedure);
  a text := $a$and l.abono_validado_en is null$a$;
begin
  if position('reparto_linea n2' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'abonos_sin_validar: no encuentro dónde añadir el filtro'; end if;
  d := replace(d, a, a || $b$
       and not exists (select 1 from reparto_linea n2 join reparto r2 on r2.tienda_terminal_codigo = n2.tienda_terminal_codigo and r2.numero = n2.numero
                        where n2.venta_tienda_codigo = l.venta_tienda_codigo and n2.venta_numero = l.venta_numero
                          and (n2.tienda_terminal_codigo, n2.numero) <> (l.tienda_terminal_codigo, l.numero)
                          and n2.estado <> 'anulado'
                          and (r2.fecha > r.fecha or (r2.fecha = r.fecha and n2.numero > l.numero)))$b$);
  execute d;
end $$;
