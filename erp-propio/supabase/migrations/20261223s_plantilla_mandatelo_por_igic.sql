-- Plantilla de beneficios de Integral / Mándatelo (Rober, 21/12/2026): depende del IGIC del artículo.
-- IGIC 7 % -> «Info/web7%»; IGIC 3 % -> «Info/Web3%». Va por delante de la propuesta por artículos parecidos.
-- La que se ponga a mano no se toca.

alter table public.compra_proveedor_factura_pedido add column if not exists plantillas_igic jsonb;
comment on column public.compra_proveedor_factura_pedido.plantillas_igic is 'Plantilla de beneficios según el IGIC del artículo, p. ej. {"3":"Info/Web3%","7":"Info/web7%"}.';
update public.compra_proveedor_factura_pedido set plantillas_igic = '{"3":"Info/Web3%","7":"Info/web7%"}'::jsonb, actualizado_en = now()
 where proveedor_codigo = '50403';

alter table public.pedido_proveedor_precio_venta drop constraint if exists pedido_proveedor_precio_venta_plantilla_origen_check;
alter table public.pedido_proveedor_precio_venta add constraint pedido_proveedor_precio_venta_plantilla_origen_check
  check (plantilla_origen is null or plantilla_origen in ('articulo', 'similares', 'familia', 'mano', 'regla'));

create or replace function public.fn_compras_precio_venta_plantillas(p_tienda text, p_numero integer, p_orden integer default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_prov text; v_regla jsonb;
begin
  select proveedor_codigo into v_prov from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  select plantillas_igic into v_regla from compra_proveedor_factura_pedido where proveedor_codigo = v_prov;
  update pedido_proveedor_precio_venta v
     set plantilla_codigo = x.plantilla, plantilla_origen = x.origen
    from (
      select v2.orden,
             coalesce(rg.codigo, pa.codigo, pr.plantilla) as plantilla,
             case when rg.codigo is not null then 'regla' when pa.codigo is not null then 'articulo' else pr.origen end as origen
        from pedido_proveedor_precio_venta v2
        left join plantilla_tarifa rg on rg.codigo = v_regla ->> (round(v2.igic_pct)::int)::text
        left join articulo a on a.codigo_interno = v2.articulo_codigo and v2.tipo <> 'sobrepedido'
        left join plantilla_tarifa pa on pa.codigo = a.plantilla_tarifa_codigo
        left join lateral fn_compras_plantilla_propuesta(v2.familia_codigo, v_prov) pr on true
       where v2.tienda_terminal_codigo = p_tienda and v2.numero = p_numero and (p_orden is null or v2.orden = p_orden)) x
   where v.tienda_terminal_codigo = p_tienda and v.numero = p_numero and v.orden = x.orden
     and v.plantilla_origen is distinct from 'mano';
end $function$;
revoke all on function public.fn_compras_precio_venta_plantillas(text, integer, integer) from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select distinct v.tienda_terminal_codigo t, v.numero n from pedido_proveedor_precio_venta v loop
    perform fn_compras_precio_venta_plantillas(r.t, r.n::int);
  end loop;
end $$;
