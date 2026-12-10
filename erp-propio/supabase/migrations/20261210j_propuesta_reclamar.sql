-- 10/12/2026 (Rober): la decisión de las propuestas que coge E-milio del correo pasa a «Propuestas de proveedor»: ahí salen
-- las diferencias y ahí mismo se acepta el pedido o se reclama al proveedor. Esta función manda la reclamación (cola de
-- correo de siempre, buzón de compras) y deja anotado en el documento cuándo y quién reclamó.

alter table public.correo_proveedor_documento
  add column if not exists reclamada_en timestamptz,
  add column if not exists reclamada_por text,
  add column if not exists reclamacion_correo bigint;

create or replace function public.fn_correo_propuesta_reclamar(p_documento bigint, p_para text, p_asunto text, p_texto text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v correo_proveedor_documento; v_para text := btrim(coalesce(p_para, '')); d text; v_html text; v_correo bigint;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  select * into v from correo_proveedor_documento where id = p_documento for update;
  if v.id is null or v.tipo <> 'propuesta' then raise exception 'No existe esa propuesta.'; end if;
  if v.propuesta_aplicada_en is not null then raise exception 'Este pedido ya está aceptado: no se puede reclamar desde aquí.'; end if;
  if v_para = '' then raise exception 'Falta el correo del proveedor.' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '\s*[;,]\s*') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if nullif(btrim(p_asunto), '') is null or nullif(btrim(p_texto), '') is null then
    raise exception 'Falta el asunto o el texto del correo.' using errcode = '22023';
  end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(p_texto, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>';
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon)
  values (v_para, left(btrim(p_asunto), 200), v_html, 'correo_propuesta', 'compras')
  returning id into v_correo;
  update correo_proveedor_documento
     set reclamada_en = now(), reclamada_por = fn_empleado_actual()::text, reclamacion_correo = v_correo
   where id = p_documento;
  return jsonb_build_object('ok', true, 'correo_id', v_correo);
end $$;

revoke all on function public.fn_correo_propuesta_reclamar(bigint, text, text, text) from public, anon;
grant execute on function public.fn_correo_propuesta_reclamar(bigint, text, text, text) to authenticated;
