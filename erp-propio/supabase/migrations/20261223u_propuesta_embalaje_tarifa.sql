-- Gestor 2.0: la cantidad sugerida va siempre en múltiplos del embalaje del proveedor.
--
-- Antes solo se redondeaba hacia arriba con las «unidades por caja» de la ficha del artículo.
-- Ahora el embalaje sale de la última tarifa cargada de ese proveedor, y solo si la última
-- compra que se le hizo ya era múltiplo de ese embalaje: en varias tarifas el dato es la caja
-- grande del fabricante (144) y no lo que de verdad se pide (12), y fiarse a ciegas dispararía
-- los pedidos. Si la tarifa no lo confirma, se sigue con las unidades por caja de la ficha.
--
-- Redondeo: al múltiplo más cercano. Se sube para completar el embalaje; se baja cuando sobra
-- menos de medio embalaje, siempre que lo pedido cubra los encargos de clientes y deje el
-- stock por encima del mínimo. Nunca se queda en cero.

do $mig$
declare
  d text := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  v_viejo text := $v$  calc2 as (
    select c.*, case when c.minimo > 0 and coalesce(c.unidades_por_caja, 0) > 1 and c.unidades_por_caja <= 2 * c.maximo and c.pedir0 > 0 and not exists (select 1 from compra_articulo_venta_por_unidad f where f.articulo_codigo = c.codigo_interno)
                     then ceil(c.pedir0 / c.unidades_por_caja) * c.unidades_por_caja else c.pedir0 end as pedir
      from calc c
  )$v$;
  v_nuevo text := $v$  emb_tarifa as (
    select distinct on (t.proveedor_codigo, l.articulo_codigo) t.proveedor_codigo as prov, l.articulo_codigo as art, l.unidades_embalaje as u
      from (select distinct on (ct.proveedor_codigo) ct.id, ct.proveedor_codigo from compra_tarifa ct order by ct.proveedor_codigo, ct.fecha_tarifa desc, ct.id desc) t
      join compra_tarifa_linea l on l.tarifa_id = t.id
     where l.articulo_codigo is not null and l.unidades_embalaje > 1
     order by t.proveedor_codigo, l.articulo_codigo, l.linea
  ),
  calc1 as (
    select c.*,
           coalesce(case when z.ultimas_unidades_compradas > 0 and mod(z.ultimas_unidades_compradas, e.u) = 0 then e.u end, c.unidades_por_caja) as emb
      from calc c
      left join emb_tarifa e on e.prov = c.prov and e.art = c.codigo_interno
      left join lateral (select max(y.ultimas_unidades_compradas) as ultimas_unidades_compradas from articulo_proveedor y
                          where y.articulo_codigo = c.codigo_interno and y.proveedor_codigo = c.prov) z on true
  ),
  calc2 as (
    select c.*, case when c.minimo > 0 and coalesce(c.emb, 0) > 1 and c.emb <= 2 * c.maximo and c.pedir0 > 0 and not exists (select 1 from compra_articulo_venta_por_unidad f where f.articulo_codigo = c.codigo_interno)
                     then case when floor(c.pedir0 / c.emb) > 0
                                and c.pedir0 - floor(c.pedir0 / c.emb) * c.emb < c.emb / 2.0
                                and floor(c.pedir0 / c.emb) * c.emb >= c.pedidas - c.camino
                                and c.stock_usado + c.camino - c.pedidas + floor(c.pedir0 / c.emb) * c.emb > c.minimo
                               then floor(c.pedir0 / c.emb) * c.emb
                               else ceil(c.pedir0 / c.emb) * c.emb end
                     else c.pedir0 end as pedir
      from calc1 c
  )$v$;
  n text;
begin
  if position(v_viejo in d) = 0 then raise exception 'No encuentro el bloque calc2 que hay que cambiar.'; end if;
  n := replace(d, v_viejo, v_nuevo);
  if position('c.pedir, nullif(c.unidades_por_caja, 0),' in n) = 0 then raise exception 'No encuentro la columna de la caja.'; end if;
  n := replace(n, 'c.pedir, nullif(c.unidades_por_caja, 0),', 'c.pedir, nullif(c.emb, 0),');
  execute n;
end $mig$;
