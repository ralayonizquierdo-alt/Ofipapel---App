-- Gestor de Devoluciones 2.0 (Rober, 16/12/2026): lo que faltaba de la app antigua.
--  1) Avisos por correo al buzón de Compras: parte de rotura de transporte y documento cuadrado.
--     La dirección NO va en el código (repositorio público): es el parámetro «roturas.correo_compras»
--     (Archivo → Parámetros, o Administración del gestor). Sin dirección, no se envía nada.
--  2) Quién entra al gestor y qué puede hacer (pestaña Administración → Usuarios, solo lectura:
--     los accesos se siguen dando en los Grupos de acceso del ERP).

create or replace function public.fn_rotura_avisar_compras(p_tipo text, p_ref text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_para text := regexp_replace(replace(coalesce(public.fn_parametro_texto('roturas.correo_compras'), ''), ',', ';'), '\s', '', 'g');
  v_n integer; v_prov text; v_nombre text; v_pdf text; v_filas text; v_asunto text; v_html text;
  v_factura text; v_pedido text; v_cuadre public.rotura_cuadre; v_correo bigint; d text;
  v_adj jsonb := null;
begin
  if not public.fn_rotura_ve() then raise exception 'Sin permiso de Roturas.' using errcode = '42501'; end if;
  if v_para = '' then return jsonb_build_object('enviado', false, 'motivo', 'sin_correo'); end if;
  foreach d in array regexp_split_to_array(v_para, ';') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then
      raise exception 'El correo de avisos de Compras «%» no es válido (parámetro roturas.correo_compras).', d using errcode = '22023';
    end if;
  end loop;

  if p_tipo = 'transporte' then
    select count(*), min(proveedor_codigo), min(reclamacion_pdf), min(numero_factura_proveedor), min(numero_pedido_geminis),
           string_agg(format('<li>%s · %s · %s · %s ud. · %s</li>', numero, articulo_codigo,
             replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;'), cantidad,
             replace(replace(coalesce(motivo, ''), '&', '&amp;'), '<', '&lt;')), '' order by id)
      into v_n, v_prov, v_pdf, v_factura, v_pedido, v_filas
      from public.rotura_expediente where rotura_transporte_id = p_ref::uuid and anulado_en is null;
    if v_n = 0 then raise exception 'No se encontró esa rotura de transporte.' using errcode = '22023'; end if;
    select nombre into v_nombre from public.proveedor where codigo = v_prov;
    v_asunto := format('Rotura de transporte · %s · factura %s', coalesce(v_nombre, v_prov), coalesce(v_factura, '—'));
    v_html := format('<p>Almacén ha registrado una rotura de transporte de <b>%s</b> (pedido %s, factura %s): %s artículo(s).</p><ul>%s</ul>'
                     || '<p>Va adjunto el parte con las fotos. Para reclamarla al proveedor: Gestor de Devoluciones 2.0 → Gestión de Roturas → Reclamar a proveedor.</p>',
                     replace(replace(coalesce(v_nombre, v_prov), '&', '&amp;'), '<', '&lt;'),
                     replace(coalesce(v_pedido, '—'), '<', '&lt;'), replace(coalesce(v_factura, '—'), '<', '&lt;'), v_n, v_filas);
    if v_pdf is not null and exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_pdf) then
      v_adj := jsonb_build_array(jsonb_build_object('bucket', 'roturas', 'ruta', v_pdf, 'nombre', 'parte-rotura-transporte.pdf'));
    end if;

  elsif p_tipo = 'cuadre' then
    if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso para cuadrar.' using errcode = '42501'; end if;
    select * into v_cuadre from public.rotura_cuadre where id = p_ref::bigint;
    if not found then raise exception 'No se encontró ese lote cuadrado.' using errcode = '22023'; end if;
    select count(*), string_agg(format('<li>%s · %s · %s · %s ud. · %s</li>', numero, articulo_codigo,
             replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;'), cantidad,
             case when tipo_cuadre = 'COMPENSACION_GENERO' then 'compensado con género' else 'abono' end), '' order by id)
      into v_n, v_filas from public.rotura_expediente where lote_cuadre = v_cuadre.id and anulado_en is null;
    select nombre into v_nombre from public.proveedor where codigo = v_cuadre.proveedor_codigo;
    v_asunto := format('Documento de proveedor cuadrado · %s · lote %s', coalesce(v_nombre, v_cuadre.proveedor_codigo), v_cuadre.id);
    v_html := format('<p>Se ha cuadrado un documento de <b>%s</b> con %s artículo(s) (lote %s).</p><ul>%s</ul>'
                     || '<p><b>Falta registrarlo en GeminisWin</b>: Gestor de Devoluciones 2.0 → Gestión de Roturas → Lotes cuadrados → «Excel» '
                     || '(compra negativa contra el almacén 06) y, cuando esté importado, «Ya está en GeminisWin».</p>',
                     replace(replace(coalesce(v_nombre, v_cuadre.proveedor_codigo), '&', '&amp;'), '<', '&lt;'), v_n, v_cuadre.id, coalesce(v_filas, ''));
    if v_cuadre.pdf_ruta is not null and exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_cuadre.pdf_ruta) then
      v_adj := jsonb_build_array(jsonb_build_object('bucket', 'roturas', 'ruta', v_cuadre.pdf_ruta, 'nombre', 'documento-proveedor.pdf'));
    end if;
  else
    raise exception 'Tipo de aviso desconocido.' using errcode = '22023';
  end if;

  insert into public.correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v_para, left(v_asunto, 200), '<div style="font-family:Arial,sans-serif;font-size:14px">' || v_html || '</div>',
          'rotura_aviso_' || p_tipo, 'compras', v_adj)
  returning id into v_correo;
  return jsonb_build_object('enviado', true, 'correo_id', v_correo);
end $function$;

revoke all on function public.fn_rotura_avisar_compras(text, text) from public, anon;
grant execute on function public.fn_rotura_avisar_compras(text, text) to authenticated, service_role;

-- Quién entra al gestor. Solo para quien gestiona (Compras/Gerencia). Mismo criterio que fn_puede.
create or replace function public.fn_rotura_usuarios()
 returns table (codigo text, nombre text, grupo text, pide boolean, gestiona boolean, destruye boolean, administrador boolean)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select e.codigo::text, e.nombre::text, r.nombre::text, x.adm or x.pide, x.adm or x.gestiona, x.adm or x.destruye, x.adm
    from public.empleado e
    left join public.rol r on r.id = e.rol_id
    cross join lateral (
      select coalesce(r.es_administrador, false) or coalesce(e.super_administrador, false) as adm,
             exists (select 1 from public.rol_permiso p where p.rol_id = e.rol_id and (p.permiso_codigo = '/roturas-peticion' or starts_with('/roturas-peticion', p.permiso_codigo || '/'))) as pide,
             exists (select 1 from public.rol_permiso p where p.rol_id = e.rol_id and (p.permiso_codigo = '/gestor-roturas' or starts_with('/gestor-roturas', p.permiso_codigo || '/'))) as gestiona,
             exists (select 1 from public.rol_permiso p where p.rol_id = e.rol_id and (p.permiso_codigo = '/roturas-destruccion' or starts_with('/roturas-destruccion', p.permiso_codigo || '/'))) as destruye
    ) x
   where e.activo and e.auth_user_id is not null and public.fn_puede('/gestor-roturas')
     and (x.adm or x.pide or x.gestiona or x.destruye)
   order by e.nombre
$function$;

revoke all on function public.fn_rotura_usuarios() from public, anon;
grant execute on function public.fn_rotura_usuarios() to authenticated, service_role;
