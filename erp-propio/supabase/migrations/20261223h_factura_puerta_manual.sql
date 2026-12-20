-- Puerta manual de la factura de Integral Informática (Gestor 2.0 → Importar pedido manual), 20/12/2026.
--
-- Rober: «si en la cima de la pirámide pones una puerta de entrada con un PDF, se podría probar todo el circuito sin
-- tener que recibir la factura por email». El pedido se sigue creando con fn_compras_factura_a_pedido; aquí solo va:
--  1) la vista previa (qué artículo nuestro casa con cada línea, con las reglas RE-/C- del proveedor), sin crear nada;
--  2) la factura SOLO de regalos promocionales (Rober, 20/12/2026: «hacer los pedidos de los regalos promocionales solo
--     en una factura aparte»): sus artículos nuevos van a la familia de regalos del proveedor, no a la de «solo Mándatelo».

create or replace function public.fn_compras_factura_casar(p_proveedor text, p_lineas jsonb)
returns table (n int, articulo text, descripcion text, tipo text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare g compra_proveedor_factura_pedido;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  p_proveedor := fn_proveedor_vigente(p_proveedor);
  select * into g from compra_proveedor_factura_pedido where proveedor_codigo = p_proveedor and activo;
  if not found then return; end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) > 500 then
    raise exception 'Las líneas no son válidas (máximo 500).';
  end if;
  return query
  select x.n::int, c.art, a.descripcion,
         case when upper(btrim(l.ref)) = any (g.refs_gasto) then 'gasto'
              when upper(btrim(l.ref)) = any (g.refs_no_articulo) or coalesce(l.cantidad, 0) <= 0 then 'ignorada'
              when c.art is null then 'nuevo'
              when c.art like '00003%' then 'sobrepedido'
              else 'articulo' end
    from jsonb_array_elements(p_lineas) with ordinality x(j, n)
    cross join lateral jsonb_to_record(x.j) l(ref text, ean text, cantidad numeric)
    cross join lateral (select case when upper(btrim(l.ref)) = any (g.refs_gasto || g.refs_no_articulo) then null
                                    else fn_compras_articulo_ref_prefijo(p_proveedor, upper(btrim(l.ref)), nullif(regexp_replace(coalesce(l.ean, ''), '\D', '', 'g'), '')) end art) c
    left join articulo a on a.codigo_interno = c.art
   order by x.n;
end $$;
revoke all on function public.fn_compras_factura_casar(text, jsonb) from public, anon;
grant execute on function public.fn_compras_factura_casar(text, jsonb) to authenticated, service_role;

create or replace function public.fn_compras_precio_venta_regalos(p_tienda text, p_numero integer)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_fam text; v_n int;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select g.web_familias_permitidas[1] into v_fam
    from pedido_proveedor p join compra_proveedor_factura_pedido g on g.proveedor_codigo = p.proveedor_codigo
   where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero;
  if v_fam is null or not exists (select 1 from familia where codigo = v_fam) then
    raise exception 'Ese proveedor no tiene puesta la familia de regalos promocionales. Se pone en compra_proveedor_factura_pedido (web_familias_permitidas).';
  end if;
  update pedido_proveedor_precio_venta set familia_codigo = v_fam, familia_origen = 'mano'
   where tienda_terminal_codigo = p_tienda and numero = p_numero and tipo = 'nuevo';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'familia', v_fam, 'filas', v_n);
end $$;
revoke all on function public.fn_compras_precio_venta_regalos(text, integer) from public, anon;
grant execute on function public.fn_compras_precio_venta_regalos(text, integer) to authenticated, service_role;
