-- Control de artículos nuevos (Rober, 10/12/2026: «hay que idear un método de control… comprobar que cada uno de esos
-- artículos tiene fotos encontradas y está subido a la web y está todo correcto… añadir también la subida a la web antigua»).
--
-- 1) El Fotógrafo recoge también los componentes NUEVOS de los expositores (sin artículo nuestro, con referencia),
--    de los expositores tocados en los últimos 60 días. Antes solo recogía las líneas nuevas de los pedidos.
-- 2) fn_compras_control_nuevos(p_dias): una fila por artículo nuevo que conoce el Fotógrafo (tipo «nuevo»), con:
--    alta en GeminisWin (emparejado con un artículo, o se encuentra ahora por referencia/EAN), foto encontrada,
--    foto en la carpeta de GeminisWin, marcado «web» en GeminisWin y visible en la web nueva. La web antigua
--    (ofipapel.net) la mira el navegador por SKU con la conexión de SOLO LECTURA (woocommerce-erp).
--    Solo lectura: no cambia nada.

create or replace function public.fn_fotografo_recoger()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare n int; m int;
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

  -- Componentes nuevos de expositores.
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
  return n + m;
end $function$;
revoke all on function public.fn_fotografo_recoger() from public, anon;
grant execute on function public.fn_fotografo_recoger() to authenticated, service_role;

create or replace function public.fn_compras_control_nuevos(p_dias integer default 90)
returns table (id bigint, origen text, creado_en timestamptz, creado_por text, proveedor_codigo text, proveedor_nombre text,
               referencia text, ean text, descripcion text, articulo_codigo text, alta boolean, foto_estado text,
               foto_encontrada boolean, foto_carpeta boolean, web_marcado boolean, web_nueva boolean, aviso text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos.' using errcode = '42501';
  end if;
  return query
  with f as (
    select x.*, coalesce(nullif(x.articulo_codigo, ''),
             (select fn_fotografo_buscar_articulo(x.proveedor_codigo, x.referencia, x.ean) ->> 'codigo')) as cod
      from foto_articulo_nuevo x
     where x.tipo = 'nuevo' and x.creado_en > now() - make_interval(days => greatest(coalesce(p_dias, 90), 1))
  )
  select f.id, f.origen, f.creado_en, f.creado_por, f.proveedor_codigo, pr.nombre::text, f.referencia, f.ean,
         coalesce(a.descripcion, f.descripcion)::text, f.cod, (a.codigo_interno is not null),
         f.estado,
         (f.foto_ruta is not null or f.estado in ('aprobada', 'emparejada', 'escrita', 'ya_tenia') or nullif(trim(a.imagen_url), '') is not null),
         (f.estado in ('escrita', 'ya_tenia') or nullif(trim(a.imagen_url), '') is not null),
         coalesce(a.web_publicado, false) or coalesce(w.publicar, false),
         exists (select 1 from v_web_articulo_publico v where v.codigo = a.codigo_interno),
         f.aviso
    from f
    left join articulo a on a.codigo_interno = f.cod
    left join proveedor pr on pr.codigo = f.proveedor_codigo
    left join web_articulo w on w.articulo_codigo = a.codigo_interno
   order by f.creado_en desc;
end $function$;
revoke all on function public.fn_compras_control_nuevos(integer) from public, anon;
grant execute on function public.fn_compras_control_nuevos(integer) to authenticated;
