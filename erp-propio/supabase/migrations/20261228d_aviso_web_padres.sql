-- Aviso «En la web sin haberse comprado» (Rober, 28/12/2026): un código padre (151019) no se compra él, se compran sus
-- hijos (151019002, 151019030…). Cuenta como comprado si se ha liquidado alguno de sus hijos (código padre + 3 cifras).
do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_web(bigint, text)'::regprocedure);
begin
  if v_def like '%length(ar.codigo_interno) + 3%' then return; end if;
  execute replace(v_def, $a$where l.articulo_codigo = ar.codigo_interno and p.estado_pedido = 7$a$,
    $a$where (l.articulo_codigo = ar.codigo_interno or (length(l.articulo_codigo) = length(ar.codigo_interno) + 3
                          and left(l.articulo_codigo, length(ar.codigo_interno)) = ar.codigo_interno))
                     and p.estado_pedido = 7$a$);
end $$;
