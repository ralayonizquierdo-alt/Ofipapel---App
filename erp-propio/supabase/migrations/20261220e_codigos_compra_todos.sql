-- Códigos de compra como en GeminisWin (Rober, 9/12/2026: «en Géminis me aparecen varias referencias del mismo
-- proveedor, en el ERP no coincide»). GeminisWin guarda TODOS los códigos de compra de un artículo por proveedor
-- (ARTPROV: proveedor + artículo + código); el ERP solo tenía uno por proveedor (articulo_proveedor.codigo_compra),
-- tomado de la ficha de precios (ARTDPROV). La ventana «Códigos de Compra» lee ahora la lista completa de ARTPROV
-- (copia del espejo, solo lectura), más los que se hayan dado de alta solo en el ERP.
create index if not exists carga_dbf_artprov_articulo_idx on public.carga_dbf (gw_t(datos, 'COD_INTERN')) where tabla = 'ARTPROV';

create or replace function public.fn_articulo_codigos_compra(p_articulo text)
returns table (proveedor_codigo text, codigo_compra text, origen text)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select distinct on (x.prov, x.cod) x.prov, x.cod, x.origen from (
    select gw_t(c.datos, 'COD_PROV') prov, gw_t(c.datos, 'COD_COMPRA') cod, 'GeminisWin' origen, 1 orden
      from carga_dbf c where c.tabla = 'ARTPROV' and gw_t(c.datos, 'COD_INTERN') = p_articulo
    union all
    select ap.proveedor_codigo, ap.codigo_compra, 'ERP', 2
      from articulo_proveedor ap where ap.articulo_codigo = p_articulo and ap.codigo_compra is not null
       -- el de la ficha de precios de GeminisWin (ARTDPROV) no cuenta: es el «último código», no un código propio
       and not exists (select 1 from carga_dbf d where d.tabla = 'ARTDPROV' and d.clave = ap.proveedor_codigo || '|' || p_articulo)
  ) x
  where x.cod is not null and auth.role() in ('authenticated', 'service_role')
  order by x.prov, x.cod, x.orden
$$;
revoke all on function public.fn_articulo_codigos_compra(text) from public, anon;
grant execute on function public.fn_articulo_codigos_compra(text) to authenticated, service_role;
