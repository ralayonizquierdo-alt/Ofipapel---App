-- La copia de las ventas de GeminisWin no se actualizaba si solo cambiaba la forma de pago (Rober, 6/12/2026: la factura
-- 1101943 04 de Mascots Solution pasó de contado a transferencia inmediata y en la app seguía «Contado · sin liquidar»).
-- fn_reparto_gw_ventas solo reescribe la fila si cambia alguno de los campos que compara; la forma de pago no estaba.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_gw_ventas'::regproc);
  a1 text := $a$where (g.total, g.total_pagado,$a$;
  b1 text := $a$where (g.forma_pago, g.forma_pago_texto, g.total, g.total_pagado,$a$;
  a2 text := $a$(coalesce(excluded.total, g.total), coalesce(excluded.total_pagado$a$;
  b2 text := $a$(coalesce(excluded.forma_pago, g.forma_pago), coalesce(excluded.forma_pago_texto, g.forma_pago_texto), coalesce(excluded.total, g.total), coalesce(excluded.total_pagado$a$;
begin
  if position(b1 in d) = 0 then
    if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'fn_reparto_gw_ventas: no encuentro la comparación'; end if;
    d := replace(replace(d, a1, b1), a2, b2);
    execute d;
  end if;
end $$;
