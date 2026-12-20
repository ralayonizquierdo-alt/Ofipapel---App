-- Familia de los sobrepedidos y artículos nuevos de los pedidos creados desde la factura (Rober, 20/12/2026):
-- ya NO se pone la familia «Códigos de Servicios» a todos, sino la familia FINA del producto (un teclado a «Teclados
-- USB», un cartucho Epson a los cartuchos de impresora), para que si el código de sobrepedido se reutiliza tenga un
-- precio razonable. La familia la propone la IA de E-milio y la confirma o cambia quien revisa el pedido; cuando no está
-- clara se queda EN BLANCO (nunca se adivina). Los sobrepedidos que ya existen no se tocan: solo los que entren en pedidos.

alter table public.pedido_proveedor_precio_venta add column if not exists familia_origen text
  check (familia_origen is null or familia_origen in ('articulo', 'ia', 'mano'));
comment on column public.pedido_proveedor_precio_venta.familia_origen is 'De dónde sale la familia: articulo = la que ya tenía el artículo; ia = propuesta de E-milio; mano = puesta al revisar.';

-- La familia por defecto deja de ser «Códigos de Servicios»: sin propuesta, se queda en blanco.
update public.compra_proveedor_factura_pedido set familia_sobrepedido = null where proveedor_codigo = '50403';

-- ¿Es una familia fina de producto? (subfamilia de 6 caracteres que existe y no es de servicios, ni la de sobrepedidos,
-- ni los cajones de Mándatelo, ni la 9999).
create or replace function public.fn_familia_fina(p_familia text)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from familia f where f.codigo = p_familia and length(f.codigo) = 6
                   and f.codigo not like '05%' and f.codigo not like '836%' and f.codigo <> '9999'
                   -- los cajones de Mándatelo/Integral (existen para que esos artículos no suban a la web), no las familias finas de 8391
                   and f.codigo not in ('839100', '839101', '839102', '839103', '839104', '808075', '808085'))
$$;

-- Pone las familias de la hoja de precios de un pedido: primero la que ya tenga el artículo si es fina; si no, la
-- propuesta que llega en p_familias ([{ref, familia}]) cuando es una familia fina que existe; si no, en blanco.
-- No pisa las que ya se pusieron a mano.
create or replace function public.fn_compras_precio_venta_familias(p_tienda text, p_numero integer, p_familias jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_puestas int; v_blanco int;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso para el Gestor de Pedidos 2.0.' using errcode = '42501'; end if;
  update pedido_proveedor_precio_venta v
     set familia_codigo = x.fam, familia_origen = x.origen
    from (
      select v2.orden,
             case when fn_familia_fina(a.familia_codigo) then a.familia_codigo when fn_familia_fina(p.fam) then p.fam end as fam,
             case when fn_familia_fina(a.familia_codigo) then 'articulo' when fn_familia_fina(p.fam) then 'ia' end as origen
        from pedido_proveedor_precio_venta v2
        left join articulo a on a.codigo_interno = v2.articulo_codigo
        left join lateral (select btrim(e->>'familia') fam from jsonb_array_elements(coalesce(p_familias, '[]'::jsonb)) e
                            where upper(btrim(e->>'ref')) = upper(v2.referencia) limit 1) p on true
       where v2.tienda_terminal_codigo = p_tienda and v2.numero = p_numero) x
   where v.tienda_terminal_codigo = p_tienda and v.numero = p_numero and v.orden = x.orden
     and v.familia_origen is distinct from 'mano' and x.fam is not null; -- sin propuesta no se borra la que hubiera
  select count(*) filter (where familia_codigo is not null), count(*) filter (where familia_codigo is null) into v_puestas, v_blanco
    from pedido_proveedor_precio_venta where tienda_terminal_codigo = p_tienda and numero = p_numero;
  return jsonb_build_object('ok', true, 'con_familia', v_puestas, 'sin_familia', v_blanco);
end $function$;

-- Poner o cambiar a mano la familia de una fila, al revisar el pedido. Vacío = dejarla en blanco.
create or replace function public.fn_compras_precio_venta_familia(p_tienda text, p_numero integer, p_orden integer, p_familia text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_fam text := nullif(btrim(coalesce(p_familia, '')), '');
begin
  if not (fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor')) then
    raise exception 'Sin permiso para cambiar los pedidos de compra.' using errcode = '42501';
  end if;
  if v_fam is not null and not exists (select 1 from familia where codigo = v_fam) then
    raise exception 'La familia % no existe. Elige una de la lista.', v_fam;
  end if;
  update pedido_proveedor_precio_venta set familia_codigo = v_fam, familia_origen = case when v_fam is null then null else 'mano' end
   where tienda_terminal_codigo = p_tienda and numero = p_numero and orden = p_orden;
  if not found then raise exception 'Esa fila no existe en la hoja de precios del pedido.'; end if;
  return jsonb_build_object('ok', true, 'familia', v_fam);
end $function$;

revoke all on function public.fn_compras_precio_venta_familias(text, integer, jsonb) from public, anon;
revoke all on function public.fn_compras_precio_venta_familia(text, integer, integer, text) from public, anon;
grant execute on function public.fn_compras_precio_venta_familias(text, integer, jsonb) to authenticated, service_role;
grant execute on function public.fn_compras_precio_venta_familia(text, integer, integer, text) to authenticated, service_role;
