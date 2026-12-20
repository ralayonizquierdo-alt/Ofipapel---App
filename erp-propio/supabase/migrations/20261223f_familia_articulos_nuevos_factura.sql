-- Artículos NUEVOS de los pedidos creados desde la factura (Rober, 20/12/2026): todo lo que se compra a Integral /
-- Mándatelo se da de alta en «A-Z Multiproducto (SOLO Mándatelo)» (839101), familia que NO sube a la web, porque sus
-- productos ya salen en ofipapel.net por el módulo de Mándatelo y se duplicarían. Las familias finas son solo para los
-- sobrepedidos (que nunca suben a la web). Los regalos promocionales se cambian a mano al final (descripción y familia).

alter table public.compra_proveedor_factura_pedido add column if not exists familia_nuevo text;
comment on column public.compra_proveedor_factura_pedido.familia_nuevo is 'Familia de los artículos NUEVOS de este proveedor (los que se dan de alta). Integral: la de Mándatelo, que no sube a la web para no duplicarse con su módulo.';
update public.compra_proveedor_factura_pedido set familia_nuevo = '839101' where proveedor_codigo = '50403';

alter table public.pedido_proveedor_precio_venta drop constraint if exists pedido_proveedor_precio_venta_familia_origen_check;
alter table public.pedido_proveedor_precio_venta add constraint pedido_proveedor_precio_venta_familia_origen_check
  check (familia_origen is null or familia_origen in ('articulo', 'ia', 'mano', 'regla'));

create or replace function public.fn_compras_precio_venta_familias(p_tienda text, p_numero integer, p_familias jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_puestas int; v_blanco int; v_nuevo text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso para el Gestor de Pedidos 2.0.' using errcode = '42501'; end if;
  select g.familia_nuevo into v_nuevo
    from pedido_proveedor pp join compra_proveedor_factura_pedido g on g.proveedor_codigo = pp.proveedor_codigo
   where pp.tienda_terminal_codigo = p_tienda and pp.numero = p_numero
     and exists (select 1 from familia f where f.codigo = g.familia_nuevo);
  update pedido_proveedor_precio_venta v
     set familia_codigo = x.fam, familia_origen = x.origen
    from (
      select v2.orden,
             case when v2.tipo = 'nuevo' then v_nuevo
                  when fn_familia_fina(a.familia_codigo) then a.familia_codigo when fn_familia_fina(p.fam) then p.fam end as fam,
             case when v2.tipo = 'nuevo' then 'regla'
                  when fn_familia_fina(a.familia_codigo) then 'articulo' when fn_familia_fina(p.fam) then 'ia' end as origen
        from pedido_proveedor_precio_venta v2
        left join articulo a on a.codigo_interno = v2.articulo_codigo
        left join lateral (select btrim(e->>'familia') fam from jsonb_array_elements(coalesce(p_familias, '[]'::jsonb)) e
                            where upper(btrim(e->>'ref')) = upper(v2.referencia) limit 1) p on true
       where v2.tienda_terminal_codigo = p_tienda and v2.numero = p_numero) x
   where v.tienda_terminal_codigo = p_tienda and v.numero = p_numero and v.orden = x.orden
     and v.familia_origen is distinct from 'mano' and x.fam is not null;
  select count(*) filter (where familia_codigo is not null), count(*) filter (where familia_codigo is null) into v_puestas, v_blanco
    from pedido_proveedor_precio_venta where tienda_terminal_codigo = p_tienda and numero = p_numero;
  return jsonb_build_object('ok', true, 'con_familia', v_puestas, 'sin_familia', v_blanco);
end $function$;
