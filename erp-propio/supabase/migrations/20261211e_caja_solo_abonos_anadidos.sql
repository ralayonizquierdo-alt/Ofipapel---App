-- Caja (Rober, 11/12/2026): un abono solo resta de lo que entrega el repartidor si ÉL lo ha añadido a su caja
-- («Lo devuelvo en efectivo», cobro_posterior_por). Los abonos validados en almacén siguen saliendo en las
-- incidencias («Contado · entregada, sin liquidar»), pero ya no restan solos al liquidar.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fn_app_rep_liquidar';
  if position('if v_imp < 0 and x.cobro_posterior_por is null then' in d) = 0 then
    d := replace(d, 'if v_imp < 0 and x.abono_validado_en is null and x.cobro_posterior_por is null then',
                    'if v_imp < 0 and x.cobro_posterior_por is null then');
    if position('if v_imp < 0 and x.cobro_posterior_por is null then' in d) = 0 then
      raise exception 'fn_app_rep_liquidar: no encuentro dónde parchear';
    end if;
    execute d;
  end if;
end $$;
