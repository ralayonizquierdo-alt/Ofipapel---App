-- Familia de lo que se pide a Integral / Mándatelo (Rober, 22/12/2026): SIEMPRE 839101 «A-Z Multiproducto (SOLO Mándatelo)»,
-- sobrepedidos y nuevos, salvo las sillas y mesas (839102 mobiliario) y los productos de depósito de hogar (808075), que
-- se ponen a mano porque no se distinguen por la factura. También a mano: los obsequios web de Z-regalos (055050). Sustituye la 839100 del 21/12. La puesta a mano no se toca.

update public.compra_proveedor_factura_pedido
   set familia_nuevo = '839101', familia_sobrepedido = '839101', actualizado_en = now()
 where proveedor_codigo = '50403';

create or replace function public.fn_compras_precio_venta_familias(p_tienda text, p_numero integer, p_familias jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_puestas int; v_blanco int; v_nuevo text; v_sobre text; v_mueble text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso para el Gestor de Pedidos 2.0.' using errcode = '42501'; end if;
  select (select f.codigo from familia f where f.codigo = g.familia_nuevo),
         (select f.codigo from familia f where f.codigo = g.familia_sobrepedido),
         -- sillas y mesas de Integral: familia de mobiliario
         (select f.codigo from familia f where f.codigo = '839102' and g.proveedor_codigo = '50403')
    into v_nuevo, v_sobre, v_mueble
    from pedido_proveedor pp join compra_proveedor_factura_pedido g on g.proveedor_codigo = pp.proveedor_codigo
   where pp.tienda_terminal_codigo = p_tienda and pp.numero = p_numero;
  update pedido_proveedor_precio_venta v
     set familia_codigo = x.fam, familia_origen = x.origen
    from (
      select v2.orden,
             case when v_mueble is not null and v2.descripcion ~* '\m(sillas?|sill[oó]n|sillones|mesas?)\M' then v_mueble
                  when v2.tipo = 'nuevo' then v_nuevo
                  when v_sobre is not null then v_sobre
                  when fn_familia_fina(a.familia_codigo) then a.familia_codigo when fn_familia_fina(p.fam) then p.fam end as fam,
             case when v2.tipo = 'nuevo' or v_sobre is not null or (v_mueble is not null and v2.descripcion ~* '\m(sillas?|sill[oó]n|sillones|mesas?)\M') then 'regla'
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
