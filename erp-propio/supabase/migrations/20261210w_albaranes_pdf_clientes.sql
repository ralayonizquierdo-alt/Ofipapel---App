-- Albaranes en PDF a clientes (Rober, 10/12/2026; notas 434/436 de Cowork). Caso: facturación mensual de copias, los
-- clientes que quedan con albarán sin factura (Revyrod). Antes se escaneaban.
-- · Se suben los PDF que saca GeminisWin (pestaña «Albaranes a clientes» del Gestor 2.0), se elige el cliente y su correo
--   y queda «por confirmar». Solo al pulsar «Enviar» sale el correo, desde compras@, con todos los PDF en un solo correo
--   (correo-enviar admite hasta 18 MB desde el 10/12/2026).
-- · El correo bueno es el de la AGENDA de la ficha de GeminisWin, que aún no está en el ERP: se escribe la primera vez y
--   se recuerda por cliente (albaran_pdf_destino).
-- · Bucket privado albaranes_pdf: sube y lee solo quien tiene el Gestor 2.0; la función de correo lo lee con la clave de servicio.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('albaranes_pdf', 'albaranes_pdf', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

create table if not exists public.albaran_pdf_envio (
  id bigint generated always as identity primary key,
  cliente_codigo text not null,
  cliente_nombre text,
  para text not null,
  asunto text not null,
  texto text not null,
  archivos jsonb not null default '[]'::jsonb,   -- [{ ruta, nombre, bytes }] en el bucket albaranes_pdf
  estado text not null default 'por_confirmar' check (estado in ('por_confirmar', 'enviado', 'cancelado')),
  correo_id bigint,
  creado_por text default public.fn_empleado_actual()::text,
  creado_en timestamptz not null default now(),
  enviado_por text,
  enviado_en timestamptz
);

create table if not exists public.albaran_pdf_destino (
  cliente_codigo text primary key,
  para text not null,
  actualizado_en timestamptz not null default now()
);

alter table public.albaran_pdf_envio enable row level security;
alter table public.albaran_pdf_destino enable row level security;

do $$
begin
  if not exists (select 1 from pg_policy where polname = 'albaran_pdf_envio_lee') then
    create policy albaran_pdf_envio_lee on public.albaran_pdf_envio for select to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'albaran_pdf_destino_lee') then
    create policy albaran_pdf_destino_lee on public.albaran_pdf_destino for select to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_albaran_pdf_envio') then
    create trigger trg_auditoria_albaran_pdf_envio after insert or update or delete on public.albaran_pdf_envio
      for each row execute function public.fn_auditoria_trigger();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_albaran_pdf_destino') then
    create trigger trg_auditoria_albaran_pdf_destino after insert or update or delete on public.albaran_pdf_destino
      for each row execute function public.fn_auditoria_trigger();
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'albaranes_pdf_sube') then
    create policy albaranes_pdf_sube on storage.objects for insert to authenticated
      with check (bucket_id = 'albaranes_pdf' and (select fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'albaranes_pdf_lee') then
    create policy albaranes_pdf_lee on storage.objects for select to authenticated
      using (bucket_id = 'albaranes_pdf' and (select fn_puede('/gestor-pedidos-proveedor')));
  end if;
end $$;

revoke all on public.albaran_pdf_envio, public.albaran_pdf_destino from anon;

-- Deja el envío «por confirmar» (los PDF ya subidos al bucket). No manda nada.
create or replace function public.fn_albaran_pdf_preparar(p_cliente text, p_para text, p_asunto text, p_texto text, p_archivos jsonb)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_para text := btrim(coalesce(p_para, '')); d text; v_nombre text; v_id bigint; v_total numeric;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos 2.0. Pídelo a un administrador.' using errcode = '42501';
  end if;
  select nombre into v_nombre from cliente where codigo = p_cliente;
  if not found then raise exception 'No existe el cliente %.', p_cliente using errcode = '22023'; end if;
  if v_para = '' then raise exception 'Falta el correo del cliente.' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '\s*[;,]\s*') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if jsonb_typeof(p_archivos) <> 'array' or jsonb_array_length(p_archivos) = 0 then
    raise exception 'No hay ningún PDF.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_archivos) a where coalesce(a->>'ruta', '') = '') then
    raise exception 'Hay un PDF sin subir.' using errcode = '22023';
  end if;
  select sum(coalesce((a->>'bytes')::numeric, 0)) into v_total from jsonb_array_elements(p_archivos) a;
  if v_total > 18 * 1024 * 1024 then raise exception 'Los PDF pesan más de 18 MB: repártelos en dos envíos.' using errcode = '22023'; end if;
  insert into albaran_pdf_envio (cliente_codigo, cliente_nombre, para, asunto, texto, archivos)
  values (p_cliente, v_nombre, v_para, left(coalesce(nullif(btrim(p_asunto), ''), 'Albaranes ' || coalesce(v_nombre, p_cliente)), 200),
          coalesce(nullif(btrim(p_texto), ''), 'Buenos días: les adjuntamos los albaranes. Un saludo.'), p_archivos)
  returning id into v_id;
  return v_id;
end $$;

-- Enviar (la confirmación de Rober): un solo correo con todos los PDF, desde compras@, y recuerda el correo del cliente.
create or replace function public.fn_albaran_pdf_enviar(p_id bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v albaran_pdf_envio; v_html text; v_correo bigint;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos 2.0. Pídelo a un administrador.' using errcode = '42501';
  end if;
  select * into v from albaran_pdf_envio where id = p_id for update;
  if v.id is null then raise exception 'No existe ese envío.'; end if;
  if v.estado <> 'por_confirmar' then raise exception 'Este envío ya está %.', replace(v.estado, '_', ' '); end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(v.texto, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>';
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v.para, v.asunto, v_html, 'albaran_pdf', 'compras',
          (select jsonb_agg(jsonb_build_object('bucket', 'albaranes_pdf', 'ruta', a->>'ruta', 'nombre', a->>'nombre')) from jsonb_array_elements(v.archivos) a))
  returning id into v_correo;
  update albaran_pdf_envio set estado = 'enviado', correo_id = v_correo, enviado_por = fn_empleado_actual()::text, enviado_en = now() where id = p_id;
  insert into albaran_pdf_destino (cliente_codigo, para) values (v.cliente_codigo, v.para)
  on conflict (cliente_codigo) do update set para = excluded.para, actualizado_en = now();
  return jsonb_build_object('ok', true, 'correo_id', v_correo);
end $$;

create or replace function public.fn_albaran_pdf_cancelar(p_id bigint)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos 2.0. Pídelo a un administrador.' using errcode = '42501';
  end if;
  update albaran_pdf_envio set estado = 'cancelado' where id = p_id and estado = 'por_confirmar';
  if not found then raise exception 'Ese envío ya no está por confirmar.'; end if;
end $$;

revoke all on function public.fn_albaran_pdf_preparar(text, text, text, text, jsonb) from public, anon;
revoke all on function public.fn_albaran_pdf_enviar(bigint) from public, anon;
revoke all on function public.fn_albaran_pdf_cancelar(bigint) from public, anon;
grant execute on function public.fn_albaran_pdf_preparar(text, text, text, text, jsonb) to authenticated;
grant execute on function public.fn_albaran_pdf_enviar(bigint) to authenticated;
grant execute on function public.fn_albaran_pdf_cancelar(bigint) to authenticated;

-- La lista con el estado de cada correo (correo_pendiente solo la leen los administradores).
create or replace function public.fn_albaran_pdf_lista()
returns table(id bigint, cliente_codigo text, cliente_nombre text, para text, asunto text, archivos jsonb, estado text,
              creado_en timestamptz, enviado_en timestamptz, correo_id bigint, correo_enviado_en timestamptz, correo_error text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos 2.0. Pídelo a un administrador.' using errcode = '42501';
  end if;
  return query
  select e.id, e.cliente_codigo, e.cliente_nombre, e.para, e.asunto, e.archivos, e.estado, e.creado_en, e.enviado_en, e.correo_id,
         c.enviado_en, c.error
    from albaran_pdf_envio e left join correo_pendiente c on c.id = e.correo_id
   order by e.id desc limit 30;
end $$;
revoke all on function public.fn_albaran_pdf_lista() from public, anon;
grant execute on function public.fn_albaran_pdf_lista() to authenticated;
