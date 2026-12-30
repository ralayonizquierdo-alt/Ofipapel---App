-- Un artículo entraba como «nuevo» aunque su ficha tuviera casi la misma referencia (Rober, 30/12/2026: bolsas de Cial-Sur,
-- MCAX540952 en el albarán y MCAX54095250AZ en la ficha).
--   1) Al casar un albarán se mira también el «Código de Compra» de la ficha, no solo los precios por proveedor.
--   2) Si la referencia empieza igual que la de una ficha del mismo proveedor y la descripción se parece, se AVISA
--      («puede ser este artículo»). No se une solo: la terminación a veces cambia el color o el tamaño.

do $mig$
declare d text; o text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_compras_articulo_casar_orden';
  if position('codigo_compra_habitual' in d) > 0 then return; end if;
  o := d;
  d := replace(d, $a$    if v_c is not null then v_paso := p.paso; exit; end if;$a$,
$b$    if v_c is null then
      select array_agg(distinct a.codigo_interno) into v_c
        from articulo a
       where upper(btrim(a.codigo_compra_habitual)) = p.codigo and a.fecha_baja is null
         and a.proveedor_habitual_codigo in (select fn_proveedores_hermanos(p_proveedor));
    end if;
    if v_c is not null then v_paso := p.paso; exit; end if;$b$);
  if d = o then raise exception 'casar_orden: no se ha encontrado el sitio del parche'; end if;
  execute d;
end $mig$;

create or replace function fn_pedido_nuevos_posibles(p_tienda text, p_numero bigint)
returns table (linea integer, articulo text, descripcion text, codigo_compra text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with s as (
    select s.linea, fn_ref_normal(s.referencia) ref, concat_ws(' ', s.descripcion, s.descripcion_proveedor) des, p.proveedor_codigo
      from pedido_proveedor_linea_sin_alta s
      join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
     where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero
       and ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')))
  ), c as (
    select s.linea, s.ref, s.des, a.codigo_interno, a.codigo_compra_habitual cod
      from s join articulo a on a.proveedor_habitual_codigo in (select fn_proveedores_hermanos(s.proveedor_codigo))
     where a.codigo_compra_habitual is not null
    union
    select s.linea, s.ref, s.des, ap.articulo_codigo, ap.codigo_compra
      from s join articulo_proveedor ap on ap.proveedor_codigo in (select fn_proveedores_hermanos(s.proveedor_codigo))
     where ap.codigo_compra is not null
  )
  select distinct on (c.linea, a.codigo_interno) c.linea::integer, a.codigo_interno, a.descripcion, c.cod
    from c join articulo a on a.codigo_interno = c.codigo_interno
   where a.fecha_baja is null
     and length(c.ref) >= 5 and length(fn_ref_normal(c.cod)) >= 5
     and abs(length(c.ref) - length(fn_ref_normal(c.cod))) <= 6
     and (starts_with(fn_ref_normal(c.cod), c.ref) or starts_with(c.ref, fn_ref_normal(c.cod)))
     and fn_descripciones_se_parecen(c.des, a.descripcion)
   order by c.linea, a.codigo_interno
$$;
revoke all on function fn_pedido_nuevos_posibles(text, bigint) from public, anon;
grant execute on function fn_pedido_nuevos_posibles(text, bigint) to authenticated, service_role;
