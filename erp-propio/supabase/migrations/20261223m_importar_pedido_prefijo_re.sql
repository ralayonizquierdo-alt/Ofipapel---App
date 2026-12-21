-- Importar pedido manual (Gestor 2.0): una referencia del proveedor casa también con el artículo sobre pedido que la lleva
-- con «RE-» delante («C12C934591» -> «RE-C12C934591»), tenga o no puesto el proveedor (Rober, 21/12/2026: «fallan algunas
-- referencias»). Orden: código de compra tal cual (como antes), con RE- delante, y al final el código de barras (como antes).
create or replace function public.fn_compras_importar_articulo(p_proveedor text, p_ref text, p_ean text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with ref as (select 'RE-' || upper(btrim(p_ref)) r where nullif(btrim(coalesce(p_ref, '')), '') is not null)
  select coalesce(
    case when nullif(btrim(coalesce(p_ref, '')), '') is not null then fn_expositor_articulo(p_proveedor, p_ref, null) end,
    (select ap.articulo_codigo from articulo_proveedor ap, ref
      where ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor)) and upper(btrim(ap.codigo_compra)) = ref.r
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select a.codigo_interno from articulo a, ref
      where coalesce(a.activo, true) and upper(btrim(a.codigo_compra_habitual)) = ref.r
      order by a.codigo_interno limit 1),
    case when nullif(p_ean, '') is not null then fn_expositor_articulo(p_proveedor, null, p_ean) end)
$$;
revoke all on function public.fn_compras_importar_articulo(text, text, text) from public, anon;
grant execute on function public.fn_compras_importar_articulo(text, text, text) to authenticated, service_role;

do $$
declare d text; viejo text;
begin
  d := pg_get_functiondef('public.fn_compras_importar_casar(text, jsonb)'::regprocedure);
  viejo := 'select fn_expositor_articulo(p_proveedor, x.j->>''ref'',';
  if position(viejo in d) = 0 then raise exception 'fn_compras_importar_casar ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'select fn_compras_importar_articulo(p_proveedor, x.j->>''ref'',');
  d := pg_get_functiondef('public.fn_compras_importar_pedido(text, jsonb, text, text, text)'::regprocedure);
  viejo := 'fn_expositor_articulo(p_proveedor, r.ref, r.ean);';
  if position(viejo in d) = 0 then raise exception 'fn_compras_importar_pedido ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'fn_compras_importar_articulo(p_proveedor, r.ref, r.ean);');
end $$;
