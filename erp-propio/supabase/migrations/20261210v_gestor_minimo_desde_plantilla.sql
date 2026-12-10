-- Gestor 2.0 (Rober, 10/12/2026):
-- (Al crear un pedido, el frontend aplaza el proveedor hasta el lunes con fn_compras2_aplazar.)
-- Pedido mínimo y portes gratis: si «Condiciones» no tiene el dato, se toma de la plantilla del proveedor
--    descargada (compra_proveedor_plantilla, la más reciente). Portes: los de Canarias.
create or replace function public.fn_compras_semanal_proveedores()
 returns table(proveedor_codigo text, proveedor_nombre text, articulos integer, agotados integer, con_peticion integer, unidades numeric, importe numeric, compra_minima numeric, dias_entrega integer, ultimo_pedido date, mas_baratos_en_otro integer, aplazado_hasta date, aplazado_motivo text, portes_gratis_desde numeric, condiciones_erp boolean, raros_por_decidir integer)
 language sql
 stable
 set search_path to 'public'
as $function$
  with pl as (
    select distinct on (t.proveedor_codigo) t.proveedor_codigo, t.pedido_minimo, t.portes_gratis_canarias
      from public.compra_proveedor_plantilla t
     where t.proveedor_codigo is not null
     order by t.proveedor_codigo, t.anio desc nulls last, t.cargada_en desc
  )
  select l.proveedor_codigo, max(l.proveedor_nombre), count(*)::integer,
         count(*) filter (where l.stock_actual <= 0)::integer,
         count(*) filter (where l.peticiones > 0)::integer,
         sum(l.cantidad_sugerida), sum(l.importe),
         coalesce(max(c.pedido_minimo), nullif(max(pr.compra_minima), 0), max(pl.pedido_minimo)),
         coalesce(max(c.plazo_dias), max(pr.dias_entrega))::integer,
         max(pr.fecha_ultimo_pedido),
         count(l.mejor_proveedor)::integer,
         max(a.hasta) filter (where a.hasta >= current_date), max(a.motivo) filter (where a.hasta >= current_date),
         coalesce(max(c.portes_gratis_desde), max(pl.portes_gratis_canarias)), bool_or(c.proveedor_codigo is not null),
         count(*) filter (where l.tipo = 'raro' and l.decision is null)::integer
    from public.fn_compras_semanal_propuesta(null) l
    left join public.proveedor pr on pr.codigo = l.proveedor_codigo
    left join public.compra_proveedor_condicion c on c.proveedor_codigo = l.proveedor_codigo
    left join public.compra_propuesta_aplazada a on a.proveedor_codigo = l.proveedor_codigo
    left join pl on pl.proveedor_codigo = l.proveedor_codigo
   group by l.proveedor_codigo
$function$;
