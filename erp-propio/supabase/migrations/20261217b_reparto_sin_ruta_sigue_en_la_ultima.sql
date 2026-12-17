-- Rober, 17/12/2026: la factura 1104129 04 (CRATILO, venta 52/2470946) se entregó con incidencia en la ruta 6 el 14/12 y no
-- volvió a salir. La venta es del cliente «CONTADO T-8 (Mayor)»: ni la venta ni el cliente tienen ruta en GeminisWin (en la
-- ruta 6 se metió a mano), así que erp_candidatas no le encontraba ruta y la descartaba.
-- Arreglo: si la venta no tiene ruta (ni la suya, ni la del cliente en GW, ni la de la ficha), va a la ruta del último reparto
-- en el que estuvo. Solo afecta a ventas que ya han ido en un reparto. Y se añade al reparto de hoy de la ruta 6.
do $$
declare v text := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
        a text := 'select coalesce(nullif(g.ruta_venta, ''''), nullif(g.ruta_cliente, ''''), c.ruta_codigo) ruta0,';
begin
  if position('ruta_ultimo_reparto' in v) > 0 then return; end if;
  if position(a in v) = 0 then raise exception 'erp_candidatas: patrón no encontrado'; end if;
  v := replace(v, a, 'select coalesce(nullif(g.ruta_venta, ''''), nullif(g.ruta_cliente, ''''), c.ruta_codigo,
                       (select r9.ruta_codigo /* ruta_ultimo_reparto */ from reparto_linea l9 join reparto r9 on r9.tienda_terminal_codigo = l9.tienda_terminal_codigo and r9.numero = l9.numero
                         where l9.venta_tienda_codigo = g.venta_tienda_codigo and l9.venta_numero = g.venta_numero and r9.ruta_codigo is not null
                         order by r9.fecha desc, r9.numero desc limit 1)) ruta0,');
  execute v;
end $$;

insert into reparto_linea (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, zona_territorial_codigo, contacto, direccion,
                           codigo_postal, poblacion, telefono_fijo, telefono_movil, email, estado,
                           reparto_anterior_tienda_codigo, reparto_anterior_numero, estado_observaciones, observaciones, isla)
select r.tienda_terminal_codigo, r.numero, a.venta_tienda_codigo, a.venta_numero, a.zona_territorial_codigo, a.contacto, a.direccion, a.codigo_postal, a.poblacion,
       a.telefono_fijo, a.telefono_movil, a.email, 'viene_anterior', a.tienda_terminal_codigo, a.numero,
       'Anterior: ' || a.estado_observaciones || ' (ruta 6, 14/12)', a.observaciones, reparto_privado.erp_es_isla(a.venta_tienda_codigo, a.venta_numero)
  from reparto r
  join reparto_linea a on a.tienda_terminal_codigo = '47' and a.numero = 900104 and a.venta_tienda_codigo = '52' and a.venta_numero = 2470946
 where r.generado_erp and r.estado = 2 and r.ruta_codigo = '06' and r.fecha = '2026-12-17'
on conflict do nothing;
