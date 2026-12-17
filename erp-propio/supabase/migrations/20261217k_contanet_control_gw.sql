-- Control ContaNet ↔ GeminisWin: ¿lo que Mónica contabiliza coincide con las ventas y compras de Ofipapel? (Rober, 17/12/2026)
--
-- fn_cn_control_gw(desde, hasta) devuelve SOLO las diferencias, una por fila, para que Mónica las revise:
--   VENTAS · FACTURAS   asientos «Fra.: NNNNNNNSS» (SS = serie: 02 oficina AA, 04 el resto) ↔ gw_factura (numero).
--                       Importe ContaNet = haber − debe de las cuentas 7 y 477 (base + IGIC) ↔ total de GW.
--   VENTAS · TICKETS    asientos «Vtas.: … Of.:OO» ↔ gw_venta sin factura, por oficina y día.
--   COMPRAS             asientos «Compra F.:» y «F. Prov.:» (proveedor = cuenta 400/410, nº factura del proveedor) ↔
--                       gw_factura_proveedor y gw_pedido_proveedor.numero_factura.
--                       Importe ContaNet = haber − debe de las 40/41. El de GW es el de la factura de proveedor; en
--                       pedidos solo se compara si hay factura de proveedor (el total del pedido de GW lleva gastos
--                       repercutidos y no es el importe de la factura).
-- Diferencias de 1 o 2 céntimos se marcan «redondeo» (GW calcula el IGIC con 3 decimales).
-- Usa la carga vigente del espejo. Solo service_role / gerencia.

create or replace function fn_cn_control_gw(p_desde date default '2026-01-01', p_hasta date default current_date)
returns table (apartado text, problema text, fecha date, documento text, tercero text,
               importe_contanet numeric, importe_gw numeric, diferencia numeric, asiento_contanet int)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
with carga as (select id from cn_carga where empresa = '22' and estado = 'completa' order by id desc limit 1),
-- ── Ventas: facturas ──
vc as (
  select x.asiento, min(x.fecha) fecha, left(x.d, length(x.d) - 2)::bigint numero, right(x.d, 2) serie,
         sum(x.haber - x.debe) filter (where x.cuenta ~ '^(7|477)') importe,
         min(x.cuenta) filter (where x.cuenta like '43%') cta, min(x.concepto) concepto
    from (select a.*, (regexp_match(a.concepto, '^Fra\.: ([0-9]+)'))[1] d from cn_apunte a
           where a.carga_id = (select id from carga) and a.concepto like 'Fra.:%') x
   where x.d is not null and length(x.d) > 2
   group by x.asiento, x.d having bool_or(x.cuenta ~ '^(70|477)')),
vg as (select oficina, numero, case when oficina = 'AA' then '02' else '04' end serie, fecha, cliente_codigo, nombre,
              coalesce(total, 0) total from gw_factura where fecha between p_desde and p_hasta),
ventas_fac as (
  select 'Ventas · facturas'::text apartado,
         case when g.numero is null then 'En ContaNet y no en GeminisWin'
              when c.asiento is null then 'Factura de GeminisWin sin contabilizar'
              when abs(c.importe - g.total) <= 0.02 then 'Redondeo'
              else 'Importe distinto' end problema,
         coalesce(g.fecha, c.fecha) fecha, coalesce(g.numero, c.numero)::text || ' (' || coalesce(g.oficina, 'serie ' || c.serie) || ')' documento,
         coalesce(g.cliente_codigo || ' ' || g.nombre, split_part(c.concepto, '->', 2)) tercero,
         c.importe, g.total, coalesce(c.importe, 0) - coalesce(g.total, 0), c.asiento
    from vc c full join vg g on g.numero = c.numero and g.serie = c.serie
   where coalesce(g.fecha, c.fecha) between p_desde and p_hasta
     and (g.numero is null or c.asiento is null or c.importe <> g.total)),
-- ── Ventas: tickets por oficina y día ──
tc as (select (regexp_match(a.concepto, 'Of\.:([0-9A-Z]+)'))[1] ofi, a.fecha, sum(a.haber - a.debe) filter (where a.cuenta ~ '^(7|477)') importe,
              min(a.asiento) asiento
         from cn_apunte a where a.carga_id = (select id from carga) and a.concepto like 'Vtas.:%' group by 1, 2),
tg as (select oficina ofi, fecha, sum(coalesce(total, 0)) importe from gw_venta
        where fecha between p_desde and p_hasta and factura_id is null group by 1, 2),
ventas_tic as (
  select 'Ventas · tickets (día y oficina)',
         case when g.ofi is null then 'En ContaNet y no en GeminisWin'
              when c.ofi is null then 'Ventas del día sin contabilizar'
              when abs(c.importe - g.importe) <= 0.02 then 'Redondeo' else 'Importe distinto' end,
         coalesce(g.fecha, c.fecha), 'Oficina ' || coalesce(g.ofi, c.ofi), null::text,
         c.importe, g.importe, coalesce(c.importe, 0) - coalesce(g.importe, 0), c.asiento
    from tc c full join tg g using (ofi, fecha)
   where coalesce(g.fecha, c.fecha) between p_desde and p_hasta
     and (g.ofi is null and c.importe <> 0 or c.ofi is null and g.importe <> 0 or c.importe <> g.importe)),
-- ── Compras ──
cc as (select x.asiento, min(x.fecha) fecha, btrim((regexp_match(min(x.concepto), '^(Compra F\.|F\. Prov\.): (.*?)->'))[2]) numfac,
              right(min(x.cuenta) filter (where x.cuenta ~ '^4[01]'), 5) prov, sum(x.haber - x.debe) filter (where x.cuenta ~ '^4[01]') importe,
              split_part(min(x.concepto), '->', 2) nombre
         from cn_apunte x where x.carga_id = (select id from carga) and (x.concepto like 'Compra F.:%' or x.concepto like 'F. Prov.:%')
        group by x.asiento),
ccg as (select prov, numfac, min(fecha) fecha, sum(importe) importe, min(asiento) asiento, min(nombre) nombre from cc group by 1, 2),
gp as (select proveedor_codigo prov, btrim(numero_factura) numfac, min(coalesce(fecha_l, fecha_albaran, fecha_hora::date)) fecha
         from gw_pedido_proveedor where btrim(coalesce(numero_factura, '')) <> '' group by 1, 2),
gf as (select proveedor_codigo prov, btrim(numero) numfac, min(fecha) fecha, sum(total) total from gw_factura_proveedor group by 1, 2),
cg as (select prov, numfac, coalesce(gf.fecha, gp.fecha) fecha, gf.total from gf full join gp using (prov, numfac)),
compras as (
  select 'Compras',
         case when g.prov is null then 'En ContaNet y no en GeminisWin'
              when c.prov is null then 'Factura de proveedor sin contabilizar'
              when abs(c.importe - g.total) <= 0.02 then 'Redondeo' else 'Importe distinto' end,
         coalesce(c.fecha, g.fecha), 'Fra. ' || coalesce(g.numfac, c.numfac), coalesce(g.prov, c.prov) || ' ' || coalesce(p.nombre, c.nombre, ''),
         c.importe, g.total, case when g.total is not null then coalesce(c.importe, 0) - g.total end, c.asiento
    from ccg c full join cg g using (prov, numfac)
    left join proveedor p on p.codigo = coalesce(g.prov, c.prov)
   where coalesce(c.fecha, g.fecha) between p_desde and p_hasta
     and (g.prov is null or c.prov is null or g.total is not null and c.importe <> g.total))
select * from ventas_fac union all select * from ventas_tic union all select * from compras
order by 1, 2, 3, 4
$$;
revoke all on function fn_cn_control_gw(date, date) from public, anon, authenticated;
