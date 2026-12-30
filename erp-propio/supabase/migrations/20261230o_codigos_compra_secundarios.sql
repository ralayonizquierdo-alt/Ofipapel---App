-- Los códigos de compra SECUNDARIOS de GeminisWin (ARTPROV, el «+» de «Códigos de Compra» de la ficha) también casan
-- artículos al crear o importar pedidos (Rober, 30/12/2026: «es una referencia secundaria»). El ERP solo miraba uno por
-- proveedor (articulo_proveedor), y el H621301 de Cial-Sur, secundario del 130849, salió como artículo nuevo.
-- Va siempre DESPUÉS de lo que ya había: lo que casaba sigue casando igual.
create index if not exists carga_dbf_artprov_ref_idx on public.carga_dbf (fn_ref_normal(gw_t(datos, 'COD_COMPRA'))) where tabla = 'ARTPROV';

create or replace function public.fn_articulos_codigo_secundario(p_proveedor text, p_ref text)
returns text[]
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select array_agg(distinct a.codigo_interno)
    from carga_dbf c
    join articulo a on a.codigo_interno = gw_t(c.datos, 'COD_INTERN')
   where c.tabla = 'ARTPROV' and fn_ref_normal(gw_t(c.datos, 'COD_COMPRA')) = fn_ref_normal(p_ref)
     and gw_t(c.datos, 'COD_PROV') in (select fn_proveedores_hermanos(p_proveedor))
     and coalesce(a.activo, true) and a.fecha_baja is null
$$;
revoke all on function public.fn_articulos_codigo_secundario(text, text) from public, anon, authenticated;

-- El mismo, cuando solo puede ser uno. Si el código vale para varios artículos no elige: quien llama lo deja sin casar.
create or replace function public.fn_articulo_codigo_secundario(p_proveedor text, p_ref text)
returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when cardinality(x.v) = 1 then x.v[1] end from (select fn_articulos_codigo_secundario(p_proveedor, p_ref) v) x
$$;
revoke all on function public.fn_articulo_codigo_secundario(text, text) from public, anon, authenticated;

do $mig$
declare f regprocedure; d text; o text;
begin
  -- 1. Pedido creado desde factura o albarán (esta sí sabe desempatar y avisar si hay varios).
  f := 'fn_compras_articulo_casar_orden(text,text,text,text)'::regprocedure; d := pg_get_functiondef(f);
  if position('codigo_secundario' in d) = 0 then
    o := d;
    d := replace(d, $a$    if v_c is not null then v_paso := p.paso; exit; end if;$a$,
$b$    if v_c is null then v_c := fn_articulos_codigo_secundario(p_proveedor, p.codigo); end if;
    if v_c is not null then v_paso := p.paso; exit; end if;$b$);
    if d = o then raise exception 'casar_orden: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
  -- 2. Expositores, «Importar pedido manual» y reglas de Integral (las dos últimas pasan por aquí): antes del código de barras.
  f := 'fn_expositor_articulo(text,text,text)'::regprocedure; d := pg_get_functiondef(f);
  if position('codigo_secundario' in d) = 0 then
    o := d;
    d := replace(d, $a$    (select b.articulo_codigo from articulo_codigo_barras b$a$,
$b$    fn_articulo_codigo_secundario(p_proveedor, p_ref),
    (select b.articulo_codigo from articulo_codigo_barras b$b$);
    if d = o then raise exception 'expositor: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
  -- 3. «Importar pedido manual» con la referencia RE-.
  f := 'fn_compras_importar_articulo(text,text,text)'::regprocedure; d := pg_get_functiondef(f);
  if position('codigo_secundario' in d) = 0 then
    o := d;
    d := replace(d, $a$    case when nullif(p_ean, '') is not null then$a$,
$b$    (select fn_articulo_codigo_secundario(p_proveedor, ref.r) from ref),
    case when nullif(p_ean, '') is not null then$b$);
    if d = o then raise exception 'importar: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
  -- 4. Líneas de las facturas de compra.
  f := 'fn_compra_factura_linea_articulo()'::regprocedure; d := pg_get_functiondef(f);
  if position('codigo_secundario' in d) = 0 then
    o := d;
    d := replace(d, $a$  return new;
end $a$, $b$  if new.articulo_codigo is null then
    new.articulo_codigo := fn_articulo_codigo_secundario(new.proveedor_codigo, new.referencia);
  end if;
  return new;
end $b$);
    if d = o then raise exception 'factura_linea: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
end $mig$;

-- 5. El aviso «puede ser el…» de la revisión también mira los secundarios.
create or replace function fn_pedido_nuevos_posibles(p_tienda text, p_numero bigint)
returns table (linea integer, articulo text, descripcion text, codigo_compra text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with s as (
    select s.linea, fn_ref_normal(s.referencia) ref, concat_ws(' ', s.descripcion, s.descripcion_proveedor) des, p.proveedor_codigo
      from pedido_proveedor_linea_sin_alta s
      join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
     where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero
       and ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')))
  ), h as materialized (
    select distinct x cod_prov from (select distinct proveedor_codigo from s) q, lateral fn_proveedores_hermanos(q.proveedor_codigo) x
  ), k as materialized (
    select a.codigo_interno, a.codigo_compra_habitual cod from articulo a where a.proveedor_habitual_codigo in (select cod_prov from h) and a.codigo_compra_habitual is not null
    union
    select ap.articulo_codigo, ap.codigo_compra from articulo_proveedor ap where ap.proveedor_codigo in (select cod_prov from h) and ap.codigo_compra is not null
    union
    select gw_t(c.datos, 'COD_INTERN'), gw_t(c.datos, 'COD_COMPRA') from carga_dbf c where c.tabla = 'ARTPROV' and gw_t(c.datos, 'COD_PROV') in (select cod_prov from h) and exists (select 1 from s)
  ), n as materialized (
    select codigo_interno, cod, fn_ref_normal(cod) ref from k
  )
  select distinct on (s.linea, a.codigo_interno) s.linea::integer, a.codigo_interno, a.descripcion, n.cod
    from s join n on length(s.ref) >= 5 and length(n.ref) >= 5 and abs(length(s.ref) - length(n.ref)) <= 6
                 and (starts_with(n.ref, s.ref) or starts_with(s.ref, n.ref))
    join articulo a on a.codigo_interno = n.codigo_interno
   where a.fecha_baja is null and fn_descripciones_se_parecen(s.des, a.descripcion)
   order by s.linea, a.codigo_interno
$$;
revoke all on function fn_pedido_nuevos_posibles(text, bigint) from public, anon;
grant execute on function fn_pedido_nuevos_posibles(text, bigint) to authenticated, service_role;
