-- Control de artículos nuevos, segunda versión (10/12/2026). Al probar 20261210h salió que pedido_proveedor_linea_sin_alta
-- está VACÍA: los artículos nuevos se dan de alta directamente en GeminisWin (200-400 por semana), no pasan por líneas
-- «sin alta» de los pedidos del ERP. Por eso el Fotógrafo nunca recibía artículos nuevos.
--
-- 1) fn_fotografo_recoger: además, las ALTAS de los últimos 30 días marcadas para la web (casilla web de GeminisWin o
--    «publicar» del ERP) que no tienen foto entran en la cola del Fotógrafo (foto principal <código>.jpg), una vez.
-- 2) fn_compras_control_nuevos: una fila por
--      · alta de los últimos p_dias días marcada para la web (lo que tiene que acabar en la web), y
--      · artículo nuevo que el Fotógrafo conoce y aún no está dado de alta (de pedidos o expositores).
--    Con: alta, foto encontrada, foto en la carpeta de GeminisWin, marcado web y visible en la web nueva.
--    La web antigua la mira el navegador por SKU (solo lectura). Las altas que NO van a la web no salen.

create or replace function public.fn_fotografo_recoger()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare n int; m int; k int;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
  select distinct on (p.proveedor_codigo, fn_ref_normal(s.referencia))
         'nuevo', p.proveedor_codigo, s.referencia,
         case when s.ean ~ '^\d{12,14}$' and s.ean !~ '^84000' then s.ean end,
         nullif(coalesce(s.descripcion, s.descripcion_proveedor), ''), nullif(s.marca_codigo, ''), 'compra', 'Fotógrafo (pedido ' || s.numero || ')'
    from pedido_proveedor_linea_sin_alta s
    join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
   where fn_ref_normal(s.referencia) is not null and p.proveedor_codigo is not null
     and s.subir_web
     and p.fecha_hora > now() - interval '60 days'
   order by p.proveedor_codigo, fn_ref_normal(s.referencia), s.numero desc
  on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  get diagnostics n = row_count;

  insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
  select distinct on (e.proveedor_codigo, fn_ref_normal(c.referencia))
         'nuevo', e.proveedor_codigo, c.referencia,
         case when c.ean ~ '^\d{12,14}$' and c.ean !~ '^84000' then c.ean end,
         nullif(coalesce(c.descripcion_propuesta, c.descripcion), ''), nullif(c.marca_propuesta, ''), 'expositor',
         'Fotógrafo (expositor ' || coalesce(e.referencia, e.id::text) || ')'
    from compra_expositor_linea c
    join compra_expositor e on e.id = c.expositor_id
   where nullif(c.articulo_codigo, '') is null and fn_ref_normal(c.referencia) is not null and e.proveedor_codigo is not null
     and coalesce(e.actualizado_en, now()) > now() - interval '60 days'
   order by e.proveedor_codigo, fn_ref_normal(c.referencia), e.id desc
  on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  get diagnostics m = row_count;

  -- Altas recientes para la web sin foto.
  insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero, descripcion, marca, origen, creado_por, aviso)
  select 'sustituir', a.codigo_interno, a.codigo_interno || '.jpg', a.descripcion, a.marca_codigo, 'compra',
         'Fotógrafo (alta nueva para la web)', 'En cola: alta nueva marcada para la web sin foto.'
    from articulo a
    left join web_articulo w on w.articulo_codigo = a.codigo_interno
   where a.fecha_alta > current_date - 30 and a.fecha_baja is null
     and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))
     and nullif(trim(a.imagen_url), '') is null
     and a.codigo_interno ~ '^[A-Za-z0-9._-]+$'
     and not exists (select 1 from foto_articulo_nuevo f where f.articulo_codigo = a.codigo_interno)
  on conflict do nothing;
  get diagnostics k = row_count;
  return n + m + k;
end $function$;
revoke all on function public.fn_fotografo_recoger() from public, anon;
grant execute on function public.fn_fotografo_recoger() to authenticated, service_role;

drop function if exists public.fn_compras_control_nuevos(integer);
create or replace function public.fn_compras_control_nuevos(p_dias integer default 60)
returns table (id text, origen text, creado_en timestamptz, proveedor_codigo text, proveedor_nombre text,
               referencia text, descripcion text, articulo_codigo text, alta boolean, foto_estado text,
               foto_encontrada boolean, foto_carpeta boolean, web_marcado boolean, web_nueva boolean, aviso text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v_dias int := least(greatest(coalesce(p_dias, 60), 1), 365);
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos.' using errcode = '42501';
  end if;
  return query
  -- Altas para la web.
  select 'a' || a.codigo_interno, 'alta', a.fecha_alta::timestamptz, a.proveedor_habitual_codigo, pr.nombre::text,
         a.codigo_compra_habitual::text, a.descripcion::text, a.codigo_interno::text, true,
         f.estado,
         (nullif(trim(a.imagen_url), '') is not null or f.foto_ruta is not null or coalesce(f.estado, '') in ('aprobada', 'emparejada', 'escrita', 'ya_tenia')),
         (nullif(trim(a.imagen_url), '') is not null or coalesce(f.estado, '') in ('escrita', 'ya_tenia')),
         true,
         exists (select 1 from v_web_articulo_publico v where v.codigo = a.codigo_interno),
         f.aviso
    from articulo a
    left join web_articulo w on w.articulo_codigo = a.codigo_interno
    left join proveedor pr on pr.codigo = a.proveedor_habitual_codigo
    left join lateral (select x.estado, x.foto_ruta, x.aviso from foto_articulo_nuevo x
                        where x.articulo_codigo = a.codigo_interno order by x.id desc limit 1) f on true
   where a.fecha_alta > current_date - v_dias and a.fecha_baja is null
     and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))
  union all
  -- Nuevos que conoce el Fotógrafo y aún no están dados de alta.
  select 'f' || x.id, x.origen, x.creado_en, x.proveedor_codigo, pr.nombre::text, x.referencia, x.descripcion, null::text, false,
         x.estado, (x.foto_ruta is not null or x.estado in ('aprobada', 'emparejada', 'escrita', 'ya_tenia')), false, false, false, x.aviso
    from foto_articulo_nuevo x
    left join proveedor pr on pr.codigo = x.proveedor_codigo
   where x.tipo = 'nuevo' and x.creado_en > now() - make_interval(days => v_dias)
     and nullif(x.articulo_codigo, '') is null
     and (fn_fotografo_buscar_articulo(x.proveedor_codigo, x.referencia, x.ean) ->> 'codigo') is null
  order by 3 desc;
end $function$;
revoke all on function public.fn_compras_control_nuevos(integer) from public, anon;
grant execute on function public.fn_compras_control_nuevos(integer) to authenticated;
