-- Ventas que lleva el comercial (Rober, 7/12/2026): las de la ruta 12 «COMERCIALES» no van en ningún reparto, así que
-- no salían en ningún sitio. Control de Repartos las enseña en su propia lista hasta que se entregan en GeminisWin (las de
-- contado, hasta que además se cobran). Las rutas de comercial van en el parámetro reparto.rutas_comercial (por defecto, la 12).
insert into parametro (clave, valor)
select 'reparto.rutas_comercial', '["12"]'::jsonb
 where not exists (select 1 from parametro where clave = 'reparto.rutas_comercial');

create or replace function public.fn_reparto_ventas_comerciales()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v_rutas jsonb := coalesce((select valor from parametro where clave = 'reparto.rutas_comercial'), '["12"]'::jsonb);
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'vt', g.venta_tienda_codigo, 'vn', g.venta_numero, 'fecha', g.fecha, 'hora', g.hora, 'factura', g.factura_numero,
             'cliente', coalesce(nullif(g.nombre_cliente, ''), c.nombre, 'Sin nombre'), 'cliente_codigo', g.cliente_codigo,
             'poblacion', coalesce(g.poblacion, c.poblacion), 'total', g.total, 'pendiente', g.total_pendiente,
             'forma_pago', g.forma_pago_texto, 'ruta', k.ruta, 'ruta_cliente', g.ruta_cliente,
             'entregada', coalesce(g.gw_estado, 0) in (4, 5),
             'dias', (fn_app_rep_hoy() - g.fecha))
           order by g.fecha, g.venta_numero)
      from reparto_gw_venta g
      left join cliente c on c.codigo = g.cliente_codigo
      cross join lateral (select coalesce(nullif(g.ruta_venta, ''), nullif(g.ruta_cliente, ''), c.ruta_codigo) ruta) k
     where v_rutas ? k.ruta
       and g.fecha >= fn_app_rep_hoy() - 60
       and g.total is not null
       -- Solo las que en GeminisWin llevan reparto (las demás no hay que entregarlas).
       and coalesce(g.gw_estado, 0) not in (0, 6, 8, 10)
       -- Salen al entregarse; las de contado, cuando además están cobradas (lo de crédito lo cobra administración).
       and not (coalesce(g.gw_estado, 0) in (4, 5) and (coalesce(g.total_pendiente, 0) <= 0.005 or g.forma_pago is distinct from 1))), '[]'::jsonb);
end $function$;
revoke all on function public.fn_reparto_ventas_comerciales() from public, anon;
grant execute on function public.fn_reparto_ventas_comerciales() to authenticated;
