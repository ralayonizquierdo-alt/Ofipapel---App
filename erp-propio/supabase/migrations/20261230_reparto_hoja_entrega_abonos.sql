-- Hoja de entrega en oficina: también los abonos (importe negativo) y las facturas a cero ya entregados (Rober,
-- 30/12/2026). fn_reparto_control_lineas los dejaba fuera (linea_retirada). Con p_con_retiradas los devuelve marcados
-- con «retirada»: la pantalla los aparta de la lista de pedidos, como antes, pero los pasa a la hoja. Sin el parámetro
-- (pantallas ya publicadas) todo sigue igual.
do $$
declare v_def text := pg_get_functiondef('public.fn_reparto_control_lineas(date)'::regprocedure);
begin
  v_def := replace(v_def, 'fn_reparto_control_lineas(p_fecha date DEFAULT NULL::date)',
                          'fn_reparto_control_lineas(p_fecha date DEFAULT NULL::date, p_con_retiradas boolean DEFAULT false)');
  v_def := replace(v_def, $a$'comprobado', x.comprobado, 'lleva', x.lleva, 'anterior', x.anterior)$a$,
                          $a$'comprobado', x.comprobado, 'lleva', x.lleva, 'anterior', x.anterior, 'retirada', x.retirada)$a$);
  v_def := replace(v_def, $a$ l.comprobado_en is not null comprobado,$a$,
                          $a$ l.comprobado_en is not null comprobado, reparto_privado.linea_retirada(l.venta_tienda_codigo, l.venta_numero, l.estado) retirada,$a$);
  v_def := replace(v_def, $a$ and not reparto_privado.linea_retirada(l.venta_tienda_codigo, l.venta_numero, l.estado)) y)$a$,
                          $a$ and (p_con_retiradas or not reparto_privado.linea_retirada(l.venta_tienda_codigo, l.venta_numero, l.estado))) y)$a$);
  if v_def not like '%p_con_retiradas boolean%' or v_def not like '%''retirada'', x.retirada%' or v_def not like '%(p_con_retiradas or not%' or v_def not like '%) retirada,%' then
    raise exception 'fn_reparto_control_lineas no tiene la forma esperada';
  end if;
  drop function public.fn_reparto_control_lineas(date);
  execute v_def;
end $$;
revoke all on function public.fn_reparto_control_lineas(date, boolean) from public, anon;
grant execute on function public.fn_reparto_control_lineas(date, boolean) to authenticated, service_role;
