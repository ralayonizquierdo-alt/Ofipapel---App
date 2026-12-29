-- Acuerdos de precios: corregir desde el ERP el precio de un artículo que ya está en el acuerdo de GeminisWin (Rober,
-- 29/12/2026: cartulina 53655043006 a 0,37 en QUANTUM NUEVOS ARTICULOS 2026, que la tenía a 0,47). Se guarda en la misma
-- tabla que los añadidos; manda sobre el precio de la copia hasta que se borre. Sale en el «Excel para GeminisWin».
do $$
declare v_def text := pg_get_functiondef('reparto_privado.acuerdo_lineas(text)'::regprocedure);
begin
  if v_def like '%ec.precio%' then return; end if;
  v_def := replace(v_def, $a$           case reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones)$a$,
                          $a$           coalesce(ec.precio, case reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones)$a$);
  v_def := replace(v_def, $a$else coalesce(l.pvp, l.pvp_0) end precio,$a$, $a$else coalesce(l.pvp, l.pvp_0) end) precio,$a$);
  v_def := replace(v_def, $a$      left join articulo a on a.codigo_interno = l.articulo_codigo
     where p_codigo is null or l.codigo = p_codigo$a$,
                          $a$      left join articulo a on a.codigo_interno = l.articulo_codigo
      left join acuerdo_precio_linea_extra ec on ec.codigo = l.codigo and ec.articulo_codigo = l.articulo_codigo
     where p_codigo is null or l.codigo = p_codigo$a$);
  execute v_def;
end $$;

do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdo_precio_detalle(text)'::regprocedure);
begin
  if v_def like '%corregido%' then return; end if;
  execute replace(v_def, $a$'unidades', u.unidades,$a$,
    $a$'unidades', u.unidades,
           'corregido', exists (select 1 from acuerdo_precio_linea_extra e where e.codigo = l.codigo and e.articulo_codigo = l.articulo_codigo)
                    and exists (select 1 from gw_modificacion_precio_linea g where g.codigo = l.codigo and g.articulo_codigo = l.articulo_codigo),$a$);
end $$;

do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdo_precio_anadir(text, text, numeric, text)'::regprocedure);
begin
  if v_def not like '%ya está en el acuerdo de GeminisWin%' then return; end if;
  execute replace(v_def, $a$  if exists (select 1 from gw_modificacion_precio_linea where codigo = p_codigo and articulo_codigo = v_art) then
    raise exception 'El artículo % ya está en el acuerdo de GeminisWin.', v_art;
  end if;
$a$, '');
end $$;
