-- Rober, 19/12/2026: circuito de la propuesta en dos pasos.
--   1) «Pasar precios y cantidades al pedido del ERP» (fn_compras_propuesta_aceptar): la propuesta sigue en la lista.
--   2) «Aceptar la propuesta al proveedor y mandar a Gemma»: correo de aceptación al proveedor (buzón de compras) y,
--      una vez enviado, se pregunta si se manda el pedido a Gemma. Aquí es cuando la propuesta sale de la lista.
alter table public.correo_proveedor_documento
  add column if not exists aceptada_proveedor_en timestamptz,
  add column if not exists aceptada_proveedor_por text,
  add column if not exists aceptacion_correo bigint;

-- Paso 1: ya no marca el documento como revisado (se retoca la función que existe y se comprueba que el cambio entra).
do $mig$
declare
  v_def text := pg_get_functiondef('public.fn_compras_propuesta_aceptar(bigint)'::regprocedure);
  v_a text := E'ajustes_aplicados_en = coalesce(ajustes_aplicados_en, now()), estado = ''revisado''\n';
begin
  if strpos(v_def, v_a) = 0 then raise exception 'fn_compras_propuesta_aceptar no es la versión esperada: no se toca.'; end if;
  execute replace(v_def, v_a, E'ajustes_aplicados_en = coalesce(ajustes_aplicados_en, now())\n');
end
$mig$;

-- Paso 2: aceptación al proveedor. Con p_sin_correo = true solo se apunta (ya se le ha dicho por otro medio).
create or replace function public.fn_correo_propuesta_aceptar_proveedor(p_documento bigint, p_para text, p_asunto text, p_texto text, p_sin_correo boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v correo_proveedor_documento; v_para text := btrim(coalesce(p_para, '')); d text; v_html text; v_correo bigint;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  select * into v from correo_proveedor_documento where id = p_documento for update;
  if v.id is null or v.tipo not in ('propuesta', 'albaran', 'factura') then raise exception 'No existe ese documento.'; end if;
  if v.pedido_origen is distinct from 'ERP' or v.propuesta_aplicada_en is null then
    raise exception 'Primero pasa los precios y cantidades de la propuesta al pedido del ERP.';
  end if;
  if v.aceptada_proveedor_en is not null then raise exception 'Esta propuesta ya se le aceptó al proveedor.'; end if;
  if not coalesce(p_sin_correo, false) then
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
  end if;
  update correo_proveedor_documento
     set aceptada_proveedor_en = now(), aceptada_proveedor_por = fn_empleado_actual()::text, aceptacion_correo = v_correo, estado = 'revisado'
   where id = p_documento;
  return jsonb_build_object('ok', true, 'correo_id', v_correo, 'tienda', v.pedido_tienda, 'numero', v.pedido_numero);
end $function$;
revoke all on function public.fn_correo_propuesta_aceptar_proveedor(bigint, text, text, text, boolean) from public, anon;
grant execute on function public.fn_correo_propuesta_aceptar_proveedor(bigint, text, text, text, boolean) to authenticated;
