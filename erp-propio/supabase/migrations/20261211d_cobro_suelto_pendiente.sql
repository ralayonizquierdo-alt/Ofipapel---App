-- Cobros fuera de reparto: solo ventas PENDIENTES de pago (Rober, 11/12/2026). Ya se exigía importe pendiente en
-- reparto_gw_venta; además se mira la factura de GeminisWin (gw_factura): si allí ya está pagada, no sale.
create or replace function reparto_privado.gw_factura_pagada(p_factura text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select abs(coalesce(f.total_pendiente, 1)) < 0.005 from gw_factura f
                    where f.numero = nullif(regexp_replace(split_part(btrim(coalesce(p_factura, '')), ' ', 1), '\D', '', 'g'), '')::bigint
                    order by f.copiado_en desc limit 1), false)
$$;

do $$ declare d text; begin
  d := pg_get_functiondef('reparto_privado.cobro_suelto_lineas(text,text,boolean)'::regprocedure);
  if position('gw_factura_pagada' in d) = 0 then
    d := replace(d, 'where abs(g.total - coalesce(g.total_pagado, 0)) > 0.005', 'where abs(g.total - coalesce(g.total_pagado, 0)) > 0.005 and not reparto_privado.gw_factura_pagada(g.factura_numero)');
    if position('gw_factura_pagada' in d) = 0 then raise exception 'cobro_suelto_lineas: no encuentro dónde parchear'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('reparto_privado.cobro_posterior_lineas(text,text,boolean)'::regprocedure);
  if position('gw_factura_pagada' in d) = 0 then
    d := replace(d, 'and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005', 'and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005 and not reparto_privado.gw_factura_pagada(g.factura_numero)');
    if position('gw_factura_pagada' in d) = 0 then raise exception 'cobro_posterior_lineas: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;
