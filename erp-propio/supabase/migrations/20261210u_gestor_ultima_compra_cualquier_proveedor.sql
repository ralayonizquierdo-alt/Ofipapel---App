-- Gestor semanal: «última compra» = la más reciente del artículo a CUALQUIER proveedor (Rober, 10/12/2026: el 18305
-- decía 24/09/2024 —la del proveedor de la política— y la última fue el 09/12/2026).
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_semanal_propuesta'::regproc);
  if def like '%) uc on true%' then return; end if;
  nuevo := replace(def, 'po.tipo, d.decision, po.venta_mes, po.plazo_dias, po.ultima_compra_uds, po.ultima_compra_fecha, po.dias_dura_compra',
    'po.tipo, d.decision, po.venta_mes, po.plazo_dias, coalesce(uc.u, po.ultima_compra_uds) as ultima_compra_uds, coalesce(uc.f, po.ultima_compra_fecha) as ultima_compra_fecha, po.dias_dura_compra');
  nuevo := replace(nuevo, '      left join pend pe on pe.articulo_codigo = ar.codigo_interno
',
'      left join pend pe on pe.articulo_codigo = ar.codigo_interno
      left join lateral (select z.ultimas_unidades_compradas u, z.ultima_compra_fecha f from articulo_proveedor z
                          where z.articulo_codigo = ar.codigo_interno and z.ultima_compra_fecha is not null
                          order by z.ultima_compra_fecha desc limit 1) uc on true
');
  if nuevo not like '%coalesce(uc.f, po.ultima_compra_fecha)%' or nuevo not like '%) uc on true%' then raise exception 'Patrón no encontrado'; end if;
  execute nuevo;
end $$;
