-- Las tarifas 2027 del grupo traen precio bruto Y neto (Rober, 29/11/2026). fn_tarifa_ingesta acepta «pn» (precio neto del
-- fichero): si viene, precio_neto = pn / unidad_precio y descuento_pct = 1 - pn/p. Parche aplicado en vivo con
-- pg_get_functiondef + replace (comprobando que el texto existe).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_tarifa_ingesta(text,text,date,text,jsonb)'::regprocedure);
  if position('nullif((x->>''pn'')::numeric, 0) pn' in d) > 0 then return; end if;
  if position('coalesce(nullif(x->>''t'', ''''), p_tipo_defecto) t' in d) = 0 or position('round(l.p / l.u, 6), 0, case when l.t = ''neto'' then round(l.p / l.u, 6) end,' in d) = 0 then
    raise exception 'No encuentro el texto a sustituir; no cambio nada.';
  end if;
  d := replace(d, 'coalesce(nullif(x->>''t'', ''''), p_tipo_defecto) t', 'coalesce(nullif(x->>''t'', ''''), p_tipo_defecto) t, nullif((x->>''pn'')::numeric, 0) pn');
  d := replace(d, 'round(l.p / l.u, 6), 0, case when l.t = ''neto'' then round(l.p / l.u, 6) end,',
    'round(l.p / l.u, 6), case when l.pn is not null and l.p > 0 then round((1 - l.pn / l.p) * 100, 2) else 0 end, case when l.pn is not null then round(l.pn / l.u, 6) when l.t = ''neto'' then round(l.p / l.u, 6) end,');
  execute d;
end $$;
