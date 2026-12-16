-- Al casar un pedido de proveedor con nuestros artículos, los ceros de delante de la referencia no cuentan:
-- el PDF de Apli trae «000017900» y nuestro código de compra es «17900» (y a veces «00932»).
-- Primero se busca la referencia tal cual; solo si no sale, se compara sin los ceros de delante,
-- siempre dentro del mismo proveedor (y sus hermanos). Usa el índice articulo_proveedor_codigo_compra_sin_ceros_idx.

create or replace function public.fn_expositor_articulo(p_proveedor text, p_ref text, p_ean text)
 returns text language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo)
  select coalesce(
    (select ap.articulo_codigo from articulo_proveedor ap
      where ap.proveedor_codigo in (select codigo from provs) and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(p_ref)
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select a.codigo_interno from articulo a
      where a.proveedor_habitual_codigo in (select codigo from provs) and fn_ref_normal(a.codigo_compra_habitual) = fn_ref_normal(p_ref)
      order by a.codigo_interno limit 1),
    (select ap.articulo_codigo from articulo_proveedor ap
      where ap.proveedor_codigo in (select codigo from provs) and ltrim(btrim(ap.codigo_compra), '0') = ltrim(fn_ref_normal(p_ref), '0')
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select b.articulo_codigo from articulo_codigo_barras b where nullif(p_ean, '') is not null and b.codigo_barras = p_ean limit 1),
    (select a.codigo_interno from articulo a where nullif(p_ean, '') is not null and a.codigo_barras_principal = p_ean limit 1))
$function$;

create or replace function public.fn_fotografo_buscar_articulo(p_proveedor text, p_referencia text, p_ean text)
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  por_ref as (
    select ap.articulo_codigo c from articulo_proveedor ap
     where ap.proveedor_codigo in (select codigo from provs) and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(p_referencia)
    union
    select a.codigo_interno from articulo a
     where a.proveedor_habitual_codigo in (select codigo from provs) and fn_ref_normal(a.codigo_compra_habitual) = fn_ref_normal(p_referencia)),
  por_ref0 as (
    select ap.articulo_codigo c from articulo_proveedor ap
     where ap.proveedor_codigo in (select codigo from provs) and ltrim(btrim(ap.codigo_compra), '0') = ltrim(fn_ref_normal(p_referencia), '0')),
  por_ean as (
    select b.articulo_codigo c from articulo_codigo_barras b where nullif(p_ean, '') is not null and b.codigo_barras = p_ean
    union
    select a.codigo_interno from articulo a where nullif(p_ean, '') is not null and a.codigo_barras_principal = p_ean),
  r as (select array_agg(distinct c) cs from por_ref),
  z as (select array_agg(distinct c) cs from por_ref0),
  e as (select array_agg(distinct c) cs from por_ean)
  select case
    when cardinality(r.cs) = 1 then jsonb_build_object('codigo', r.cs[1], 'como', 'referencia')
    when cardinality(r.cs) > 1 then jsonb_build_object('varios', to_jsonb(r.cs), 'como', 'referencia')
    when cardinality(z.cs) = 1 then jsonb_build_object('codigo', z.cs[1], 'como', 'referencia')
    when cardinality(z.cs) > 1 then jsonb_build_object('varios', to_jsonb(z.cs), 'como', 'referencia')
    when cardinality(e.cs) = 1 then jsonb_build_object('codigo', e.cs[1], 'como', 'ean')
    when cardinality(e.cs) > 1 then jsonb_build_object('varios', to_jsonb(e.cs), 'como', 'ean')
    else '{}'::jsonb end
  from r, z, e
$function$;

drop function if exists public.fn_ref_sin_ceros(text);
