-- Rober, 17/12/2026: el albarán 54/2474562 (RMF Management, ruta 2) lo cogió Julio el 16/12 para la ruta 5 y lo entregó con
-- incidencia («devuelve artículos»). Al día siguiente no salió en ninguna ruta.
-- Causa: el reparto automático de las 19:30 genera las rutas por orden (01, 02… 05). Al generar la 02 para el 17/12, el
-- reparto de la ruta 5 del 16/12 seguía abierto (se cierra al generar la 05), y una entrega con incidencia en un reparto
-- ABIERTO no era candidata. Luego, al cerrarse, su ruta (la 02, por la ficha) ya estaba generada.
-- Arreglo: una entrega con incidencia en un reparto del ERP abierto de un día ANTERIOR cuenta como «viene del anterior», igual
-- que ya pasaba con las pendientes. Y se añade el albarán al reparto de hoy de la ruta 2.
do $$
declare v text := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
        a text := '(l.estado = ''entregado'' and l.incidencia is not null and r.estado <> 2 and l.abono_validado_en is null';
        b text := '((l.estado = ''entregado'' and l.incidencia is not null and r.estado = 2)';
begin
  if position('incidencia_abierta_anterior' in v) > 0 then return; end if;
  if position(a in v) = 0 or position(b in v) = 0 then raise exception 'erp_candidatas: patrón no encontrado'; end if;
  v := replace(v, a, '(l.estado = ''entregado'' and l.incidencia is not null /* incidencia_abierta_anterior */ and (r.estado <> 2 or (r.generado_erp and r.fecha < p_fecha)) and l.abono_validado_en is null');
  v := replace(v, b, '((l.estado = ''entregado'' and l.incidencia is not null and r.estado = 2 and not (r.generado_erp and r.fecha < p_fecha))');
  execute v;
end $$;

-- El albarán de RMF al reparto de hoy de la ruta 2 (900122), como «viene del anterior».
insert into reparto_linea (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, zona_territorial_codigo, contacto, direccion,
                           codigo_postal, poblacion, telefono_fijo, telefono_movil, email, estado,
                           reparto_anterior_tienda_codigo, reparto_anterior_numero, estado_observaciones, isla)
select r.tienda_terminal_codigo, r.numero, '54', 2474562, a.zona_territorial_codigo, a.contacto, a.direccion, a.codigo_postal, a.poblacion,
       a.telefono_fijo, a.telefono_movil, a.email, 'viene_anterior', a.tienda_terminal_codigo, a.numero,
       'Anterior: Incidencia: devuelve artículos (entregado por Julio en la ruta 5 el 16/12)', reparto_privado.erp_es_isla('54', 2474562)
  from reparto r
  join reparto_linea a on a.tienda_terminal_codigo = '47' and a.numero = 900117 and a.venta_tienda_codigo = '54' and a.venta_numero = 2474562
 where r.generado_erp and r.estado = 2 and r.ruta_codigo = '02' and r.fecha = '2026-12-17'
on conflict (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero) do nothing;

-- Mismo fallo en la ruta 1: el albarán 54/2474538 (incidencia «no corresponde con lo pedido», 16/12) se calculó antes de cerrar
-- su propio reparto. Al reparto de hoy de la ruta 1 (900121).
insert into reparto_linea (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, zona_territorial_codigo, contacto, direccion,
                           codigo_postal, poblacion, telefono_fijo, telefono_movil, email, estado,
                           reparto_anterior_tienda_codigo, reparto_anterior_numero, estado_observaciones, isla)
select r.tienda_terminal_codigo, r.numero, a.venta_tienda_codigo, a.venta_numero, a.zona_territorial_codigo, a.contacto, a.direccion, a.codigo_postal, a.poblacion,
       a.telefono_fijo, a.telefono_movil, a.email, 'viene_anterior', a.tienda_terminal_codigo, a.numero,
       'Anterior: ' || a.estado_observaciones, reparto_privado.erp_es_isla(a.venta_tienda_codigo, a.venta_numero)
  from reparto r
  join reparto_linea a on a.tienda_terminal_codigo = '47' and a.numero = 900113 and a.venta_tienda_codigo = '54' and a.venta_numero = 2474538
 where r.generado_erp and r.estado = 2 and r.ruta_codigo = '01' and r.fecha = '2026-12-17'
on conflict do nothing;
