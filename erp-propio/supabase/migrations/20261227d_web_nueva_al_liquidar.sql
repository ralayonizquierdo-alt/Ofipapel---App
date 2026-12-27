-- Web nueva: un artículo marcado para la web no sale hasta que se liquida su compra (Rober, 27/12/2026: «queda
-- marcado para la web y cuando se liquide se sube», igual que en GeminisWin).
-- La primera compra liquidada deja ultima_compra_fecha. Lo que ya tiene stock, se ha vendido, no lleva control de stock
-- o es padre de variantes sigue saliendo aunque no tenga compra apuntada: son artículos antiguos o entrados de otra forma.
-- Se añade la condición a la vista tal como está en la base, para no pisar cambios posteriores.
do $m$
declare v text := rtrim(pg_get_viewdef('public.v_web_articulo_publico'::regclass), E'; \n');
begin
  if position('ultima_compra_fecha' in v) > 0 then return; end if;
  if v !~ 'WHERE \(\(a\.web_publicado OR ' then raise exception 'La vista ha cambiado: revisar a mano.'; end if;
  execute 'create or replace view public.v_web_articulo_publico with (security_invoker = true) as ' || v || $c$
    and (a.ultima_compra_fecha is not null or a.ultima_venta_fecha is not null
         or coalesce(a.sin_control_stock, false) or coalesce(a.pvp_es_padre_de_variantes, false)
         or exists (select 1 from public.articulo_almacen_stock sx
                     where sx.articulo_codigo = a.codigo_interno and coalesce(sx.cantidad_actual, 0) <> 0))$c$;
end $m$;
