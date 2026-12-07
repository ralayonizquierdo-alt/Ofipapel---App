-- Control de Repartos: los pedidos del mismo cliente salen juntos (Rober, 7/12/2026: los 5 albaranes de The Ritz Carlton
-- salían partidos por uno de Hotel Roca Nivaria marcado en el mismo minuto). Se sigue ordenando por hora de entrega
-- (o por el orden de la ruta si aún no se ha marcado), pero tomando la del primer pedido de ese cliente.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_control_lineas'::regproc);
  a1 text := $a$order by x.t is null, x.t, x.orden nulls last)$a$;
  b1 text := $a$order by x.gt is null, x.gt, x.go nulls last, x.cliente, x.t, x.orden nulls last)$a$;
  a2 text := $a$        from (select l.venta_tienda_codigo vt,$a$;
  b2 text := $a$        from (select y.*, min(y.t) over (partition by y.cliente) gt, min(y.orden) over (partition by y.cliente) go
                from (select l.venta_tienda_codigo vt,$a$;
  a3 text := $a$not reparto_privado.linea_retirada(l.venta_tienda_codigo, l.venta_numero, l.estado)) x)$a$;
  b3 text := $a$not reparto_privado.linea_retirada(l.venta_tienda_codigo, l.venta_numero, l.estado)) y) x)$a$;
begin
  if position(b1 in d) = 0 then
    if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'fn_reparto_control_lineas: no encuentro dónde cambiar el orden'; end if;
    d := replace(replace(replace(d, a1, b1), a2, b2), a3, b3);
    execute d;
  end if;
end $$;
