-- Rober, 16/12/2026: los Canson/Basik/Guarro con Hamelin como proveedor habitual y sin referencia de Fila
-- (48 artículos) no se vuelven a pedir: se vende el stock antiguo que queda. Se marcan «bajo pedido»
-- (mínimo y máximo 0, fuera de la propuesta semanal y de Campañas). Ejecutado el 16/12/2026; se guarda aquí como registro.
insert into compra_articulo_decision (articulo_codigo, decision, motivo, decidido_por)
select ar.codigo_interno, 'bajo_pedido', 'Canson/Basik antiguo sin referencia de Fila: no se vuelve a pedir, se vende el stock que queda (Rober 16/12/2026)', 'claude-code'
  from articulo ar join v_lst_articulos v on v.codigo_interno = ar.codigo_interno
 where ar.proveedor_habitual_codigo = '05535' and ar.fecha_baja is null
   and v.marca ilike any (array['%canson%', '%basik%', '%guarro%']) and v.marca not ilike '%no canson%' and v.marca not ilike '%basika%'
   and not exists (select 1 from articulo_proveedor ap where ap.articulo_codigo = ar.codigo_interno and ap.proveedor_codigo = '03026'
                                                   and nullif(btrim(ap.codigo_compra), '') is not null)
on conflict (articulo_codigo) do update set decision = 'bajo_pedido', motivo = excluded.motivo, decidido_por = 'claude-code', decidido_en = now();
select public.fn_compras_politica_aplicar(null, '05535');
