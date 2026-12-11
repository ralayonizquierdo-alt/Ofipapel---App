-- Abonos validados en «Contado · entregada, sin liquidar todavía» (Rober, 11/12/2026).
-- Antes, un abono desaparecía de las incidencias en cuanto el almacén lo validaba: por_cobrar solo cogía lo que tenía
-- importe pendiente POSITIVO. Ahora el abono validado y aún sin liquidar sale en negativo junto a las facturas de contado
-- (resta del total), y la Caja lo liquida como una línea más: lo que el repartidor entrega es lo cobrado menos lo devuelto.
-- Solo desde el 19/11/2026 (cuando empezó la validación de abonos) y solo lo que en GeminisWin sigue pendiente.
do $$
declare d text;
begin
  -- 1) La lista: también los abonos validados con importe pendiente negativo.
  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('abono_validado_en is not null' in d) = 0 then
    d := replace(d,
      'and coalesce(g.total, v.total) - coalesce(g.total_pagado, v.total_pagado, 0) > 0.005)',
      'and (coalesce(g.total, v.total) - coalesce(g.total_pagado, v.total_pagado, 0) > 0.005
            or (coalesce(g.total, v.total) - coalesce(g.total_pagado, v.total_pagado, 0) < -0.005
                and l.abono_validado_en is not null and r.fecha >= date ''2026-11-19'')))');
    if position('abono_validado_en is not null' in d) = 0 then raise exception 'por_cobrar: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  -- 2) La Caja: el abono validado se liquida por su importe negativo (antes se truncaba a 0).
  d := pg_get_functiondef('fn_app_rep_liquidar(uuid,jsonb,numeric,text,numeric)'::regprocedure);
  if position('x.abono_validado_en' in d) = 0 then
    d := replace(d, 'l.cobro_medio, l.marcado_por mpor,', 'l.cobro_medio, l.marcado_por mpor, l.abono_validado_en,');
    d := replace(d,
      'v_imp := round(greatest(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 0), 2);',
      'v_imp := round(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 2);
    if v_imp < 0 and x.abono_validado_en is null then v_imp := 0; end if;');
    d := replace(d, 'v_desc := least(v_desc, v_esp);', 'v_desc := greatest(least(v_desc, v_esp), 0);');
    if position('x.abono_validado_en is null' in d) = 0 or position('greatest(least(v_desc' in d) = 0 then
      raise exception 'fn_app_rep_liquidar: no encuentro dónde parchear';
    end if;
    execute d;
  end if;
end $$;
