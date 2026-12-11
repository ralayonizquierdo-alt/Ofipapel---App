-- Generar repartos (Rober, 2/12/2026): las ventas de CUALQUIER tienda (48 y las demás, no solo la 54) salen ya marcadas
-- si en GeminisWin tienen pulsado «Mercancía pendiente de repartir» (VENTAS.REPARTO, reparto_gw_venta.gw_estado <> 0).
-- Antes, las de tiendas que no eran la 54 salían sin marcar con «Tienda X: ¿va en reparto?».
do $$
declare d text := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
begin
  if position('or coalesce(g.gw_estado, 0) <> 0,' in d) = 0 then
    d := replace(d, 'a.vt is not null or par.tiendas ? g.venta_tienda_codigo,',
                    'a.vt is not null or par.tiendas ? g.venta_tienda_codigo or coalesce(g.gw_estado, 0) <> 0,');
    if position('or coalesce(g.gw_estado, 0) <> 0,' in d) = 0 then raise exception 'erp_candidatas: no encuentro la columna principal'; end if;
    execute d;
  end if;
end $$;
update public.parametro set valor = '["54", "48"]'::jsonb where clave = 'reparto.erp_tiendas_venta' and not valor ? '48';
