-- Al teclear un código de compra en una línea de pedido a proveedor, también valen los códigos «extra» de GeminisWin
-- (ARTPROV), no solo el único que guardaba el ERP por proveedor (ver 20261220e).
create index if not exists carga_dbf_artprov_codigo_idx on public.carga_dbf (upper(gw_t(datos, 'COD_COMPRA'))) where tabla = 'ARTPROV';

create or replace function public.fn_articulo_por_codigo_compra(p_proveedor text, p_codigo text)
returns text
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select gw_t(c.datos, 'COD_INTERN') from carga_dbf c
   where auth.role() in ('authenticated', 'service_role')
     and c.tabla = 'ARTPROV' and upper(gw_t(c.datos, 'COD_COMPRA')) = upper(btrim(p_codigo))
     and (p_proveedor is null or gw_t(c.datos, 'COD_PROV') = p_proveedor)
     and exists (select 1 from articulo a where a.codigo_interno = gw_t(c.datos, 'COD_INTERN'))
   order by c.clave limit 1
$$;
revoke all on function public.fn_articulo_por_codigo_compra(text, text) from public, anon;
grant execute on function public.fn_articulo_por_codigo_compra(text, text) to authenticated, service_role;
