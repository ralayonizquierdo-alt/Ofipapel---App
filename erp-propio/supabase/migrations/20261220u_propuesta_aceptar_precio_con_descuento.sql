-- Rober, 17/12/2026 (Pilot, pedido 44): al aceptar una propuesta se copiaba a cada línea el DESCUENTO del documento
-- pero no su PRECIO de tarifa. Si el pedido guardaba el mismo neto repartido de otra forma (0,893 con 5,26 %) quedaba
-- 0,893 con 55 %: la mitad. El precio de tarifa y el descuento del documento van siempre juntos.
do $$
declare v text; a text := 'if dl is not null then v_dto := (dl->>1)::numeric; end if;';
begin
  v := pg_get_functiondef('public.fn_compras_propuesta_aceptar(bigint)'::regprocedure);
  if position(a in v) = 0 then raise exception 'No encuentro la línea a corregir.'; end if;
  execute replace(v, a, 'if dl is not null then v_precio := (dl->>0)::numeric; v_dto := (dl->>1)::numeric; end if;');
end $$;
