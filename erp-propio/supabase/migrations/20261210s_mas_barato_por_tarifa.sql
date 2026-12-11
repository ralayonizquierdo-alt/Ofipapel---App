-- «Más barato en otro proveedor» por TARIFA (Rober, 10/12/2026: «debe basarse en la tarifa, no en el histórico de
-- compras de años pasados»). Precio actual de cada proveedor para un artículo:
--   1) su tarifa más reciente cargada (Compras → Tarifas) del último año que traiga el artículo (precio neto);
--   2) si ese proveedor no tiene tarifa con el artículo, el coste de su última compra, solo si es del último año.
-- Nunca compras más viejas. Se mantiene el tope: si sale menos de la mitad, es otra unidad y no se avisa.
create or replace function public.fn_compras_precios_actuales(p_articulo text)
 returns table(proveedor_codigo text, coste numeric, origen text)
 language sql stable set search_path to 'public'
as $function$
  with tar as (
    select distinct on (t.proveedor_codigo) t.proveedor_codigo, l.precio_neto
      from compra_tarifa_linea l
      join compra_tarifa t on t.id = l.tarifa_id
     where l.articulo_codigo = p_articulo and l.precio_neto > 0 and t.fecha_tarifa >= current_date - 365
     order by t.proveedor_codigo, t.fecha_tarifa desc, t.cargada_en desc)
  select tar.proveedor_codigo, tar.precio_neto, 'tarifa' from tar
  union all
  select o.proveedor_codigo, o.coste_neto, 'compra'
    from articulo_proveedor o
   where o.articulo_codigo = p_articulo and o.coste_neto > 0 and o.ultima_compra_fecha >= current_date - 365
     and not exists (select 1 from tar where tar.proveedor_codigo = o.proveedor_codigo)
$function$;
revoke all on function public.fn_compras_precios_actuales(text) from public, anon;
grant execute on function public.fn_compras_precios_actuales(text) to authenticated;

do $$
declare f text; def text; nuevo text;
begin
  foreach f in array array['fn_compras_semanal_propuesta', 'fn_compras_semanal_lineas'] loop
    def := pg_get_functiondef(('public.' || f)::regproc);
    if def like '%fn_compras_precios_actuales%' then continue; end if;
    nuevo := regexp_replace(def,
      'left join lateral \(\s+select o\.proveedor_codigo.*?limit 1\s+\) m on true',
      'left join lateral (
      select o.proveedor_codigo, p2.nombre, o.coste as coste_neto
        from fn_compras_precios_actuales(c.codigo_interno) o
        join proveedor p2 on p2.codigo = o.proveedor_codigo and coalesce(p2.activo, true)
       where o.proveedor_codigo <> c.prov and k.coste > 0 and o.coste < k.coste and o.coste >= k.coste * 0.5
       order by o.coste
       limit 1
    ) m on true', 's');
    if nuevo = def then raise exception 'Patrón no encontrado en %', f; end if;
    execute nuevo;
  end loop;
end $$;
