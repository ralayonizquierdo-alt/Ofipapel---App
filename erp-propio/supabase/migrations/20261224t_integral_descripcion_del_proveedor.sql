-- Integral / Mándatelo (50403): la descripción del artículo nuevo es la del proveedor, tal cual, nunca la redactada por
-- la IA (Rober, 24/12/2026: «las descripciones deben ser idénticas a las de la web de mandatelo; no deben buscarse por
-- IA ni nada»). La propuesta de la IA se descarta para ese proveedor; a mano se puede seguir cambiando.
create or replace function public.fn_compras_proveedor_sin_ia(p_proveedor text) returns boolean
language sql immutable as $$ select p_proveedor = '50403' $$;

create or replace function public.fn_compras_sin_alta_propuesta(p_tienda text, p_numero bigint, p_linea integer, p_descripcion text, p_familia text default null, p_marca text default null, p_por text default 'manual')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if coalesce(btrim(p_descripcion), '') = '' then raise exception 'Falta la descripción.'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  if p_por = 'ia' and exists (select 1 from pedido_proveedor p where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero
                                 and fn_compras_proveedor_sin_ia(p.proveedor_codigo)) then
    return; -- Integral: se queda la descripción del proveedor
  end if;
  update pedido_proveedor_linea_sin_alta
     set descripcion = left(upper(btrim(p_descripcion)), 60),
         familia_codigo = case when p_familia is not null and exists (select 1 from familia f where f.codigo = p_familia) then p_familia else familia_codigo end,
         marca_codigo = case when p_marca is not null and exists (select 1 from marca m where m.codigo = p_marca) then p_marca else marca_codigo end,
         descripcion_por = p_por
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea
     and not (p_por = 'ia' and descripcion_por = 'manual');
end $function$;

create or replace function public.fn_compras_gw_alta_propuesta(p_oficina text, p_numero bigint, p_linea integer, p_descripcion text, p_familia text default null, p_marca text default null, p_por text default 'manual')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_ref text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if coalesce(btrim(p_descripcion), '') = '' then raise exception 'Falta la descripción.'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  if p_por = 'ia' and exists (select 1 from gw_pedido_proveedor p where p.oficina = p_oficina and p.numero = p_numero
                                 and fn_compras_proveedor_sin_ia(p.proveedor_codigo)) then
    return; -- Integral: se queda la descripción del proveedor
  end if;
  select (fn_gw_alta_nueva_partes(l.descripcion))[1] into v_ref
    from gw_pedido_proveedor_linea l
   where l.oficina = p_oficina and l.numero = p_numero and l.linea = p_linea and ltrim(l.articulo_codigo, '0') = '2';
  if fn_ref_normal(v_ref) is null then raise exception 'Esa línea no es un alta nueva con referencia.'; end if;
  insert into compra_gw_alta_propuesta (oficina, numero, linea, referencia, descripcion, familia_codigo, marca_codigo, descripcion_por)
  values (p_oficina, p_numero, p_linea, v_ref, left(upper(btrim(p_descripcion)), 60),
          (select f.codigo from familia f where f.codigo = p_familia), (select m.codigo from marca m where m.codigo = p_marca), p_por)
  on conflict (oficina, numero, linea) do update
     set descripcion = excluded.descripcion, referencia = excluded.referencia,
         familia_codigo = coalesce(excluded.familia_codigo, compra_gw_alta_propuesta.familia_codigo),
         marca_codigo = coalesce(excluded.marca_codigo, compra_gw_alta_propuesta.marca_codigo),
         descripcion_por = excluded.descripcion_por, actualizado_en = now()
   where not (excluded.descripcion_por = 'ia' and compra_gw_alta_propuesta.descripcion_por = 'manual');
end $function$;
