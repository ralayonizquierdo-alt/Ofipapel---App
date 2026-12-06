-- Revisión antes de mandar el Excel a Gemma (Rober, 6/12/2026: «antes de enviar el Excel a Gemma habría que revisar las
-- descripciones si están correctas»; campos: descripción y referencia).
--  · fn_compras_pedido_excel_gw y fn_compras_desglosar_lineas devuelven además el número de línea (del pedido o del
--    expositor) para poder corregir cada línea desde la pantalla de revisión.
--  · fn_compras_gw_revisar_linea guarda la corrección donde vive el dato:
--      línea normal del pedido      → pedido_proveedor_linea.descripcion / codigo_compra
--      línea sin alta (importada)   → pedido_proveedor_linea_sin_alta.descripcion / referencia (descripcion_por = manual)
--      componente nuevo de expositor → compra_expositor_linea.descripcion_propuesta / referencia (propuesta_por = manual)
--    Los componentes de expositor que ya son artículos nuestros llevan la descripción de su ficha: no se tocan aquí.

create or replace function public.fn_compras_pedido_excel_gw(p_tienda text, p_numero bigint)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'tienda', p.tienda_terminal_codigo,
    'numero', p.numero,
    'fecha', to_char(p.fecha_hora at time zone 'Atlantic/Canary', 'YYYY-MM-DD'),
    'proveedor', p.proveedor_codigo,
    'proveedor_nombre', pr.nombre,
    'almacen', p.almacen_codigo,
    'estado', p.estado,
    'lineas', coalesce((
      select jsonb_agg(x.j order by x.o, x.linea) from (
        select 0 o, l.linea, jsonb_build_object(
               'ean', coalesce(nullif(a.codigo_barras_principal, ''),
                               (select b.codigo_barras from articulo_codigo_barras b
                                 where b.articulo_codigo = l.articulo_codigo and coalesce(b.unidades_por_codigo, 1) <= 1
                                 order by (b.proveedor_codigo = p.proveedor_codigo) desc nulls last, b.id limit 1), ''),
               'marca', coalesce(a.marca_codigo, ''),
               'ref', coalesce(nullif(l.codigo_compra, ''), ''),
               'descripcion', coalesce(l.descripcion, a.descripcion, ''),
               'cajas', case when coalesce(l.unidades_por_caja, 0) > 1 and mod(l.cantidad, l.unidades_por_caja) = 0
                             then l.cantidad / l.unidades_por_caja end,
               'uds_caja', case when coalesce(l.unidades_por_caja, 0) > 1 then l.unidades_por_caja end,
               'unidades', l.cantidad,
               'precio', l.precio_compra,
               'descuento', coalesce(l.descuento_pct, 0),
               'igic', coalesce(l.igic_pct, 0),
               'importe', round(l.cantidad * l.precio_compra * (1 - coalesce(l.descuento_pct, 0) / 100), 2),
               'familia', coalesce(a.familia_codigo, ''),
               'articulo', l.articulo_codigo, 'linea', l.linea) j
          from pedido_proveedor_linea l
          left join articulo a on a.codigo_interno = l.articulo_codigo
         where l.tienda_terminal_codigo = p.tienda_terminal_codigo and l.numero = p.numero
        union all
        select 1, s.linea, jsonb_build_object(
               'ean', coalesce(s.ean, ''), 'marca', coalesce(s.marca_codigo, ''), 'ref', coalesce(s.referencia, ''),
               'descripcion', coalesce(s.descripcion, ''),
               'cajas', null, 'uds_caja', null, 'unidades', s.cantidad, 'precio', s.precio,
               'descuento', s.descuento_pct, 'igic', s.igic_pct,
               'importe', round(s.cantidad * coalesce(s.precio, 0) * (1 - s.descuento_pct / 100), 2),
               'familia', coalesce(s.familia_codigo, ''), 'articulo', null, 'nuevo', true,
               'linea_sin_alta', s.linea, 'sin_propuesta', s.descripcion_por = 'proveedor')
          from pedido_proveedor_linea_sin_alta s
         where s.tienda_terminal_codigo = p.tienda_terminal_codigo and s.numero = p.numero) x), '[]'::jsonb)
  )
  from pedido_proveedor p
  left join proveedor pr on pr.codigo = p.proveedor_codigo
  where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero
$function$;

create or replace function public.fn_compras_desglosar_lineas(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  l as (select x.l, x.n from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) with ordinality x(l, n)),
  ex as (
    select l.n, (select e.id from compra_expositor e
                  where e.proveedor_codigo in (select codigo from provs)
                    and ((nullif(l.l->>'articulo', '') is not null and e.articulo_codigo = l.l->>'articulo')
                         or fn_ref_normal(e.referencia) = fn_ref_normal(l.l->>'ref'))
                    and exists (select 1 from compra_expositor_linea c where c.expositor_id = e.id)
                  order by (e.articulo_codigo = l.l->>'articulo') desc nulls last, e.actualizado_en desc limit 1) id
      from l),
  salida as (
    select l.n, 0 sub, l.l
      from l join ex on ex.n = l.n where ex.id is null
    union all
    select l.n, c.linea,
           jsonb_build_object(
             'ean', coalesce(nullif(a.codigo_barras_principal, ''), c.ean, ''),
             'marca', coalesce(a.marca_codigo, c.marca_propuesta, l.l->>'marca', ''),
             'ref', coalesce(c.referencia, ''),
             'descripcion', coalesce(a.descripcion, c.descripcion_propuesta, c.descripcion, ''),
             'cajas', null, 'uds_caja', null,
             'unidades', c.unidades * (l.l->>'unidades')::numeric,
             'precio', round(coalesce(c.tarifa, 0) * f.factor, 4),
             'descuento', coalesce((l.l->>'descuento')::numeric, 0),
             'igic', coalesce((l.l->>'igic')::numeric, 0),
             'importe', round(c.unidades * (l.l->>'unidades')::numeric * coalesce(c.tarifa, 0) * f.factor
                              * (1 - coalesce((l.l->>'descuento')::numeric, 0) / 100), 2),
             'familia', coalesce(a.familia_codigo, c.familia_propuesta, l.l->>'familia', ''),
             'articulo', c.articulo_codigo,
             'desglose', e.referencia,
             'expositor_id', e.id,
             'expositor_linea', c.linea,
             'nuevo', c.articulo_codigo is null,
             'sin_propuesta', c.articulo_codigo is null and c.descripcion_propuesta is null)
      from l join ex on ex.n = l.n
      join compra_expositor e on e.id = ex.id
      join compra_expositor_linea c on c.expositor_id = e.id
      left join articulo a on a.codigo_interno = c.articulo_codigo
      cross join lateral (select case when coalesce(e.tarifa_total, 0) > 0 and coalesce((l.l->>'precio')::numeric, 0) > 0
                                      then (l.l->>'precio')::numeric / e.tarifa_total else 1 end factor) f)
  select coalesce(jsonb_agg(s.l order by s.n, s.sub), '[]'::jsonb) from salida s
$function$;

create or replace function public.fn_compras_gw_revisar_linea(
  p_tienda text, p_numero bigint, p_tipo text, p_linea int, p_descripcion text, p_referencia text, p_expositor bigint default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_desc text := left(upper(btrim(coalesce(p_descripcion, ''))), 60);
        v_ref text := nullif(btrim(coalesce(p_referencia, '')), '');
        v_n int;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  if v_desc = '' then raise exception 'Falta la descripción.'; end if;
  if not exists (select 1 from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero) then
    raise exception 'No encuentro el pedido %/%.', p_tienda, p_numero;
  end if;
  if p_tipo = 'linea' then
    update pedido_proveedor_linea set descripcion = v_desc, codigo_compra = v_ref
     where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  elsif p_tipo = 'sin_alta' then
    update pedido_proveedor_linea_sin_alta set descripcion = v_desc, referencia = v_ref, descripcion_por = 'manual'
     where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  elsif p_tipo = 'expositor' then
    update compra_expositor_linea set descripcion_propuesta = v_desc, referencia = v_ref, propuesta_por = 'manual'
     where expositor_id = p_expositor and linea = p_linea and articulo_codigo is null;
  else
    raise exception 'Tipo de línea no válido: %', p_tipo;
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'No encuentro esa línea (o es un artículo ya dado de alta: su descripción se cambia en la ficha).'; end if;
end $$;
revoke all on function public.fn_compras_gw_revisar_linea(text, bigint, text, int, text, text, bigint) from public, anon;
grant execute on function public.fn_compras_gw_revisar_linea(text, bigint, text, int, text, text, bigint) to authenticated;
