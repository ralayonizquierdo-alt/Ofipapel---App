-- Factura de Integral: casar también los sobrepedidos que en GeminisWin no llevan puesto el proveedor (Rober, 21/12/2026).
-- Orden: 1) código de compra del proveedor (como antes); 2) código de compra habitual del artículo = prefijo + referencia
-- («RE-SG0233»), aunque el artículo no tenga proveedor; 3) código de barras (como antes); 4) la descripción, que en los
-- sobrepedidos se copia de la de Mándatelo: igual, o una es el principio de la otra (GeminisWin la corta), y solo si hay
-- UN artículo sobre pedido que cuadre. Si hay dos, no se elige ninguno.
create or replace function public.fn_compras_articulo_ref_prefijo(p_proveedor text, p_ref text, p_ean text, p_desc text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with regla as (select * from compra_proveedor_factura_pedido where proveedor_codigo = p_proveedor),
       ref as (select upper(btrim(coalesce(p_ref, ''))) r),
       d as (select upper(regexp_replace(btrim(coalesce(p_desc, '')), '\s+', ' ', 'g')) t),
       por_desc as (
         select a.codigo_interno
           from articulo a, d
          where length(d.t) >= 15 and a.marca_codigo = 'SOBREPEDIDO' and coalesce(a.activo, true)
            and a.codigo_interno like '00003%' and length(btrim(a.descripcion)) >= 15
            and (upper(regexp_replace(btrim(a.descripcion), '\s+', ' ', 'g')) = d.t
              or d.t like replace(replace(upper(regexp_replace(btrim(a.descripcion), '\s+', ' ', 'g')), '%', '\%'), '_', '\_') || '%'
              or upper(regexp_replace(btrim(a.descripcion), '\s+', ' ', 'g')) like replace(replace(d.t, '%', '\%'), '_', '\_') || '%'))
  select coalesce(
    (select ap.articulo_codigo
       from articulo_proveedor ap join articulo a on a.codigo_interno = ap.articulo_codigo, regla, ref
      where ref.r <> '' and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
        and upper(btrim(ap.codigo_compra)) in (ref.r, upper(regla.prefijo_articulo) || ref.r, upper(regla.prefijo_sobrepedido) || ref.r)
      order by (ap.articulo_codigo not like '00003%') desc,
               coalesce(a.activo, true) desc, (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo
      limit 1),
    (select a.codigo_interno
       from articulo a, regla, ref
      where ref.r <> '' and coalesce(a.activo, true)
        and upper(btrim(a.codigo_compra_habitual)) in (upper(regla.prefijo_articulo) || ref.r, upper(regla.prefijo_sobrepedido) || ref.r)
      order by (a.codigo_interno not like '00003%') desc, a.codigo_interno
      limit 1),
    fn_expositor_articulo(p_proveedor, p_ref, p_ean),
    (select min(codigo_interno) from por_desc having count(*) = 1))
$$;
revoke all on function public.fn_compras_articulo_ref_prefijo(text, text, text, text) from public, anon;
grant execute on function public.fn_compras_articulo_ref_prefijo(text, text, text, text) to authenticated, service_role;

-- Las dos funciones que casan pasan ahora también la descripción.
do $$
declare d text; viejo text; nuevo text;
begin
  d := pg_get_functiondef('public.fn_compras_factura_casar(text, jsonb)'::regprocedure);
  viejo := 'l(ref text, ean text, cantidad numeric)';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_casar ha cambiado: revisar el parche (1).'; end if;
  d := replace(d, viejo, 'l(ref text, ean text, cantidad numeric, descripcion text)');
  viejo := E'nullif(regexp_replace(coalesce(l.ean, \'\'), \'\\D\', \'\', \'g\'), \'\')) end art) c';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_casar ha cambiado: revisar el parche (2).'; end if;
  d := replace(d, viejo, E'nullif(regexp_replace(coalesce(l.ean, \'\'), \'\\D\', \'\', \'g\'), \'\'), l.descripcion) end art) c');
  execute d;

  d := pg_get_functiondef('public.fn_compras_factura_a_pedido(text, jsonb, bigint, text)'::regprocedure);
  viejo := 'fn_compras_articulo_ref_prefijo(p_proveedor, r.ref, r.ean);';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'fn_compras_articulo_ref_prefijo(p_proveedor, r.ref, r.ean, r.descripcion);');
end $$;
