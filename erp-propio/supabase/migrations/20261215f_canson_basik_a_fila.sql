-- Canson / Basik / Guarro: ahora en exclusiva Fila (03026), ya no Hamelin (05535). Rober, 15/12/2026.
-- Solo en el ERP (GeminisWin no se toca):
--   1. Pasan a Fila como proveedor habitual los artículos de esas marcas que tienen referencia de Fila
--      (compra_articulo_proveedor_erp, para que la carga de GeminisWin no lo deshaga).
--   2. Se quitan sus referencias de Hamelin (articulo_proveedor; la auditoría guarda lo borrado).
--   3. Las compras pasadas NO se tocan: son histórico.
-- Los artículos de esas marcas sin referencia de Fila se quedan como están: no están en la tarifa de Fila ni en
-- la de Hamelin y su última compra es de 2000-2018. Se deciden aparte.

create temporary table _cb on commit drop as
select ar.codigo_interno, ar.proveedor_habitual_codigo hab
  from articulo ar join v_lst_articulos v on v.codigo_interno = ar.codigo_interno
 where v.marca ilike any (array['%canson%', '%basik%', '%guarro%'])
   and v.marca not ilike '%no canson%' and v.marca not ilike '%basika%'
   and exists (select 1 from articulo_proveedor ap where ap.articulo_codigo = ar.codigo_interno and ap.proveedor_codigo = '03026'
                                                   and nullif(btrim(ap.codigo_compra), '') is not null);

insert into compra_articulo_proveedor_erp (articulo_codigo, proveedor_codigo, proveedor_anterior, cambiado_por)
select codigo_interno, '03026', hab, 'claude-code' from _cb where hab = '05535'
on conflict (articulo_codigo) do update set proveedor_codigo = '03026', cambiado_por = 'claude-code', cambiado_en = now();

update articulo set proveedor_habitual_codigo = '03026'
 where codigo_interno in (select codigo_interno from _cb where hab = '05535');

delete from articulo_proveedor where proveedor_codigo = '05535' and articulo_codigo in (select codigo_interno from _cb);

select public.fn_compras_politica_aplicar(null, '03026');
