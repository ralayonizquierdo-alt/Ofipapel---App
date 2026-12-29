-- Acuerdos de precios: el margen pasa a calcularse sobre el COSTE, como en GeminisWin (Rober, 29/12/2026: «el margen de
-- la T3 no es 33,4 sino 50 %»). Antes era sobre el precio de venta.
do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdos_precios_lista(boolean)'::regprocedure);
begin
  v_def := replace(v_def, $a$sum(l.precio - l.coste_acuerdo) filter (where l.precio > 0 and l.coste_acuerdo > 0)
             / nullif(sum(l.precio) filter (where l.precio > 0 and l.coste_acuerdo > 0), 0) margen_acuerdo$a$,
    $a$sum(l.precio - l.coste_acuerdo) filter (where l.precio > 0 and l.coste_acuerdo > 0)
             / nullif(sum(l.coste_acuerdo) filter (where l.precio > 0 and l.coste_acuerdo > 0), 0) margen_acuerdo$a$);
  v_def := replace(v_def, $a$sum(l.precio - l.coste_hoy) filter (where l.precio > 0 and l.coste_hoy > 0)
             / nullif(sum(l.precio) filter (where l.precio > 0 and l.coste_hoy > 0), 0) margen_hoy$a$,
    $a$sum(l.precio - l.coste_hoy) filter (where l.precio > 0 and l.coste_hoy > 0)
             / nullif(sum(l.coste_hoy) filter (where l.precio > 0 and l.coste_hoy > 0), 0) margen_hoy$a$);
  v_def := replace(v_def, $a$(l.precio - l.coste_hoy) / l.precio < v_par.margen_minimo_pct / 100$a$,
    $a$(l.precio - l.coste_hoy) / l.coste_hoy < v_par.margen_minimo_pct / 100$a$);
  if v_def not like '%sum(l.coste_hoy) filter%' or v_def not like '%/ l.coste_hoy < v_par%' then
    raise exception 'fn_acuerdos_precios_lista no tiene la forma esperada';
  end if;
  execute v_def;
end $$;
