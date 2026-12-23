-- Enviar el pedido al proveedor desde el ERP, con la dirección que escribe la persona (Rober, 23/12/2026: «debería abrirse
-- un cuadro para poner la dirección, igual que las reclamaciones»). Antes solo se dejaba un borrador en compras@, sin
-- destinatario si el proveedor no estaba repasado, y parecía que se había enviado.
-- Mismo camino que las reclamaciones de roturas: cola correo_pendiente, buzón de compras, PDF adjunto desde Storage.
alter table public.pedido_proveedor_correo drop constraint if exists pedido_proveedor_correo_tipo_check;
alter table public.pedido_proveedor_correo add constraint pedido_proveedor_correo_tipo_check check (tipo in ('borrador', 'enviado'));
alter table public.pedido_proveedor_correo add column if not exists para text, add column if not exists correo_id bigint;

create or replace function public.fn_compras_pedido_enviar_correo(p_tienda text, p_numero bigint, p_para text, p_asunto text, p_cuerpo text, p_archivo text, p_nombre_pdf text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_para text := regexp_replace(coalesce(p_para, ''), '\s', '', 'g');
  v_asunto text := nullif(btrim(p_asunto), '');
  v_cuerpo text := nullif(btrim(p_cuerpo), '');
  v_archivo text := btrim(coalesce(p_archivo, ''));
  v_nombre text := left(regexp_replace(coalesce(nullif(btrim(p_nombre_pdf), ''), 'Pedido ' || p_numero || '.pdf'), '[\\/:*?"<>|]', '-', 'g'), 120);
  v_lineas integer; v_correo bigint; v_html text; v_firma text; d text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión en el ERP.' using errcode = '42501'; end if;
  if not (public.fn_puede('/pedidos-proveedor') or public.fn_puede('/gestor-pedidos-proveedor')) then
    raise exception 'No tienes permiso de pedidos a proveedores.' using errcode = '42501';
  end if;
  if not exists (select 1 from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero) then
    raise exception 'No existe el pedido %-%.', p_tienda, p_numero using errcode = '22023';
  end if;
  if v_para = '' then raise exception 'Falta el correo del proveedor: escríbelo en «Para».' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '[;,]') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if v_asunto is null or v_cuerpo is null then raise exception 'Falta el asunto o el texto del correo.' using errcode = '22023'; end if;
  if v_archivo not like 'pedidos/' || p_tienda || '-' || p_numero || '/%' or v_archivo like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'correo_proveedores' and o.name = v_archivo) then
    raise exception 'No se encuentra el PDF del pedido: vuelve a intentarlo.' using errcode = '22023';
  end if;

  begin v_firma := coalesce(public.fn_firma_correo_html(public.fn_empleado_actual()), ''); exception when others then v_firma := ''; end;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(v_cuerpo, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>' || v_firma;
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v_para, left(v_asunto, 200), v_html, 'pedido_proveedor', 'compras',
          jsonb_build_array(jsonb_build_object('bucket', 'correo_proveedores', 'ruta', v_archivo, 'nombre', v_nombre)))
  returning id into v_correo;

  select count(*) into v_lineas from pedido_proveedor_linea where tienda_terminal_codigo = p_tienda and numero = p_numero;
  insert into pedido_proveedor_correo (tienda_terminal_codigo, numero, tipo, archivo, asunto, lineas, creado_por, para, correo_id)
  values (p_tienda, p_numero, 'enviado', v_archivo, left(v_asunto, 250), v_lineas, auth.uid(), v_para, v_correo);
  return jsonb_build_object('correo_id', v_correo, 'para', v_para);
end $function$;
revoke all on function public.fn_compras_pedido_enviar_correo(text, bigint, text, text, text, text, text) from public, anon;
grant execute on function public.fn_compras_pedido_enviar_correo(text, bigint, text, text, text, text, text) to authenticated;

-- ¿Ha salido ya? (para decirlo en pantalla sin dar acceso a la cola entera). Cuando ya salió, lo apunta en el pedido.
create or replace function public.fn_compras_pedido_correo_estado(p_correo bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare r jsonb; v_cuando timestamptz;
begin
  if not (public.fn_puede('/pedidos-proveedor') or public.fn_puede('/gestor-pedidos-proveedor')) then return null; end if;
  select jsonb_build_object('enviado_en', c.enviado_en, 'error', c.error, 'intentos', c.intentos), c.enviado_en into r, v_cuando
    from correo_pendiente c where c.id = p_correo and c.origen = 'pedido_proveedor';
  if v_cuando is not null then
    update pedido_proveedor_correo set enviado_en = v_cuando where correo_id = p_correo and enviado_en is null;
  end if;
  return r;
end $function$;
revoke all on function public.fn_compras_pedido_correo_estado(bigint) from public, anon;
grant execute on function public.fn_compras_pedido_correo_estado(bigint) to authenticated;

-- Si el correo sale más tarde (por el programador de la cola), se apunta igual en el pedido.
create or replace function public.fn_trg_pedido_correo_enviado() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  update pedido_proveedor_correo set enviado_en = new.enviado_en where correo_id = new.id and enviado_en is null;
  return new;
end $function$;
revoke all on function public.fn_trg_pedido_correo_enviado() from public, anon, authenticated;
drop trigger if exists trg_pedido_correo_enviado on public.correo_pendiente;
create trigger trg_pedido_correo_enviado after update of enviado_en on public.correo_pendiente
for each row when (new.origen = 'pedido_proveedor' and new.enviado_en is not null and old.enviado_en is null)
execute function public.fn_trg_pedido_correo_enviado();
