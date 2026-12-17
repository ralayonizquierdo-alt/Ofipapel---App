-- Control de cobros y pagos: ContaNet frente a GeminisWin.
--
-- GeminisWin pasa cada cobro y cada pago a ContaNet con su número de pago en
-- el concepto ("P. F.: 109073204. Nº: 998052-52." = cobro 998052 de la
-- oficina 52), así que se cruzan uno a uno con gw_cobro / gw_pago_gasto.
--
-- Solo se comparan los pagos que GeminisWin exporta: muchos otros (recibos
-- domiciliados, préstamos, confirming) los contabiliza a mano la asesoría
-- desde el banco, sin número de pago, y no se pueden casar uno a uno.
--
-- Devuelve SOLO diferencias, con las mismas columnas que fn_cn_control_gw.

create or replace function public.fn_cn_control_cobros_pagos(
  p_desde date default '2026-01-01', p_hasta date default current_date)
returns table (apartado text, problema text, fecha date, documento text, tercero text,
               importe_contanet numeric, importe_gw numeric, diferencia numeric, asiento_contanet int)
language sql stable security definer set search_path = public as $$
with carga as (select id from cn_carga where empresa = '22' and estado = 'completa' order by id desc limit 1),
-- ContaNet corta el concepto a 35 caracteres: a veces la oficina llega a
-- medias ("184113-4") o no llega ("184601-"). Se casa por la primera letra de
-- la oficina, o solo por número si no hay oficina y el número es único.
x as (select a.*, m[1]::bigint cod, m[2] ofi, a.concepto like 'P. F.:%' es_cobro
        from cn_apunte a, regexp_match(a.concepto, 'Nº: ([0-9]+)-?([0-9A-Z]{0,2})') m
       where a.carga_id = (select id from carga) and a.concepto ~ '^P\. '
         and a.fecha between p_desde and p_hasta),
-- Cobros: lo que sale de la cuenta del cliente (43).
cc as (select cod, ofi, min(fecha) fecha, sum(haber - debe) filter (where cuenta like '43%') imp,
              min(asiento) asiento, min(cuenta) filter (where cuenta like '43%') cta,
              min(concepto) concepto
         from x where es_cobro and length(ofi) = 2 group by 1, 2),
cg as (select cod_pago cod, oficina ofi, max(fecha_pago) fecha, sum(pagado) imp, bool_and(no_contabilizar) nc,
              min(cliente_codigo) cli, min(numero_factura) fra
         from gw_cobro where fecha_pago between p_desde and p_hasta group by 1, 2),
cobros as (
  select 'Cobros'::text apartado,
         case when g.cod is null then 'En ContaNet y no en GeminisWin'
              when c.cod is null and g.nc then 'Marcado en GeminisWin para no contabilizar'
              when c.cod is null then 'Cobro de GeminisWin sin contabilizar'
              else 'Importe distinto' end problema,
         coalesce(g.fecha, c.fecha) fecha,
         'Pago ' || coalesce(g.cod, c.cod) || '-' || coalesce(g.ofi, c.ofi)
           || coalesce(' · fra. ' || nullif(g.fra, '0'), '') documento,
         coalesce(g.cli || coalesce(' ' || cl.nombre, ''), right(c.cta, 5)) tercero,
         c.imp, g.imp, coalesce(c.imp, 0) - coalesce(g.imp, 0), c.asiento
    from cc c full join cg g using (cod, ofi)
    left join cliente cl on cl.codigo = g.cli
   where (g.cod is null and c.imp <> 0) or (c.cod is null and g.imp <> 0)
      or abs(c.imp - g.imp) > 0.02),
-- Pagos: lo que entra en la cuenta del proveedor/gasto; si el asiento solo
-- mueve tesorería (ingreso de caja en banco), lo que sale de la caja (570).
pc as (select cod, left(ofi, 1) o1, min(fecha) fecha, min(ofi) ofi,
              coalesce(sum(debe - haber) filter (where cuenta !~ '^57'),
                       sum(haber - debe) filter (where cuenta ~ '^570'),
                       sum(haber - debe) filter (where cuenta ~ '^57')) imp,
              min(asiento) asiento
         from x where not es_cobro group by 1, 2),
-- Un pago con vencimientos (id_pago 1, 2…) repite el total en id_pago 0: se descarta.
pg0 as (select *, bool_or(id_pago > 0) over (partition by oficina, cod_pago) hay_vtos
          from gw_pago_gasto where fecha_pago between p_desde and p_hasta),
pg as (select cod_pago cod, left(oficina, 1) o1, max(fecha_pago) fecha, sum(pagado) imp,
              min(receptor_codigo || ' ' || coalesce(receptor_nombre, '')) recep,
              min(numero_factura) fra, string_agg(concepto, ' / ') conc,
              count(*) over (partition by cod_pago) n_cod
         from pg0 where not (hay_vtos and id_pago = 0) group by 1, 2),
pagos as (
  select 'Pagos'::text, d.problema, d.fecha, d.documento, d.recep, d.cimp, d.gimp, d.cimp - coalesce(d.gimp, 0), d.asiento
    from (select c.*, c.imp cimp, g.imp gimp, g.recep,
                 'Pago ' || c.cod || '-' || coalesce(nullif(c.ofi, ''), '?') || coalesce(' · fra. ' || g.fra, '') documento,
                 case when g.cod is null then 'En ContaNet y no en GeminisWin'
                      when abs(n.camb - c.imp) <= 0.02 then 'GeminisWin anotado «cambiar»: ContaNet ya lleva el importe bueno'
                      else 'Importe distinto' end problema
            from pc c left join pg g on g.cod = c.cod and (g.o1 = c.o1 or c.o1 = '' and g.n_cod = 1)
            left join lateral (
              select case when s ~ ',' then replace(replace(s, '.', ''), ',', '.') else s end::numeric camb
                from (select (regexp_match(g.conc, '(?i)cambiar\s*([0-9]+(?:[.,][0-9]+)*)'))[1] s) t
               where s is not null) n on true
           where g.cod is null or abs(c.imp - g.imp) > 0.02) d)
select * from cobros
union all select * from pagos
order by 1, 2, 3;
$$;

revoke all on function public.fn_cn_control_cobros_pagos(date, date) from public, anon, authenticated;
