-- Acuerdos de precios: un artículo añadido sin precio toma su precio en la tarifa principal del acuerdo (Rober,
-- 29/12/2026: «que automáticamente coja la tarifa principal»). Sin tarifa en el acuerdo, el PVP general.
do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdo_precio_anadir(text, text, numeric, text)'::regprocedure);
begin
  if v_def like '%tarifa principal%' then return; end if;
  v_def := replace(v_def, $a$  if v_art is null then raise exception 'No existe el artículo %.', p_articulo; end if;$a$,
    $a$  if v_art is null then raise exception 'No existe el artículo %.', p_articulo; end if;
  -- Sin precio: el de la tarifa principal del acuerdo (PVP general si no tiene), por la unidad de venta.
  if p_precio is null and not exists (select 1 from acuerdo_precio_linea_extra where codigo = p_codigo and articulo_codigo = v_art) then
    select case when t.tar is null or t.tar = '0' then a.pvp
                else (select n.pvp from articulo_precio_nivel n where n.articulo_codigo = v_art and n.nivel_tarifa = t.tar::int and n.pvp > 0) end
           * coalesce((select u.unidades from acuerdo_precio_unidad u where u.articulo_codigo = v_art), 1)
      into p_precio
      from articulo a,
           lateral (select coalesce((select reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones) from gw_modificacion_precio m where m.codigo = p_codigo),
                                    (select nullif(btrim(p.cliente_tarifa), '') from acuerdo_precio_propio p where p.codigo = p_codigo)) tar) t
     where a.codigo_interno = v_art;
    p_precio := round(p_precio, 2);
  end if;$a$);
  if v_def not like '%tarifa principal%' then raise exception 'fn_acuerdo_precio_anadir no tiene la forma esperada'; end if;
  execute v_def;
end $$;
