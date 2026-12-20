-- Catálogos y ofertas en una sola pantalla (Rober, 19/12/2026).
--   · Un solo permiso: «/ofertas-demanda» pasa a llamarse «Catálogos y ofertas» y cubre también los catálogos.
--   · Catálogo de dos tipos: «familia» (se elige una familia y sale solo, con los precios de la tarifa de hoy)
--     y «excel» (el de temporada, como el Escolar: se sube un Excel cada año).
--   · Oferta con descuento general en % (además del precio especial o el % de cada artículo, que van en lineas).
--   · Enviar la oferta por correo con el PDF adjunto, desde el buzón de quien la envía.

alter table public.catalogo_impreso
  add column if not exists tipo text not null default 'excel',
  add column if not exists familia_codigo text,
  add column if not exists nivel_tarifa smallint not null default 1,
  add column if not exists solo_con_foto boolean not null default true;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'catalogo_impreso_tipo_ck') then
    alter table public.catalogo_impreso add constraint catalogo_impreso_tipo_ck
      check (tipo in ('excel', 'familia') and (tipo <> 'familia' or familia_codigo is not null));
  end if;
end $$;

alter table public.oferta_demanda add column if not exists descuento_pct numeric(5, 2)
  check (descuento_pct is null or (descuento_pct > 0 and descuento_pct < 100));

-- Un solo permiso para todo el módulo.
update public.permiso set descripcion = 'Catálogos y ofertas' where codigo = '/ofertas-demanda';
alter policy catalogo_impreso_todo on public.catalogo_impreso
  using ((select public.fn_puede('/ofertas-demanda'))) with check ((select public.fn_puede('/ofertas-demanda')));
alter policy catalogo_impreso_linea_leer on public.catalogo_impreso_linea
  using ((select public.fn_puede('/ofertas-demanda')));
do $$ declare f record; begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('fn_catalogo_cargar', 'fn_catalogo_precio_oferta') loop
    execute replace(pg_get_functiondef(f.oid), '/catalogos-impresos', '/ofertas-demanda');
  end loop;
end $$;
delete from public.rol_permiso where permiso_codigo = '/catalogos-impresos';
delete from public.permiso where codigo = '/catalogos-impresos';

-- Artículos del catálogo. Tipo «excel»: las líneas guardadas. Tipo «familia»: los artículos de la familia hoy
-- (activos, sin baja, con precio en la tarifa elegida), ordenados por subfamilia y nombre. Como mucho 1.500.
create or replace function public.fn_catalogo_datos(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c record;
begin
  if not fn_puede('/ofertas-demanda') then raise exception 'Sin permiso para Catálogos y ofertas.' using errcode = '42501'; end if;
  select tipo, familia_codigo, nivel_tarifa, solo_con_foto into c from catalogo_impreso where id = p_id;
  if not found then return '[]'::jsonb; end if;
  if c.tipo = 'familia' then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', x.orden, 'codigo', x.codigo, 'precio', x.precio, 'precio_oferta', null, 'nombre', x.nombre,
        'encontrado', true, 'de_baja', false, 'imagen', x.imagen, 'seccion', x.seccion) order by x.orden)
      from (
        select row_number() over (order by a.familia_codigo, a.descripcion, a.codigo_interno) as orden,
               coalesce(nullif(btrim(a.codigo_venta), ''), a.codigo_interno) as codigo,
               coalesce(n.pvp, a.pvp) as precio, a.descripcion as nombre,
               case when a.imagen_url ~ '^https://' then a.imagen_url end as imagen,
               coalesce(nullif(btrim(f.web_descripcion), ''), f.descripcion) as seccion
          from articulo a
          left join articulo_precio_nivel n on n.articulo_codigo = a.codigo_interno and n.nivel_tarifa = c.nivel_tarifa
          left join familia f on f.codigo = a.familia_codigo
         where a.familia_codigo like c.familia_codigo || '%' and a.fecha_baja is null and coalesce(a.activo, true)
           and coalesce(n.pvp, a.pvp) > 0
           and (not c.solo_con_foto or a.imagen_url ~ '^https://')
         order by 1 limit 1500) x), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'orden', l.orden, 'codigo', l.codigo, 'precio', l.precio, 'precio_oferta', l.precio_oferta,
      'nombre', coalesce(nullif(btrim(a.descripcion), ''), l.descripcion),
      'encontrado', a.codigo_interno is not null,
      'de_baja', a.fecha_baja is not null,
      'imagen', nullif(a.imagen_url, '')
    ) order by l.orden)
    from catalogo_impreso_linea l
    left join articulo a on a.codigo_interno = l.articulo_codigo
    where l.catalogo_id = p_id), '[]'::jsonb);
end $$;
revoke all on function public.fn_catalogo_datos(bigint) from public, anon;
grant execute on function public.fn_catalogo_datos(bigint) to authenticated;

-- Enviar una oferta por correo con su PDF (ya subido a documentos_venta/OF-<id>/…). Sale del buzón de quien la envía.
create or replace function public.fn_oferta_enviar(p_id bigint, p_para text, p_asunto text, p_texto text, p_ruta text, p_nombre text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_para text := btrim(coalesce(p_para, '')); d text; v_html text; v_id bigint; v_ruta text := btrim(coalesce(p_ruta, '')); v_remitente text;
begin
  if auth.uid() is null or not fn_puede('/ofertas-demanda') then
    raise exception 'No tienes permiso de Catálogos y ofertas.' using errcode = '42501';
  end if;
  if not exists (select 1 from oferta_demanda where id = p_id) then raise exception 'Guarda la oferta antes de enviarla.' using errcode = '22023'; end if;
  if v_para = '' then raise exception 'Falta el correo del cliente.' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '\s*[;,]\s*') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if nullif(btrim(p_asunto), '') is null or nullif(btrim(p_texto), '') is null then
    raise exception 'Falta el asunto o el texto del correo.' using errcode = '22023';
  end if;
  if v_ruta not like 'OF-' || p_id::text || '/%' or v_ruta like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'documentos_venta' and o.name = v_ruta) then
    raise exception 'El PDF de la oferta no está subido.' using errcode = '22023';
  end if;
  select nullif(btrim(e.email), '') into v_remitente from empleado e where e.codigo = fn_empleado_actual();
  if v_remitente is not null and v_remitente !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then v_remitente := null; end if;
  if v_remitente is null then
    raise exception 'No tienes correo en tu ficha de empleado: pide a un administrador que lo ponga (Archivo → Empleados). Mientras tanto usa «Compartir» o «Descargar PDF».' using errcode = '22023';
  end if;
  if lower(split_part(v_remitente, '@', 2)) <> lower(split_part(coalesce((select correo_remitente from empresa order by codigo limit 1), ''), '@', 2)) then
    raise exception 'Tu correo (%) no es de la empresa: el ERP solo envía desde los buzones de Ofipapel. Usa «Compartir» para mandarla con tu aplicación.', v_remitente using errcode = '22023';
  end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(p_texto, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>'
         || fn_firma_correo_html(fn_empleado_actual());
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos, remitente)
  values (v_para, left(btrim(p_asunto), 200), v_html, 'oferta', 'general',
          jsonb_build_array(jsonb_build_object('bucket', 'documentos_venta', 'ruta', v_ruta,
                                               'nombre', coalesce(nullif(btrim(p_nombre), ''), 'oferta-ofipapel.pdf'))),
          v_remitente)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'correo_id', v_id, 'remitente', v_remitente);
end $$;
revoke all on function public.fn_oferta_enviar(bigint, text, text, text, text, text) from public, anon;
grant execute on function public.fn_oferta_enviar(bigint, text, text, text, text, text) to authenticated;

create or replace function public.fn_oferta_correo_estado(p_id bigint) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('enviado_en', enviado_en, 'error', error)
    from correo_pendiente where id = p_id and origen = 'oferta' and fn_puede('/ofertas-demanda')
$$;
revoke all on function public.fn_oferta_correo_estado(bigint) from public, anon;
grant execute on function public.fn_oferta_correo_estado(bigint) to authenticated;
