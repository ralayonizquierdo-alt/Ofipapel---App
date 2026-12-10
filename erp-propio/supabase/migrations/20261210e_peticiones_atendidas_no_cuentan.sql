-- Las peticiones de GeminisWin en estado 2 «Atendida» ya no cuentan en la propuesta (Rober, 10/12/2026: «atendida es
-- que se cambió manualmente… atendida es que está atendida»). 20261220g las contaba como demanda por pedir junto a las
-- 1 Pendiente y 3 Parcial tramitada: eran 68 peticiones y 4.791 unidades de más en la propuesta (p. ej. la etiqueta
-- Mattio 27240 pedía 30 en vez de 25 por dos peticiones atendidas de 2 y 5).
-- Siguen contando 1 Pendiente y 3 Parcial tramitada (lo que falte por tramitar). Mismo cambio en fn_compras_crear_pedido.
do $$
declare f text; v text; n int;
begin
  foreach f in array array['public.fn_compras_semanal_propuesta(text)', 'public.fn_compras_crear_pedido']
  loop
    v := pg_get_functiondef(case when f like '%(%' then f::regprocedure else f::regproc::oid end);
    n := (length(v) - length(replace(v, 'g.estado in (1, 2, 3)', ''))) / length('g.estado in (1, 2, 3)');
    if n = 0 then raise exception '% no tiene el trozo esperado', f; end if;
    execute replace(v, 'g.estado in (1, 2, 3)', 'g.estado in (1, 3)');
  end loop;
end $$;
