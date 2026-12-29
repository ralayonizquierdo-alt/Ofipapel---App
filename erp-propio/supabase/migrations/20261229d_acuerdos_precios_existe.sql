-- Acuerdos de precios: marcar las líneas del acuerdo de GeminisWin cuyo código no es un artículo (Rober, 29/12/2026: QUANTUM
-- tiene «,77224A» y «,77224B», los rollos térmicos en paquetes de 8 y 48). No van en los Excel: la importación de GeminisWin
-- no las reconocería.
do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdo_precio_detalle(text)'::regprocedure);
begin
  if v_def like '%''existe''%' then return; end if;
  execute replace(v_def, $a$'unidades', u.unidades,$a$,
    $a$'unidades', u.unidades,
           'existe', exists (select 1 from articulo x where x.codigo_interno = l.articulo_codigo),$a$);
end $$;
