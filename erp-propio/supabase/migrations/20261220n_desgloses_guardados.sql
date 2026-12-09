-- PENDIENTE DE APLICAR (9/12/2026): falta también que Expositores.tsx suba el fichero y llame a fn_correo_desglose_subir.
-- Desgloses de expositores guardados SIEMPRE (Rober, 09/12/2026: «todo expositor que se suba al ERP debe quedar ahí
-- guardado; los que descargue E-milio también»). El fichero original (Excel, PDF o foto) que se sube en Gestor 2.0 →
-- Expositores se guarda en el bucket correo_proveedores/desgloses/ y se apunta en correo_proveedor_documento como
-- tipo «desglose» (buzón «subida a mano»). Así lo copia el programa del PC (copiar_correo.py) a la carpeta
-- «DESGLOSES EXPOSITORES» de la red, igual que los que coge E-milio del correo.

-- Fotos además de PDF/Excel (la IA lee desgloses de fotos).
update storage.buckets set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroEnabled.12',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
  'text/plain',
  'application/octet-stream',
  'image/jpeg',
  'image/png',
  'image/webp'
] where id = 'correo_proveedores';

do $$
begin
  if not exists (select 1 from pg_policy where polname = 'correo_proveedores_sube_desglose' and polrelid = 'storage.objects'::regclass) then
    create policy correo_proveedores_sube_desglose on storage.objects for insert to authenticated
      with check (bucket_id = 'correo_proveedores' and (storage.foldername(name))[1] = 'desgloses'
                  and (select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
end $$;

create or replace function public.fn_correo_desglose_subir(p_archivo text, p_nombre text, p_proveedor text, p_tamano integer default null)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_id bigint;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos.' using errcode = '42501';
  end if;
  if p_archivo is null or split_part(p_archivo, '/', 1) <> 'desgloses' then
    raise exception 'El fichero tiene que estar en desgloses/.';
  end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No encuentro el proveedor %.', p_proveedor; end if;
  insert into correo_proveedor_documento (buzon, mensaje_id, adjunto_nombre, recibido_en, remitente, remitente_nombre, asunto,
                                          archivo, tamano, proveedor_codigo, proveedor_por, tipo, estado)
  values ('subida a mano', 'manual-' || p_archivo, left(p_nombre, 200), now(), null, fn_empleado_actual()::text,
          'Desglose de expositor subido a mano', p_archivo, p_tamano, p_proveedor, 'manual', 'desglose', 'revisado')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.fn_correo_desglose_subir(text, text, text, integer) from public, anon;
grant execute on function public.fn_correo_desglose_subir(text, text, text, integer) to authenticated;
