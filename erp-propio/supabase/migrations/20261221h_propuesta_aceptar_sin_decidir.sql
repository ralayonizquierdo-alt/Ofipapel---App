-- Rober, 19/12/2026: «"Sin decidir" lo dejo cuando no quiero hacer cambios». Aceptar la propuesta ya no exige decidir
-- todas las diferencias: la que queda sin decidir (o en «Reclamar») deja la línea del pedido tal como se pidió,
-- también en el precio (antes el precio del documento se pasaba al pedido aunque no se hubiera aceptado).
-- Se retoca la función que ya existe, sin reescribirla entera, y se comprueba que los dos cambios han entrado.
do $mig$
declare
  v_def text := pg_get_functiondef('public.fn_compras_propuesta_aceptar(bigint)'::regprocedure);
  v_a text := E'  if v_sin_decidir > 0 then\n    raise exception ''Quedan % diferencias sin decidir (reclamar, aceptar o excluir).'', v_sin_decidir;\n  end if;\n';
  v_b text := E'    if dl is not null then v_precio := (dl->>0)::numeric; v_dto := (dl->>1)::numeric; end if;\n';
  v_b2 text := E'    select x into p from jsonb_array_elements(coalesce(v_c->''precio'', ''[]'')) x where (x->>''n'')::int = r.n limit 1;\n'
            || E'    if dl is not null and (p is null or v_dec->>(''precio:'' || r.n) = ''aceptar'') then v_precio := (dl->>0)::numeric; v_dto := (dl->>1)::numeric; end if;\n';
begin
  if strpos(v_def, v_a) = 0 or strpos(v_def, v_b) = 0 then
    raise exception 'fn_compras_propuesta_aceptar no es la versión esperada: no se toca.';
  end if;
  execute replace(replace(v_def, v_a, ''), v_b, v_b2);
end
$mig$;
