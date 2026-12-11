-- El FOTÓGRAFO, fase 2 (Rober, 5/12/2026): busca fotos en Icecat y SUSTITUYE las fotos malas de los artículos
-- publicados en la web (las 232 del Excel de Lens). Permiso de Rober para sustituir: «adelante permiso concedido»,
-- con la condición de guardar siempre la foto antigua (la «mano» la renombrará a .anterior; fase 3).
--
-- · Tipo nuevo de fila, «sustituir»: no lleva proveedor ni referencia, sino el artículo y el FICHERO de la carpeta
--   de imágenes que hay que cambiar (p. ej. 101777.jpg o 101777/foto2.jpg).
-- · Icecat: cuenta pública y gratuita «openIcecat-live» (sin clave). Busca por EAN de fabricante: los códigos 84000…
--   son internos de GeminisWin y no sirven. Lo hace la Edge Function «fotografo» con la sesión del empleado.
-- · Una sustitución NUNCA se aprueba sola: siempre con un clic, viendo la foto vieja y la nueva.

alter table public.foto_articulo_nuevo
  add column if not exists tipo text not null default 'nuevo',
  add column if not exists fichero text,
  add column if not exists foto_actual_url text,
  add column if not exists calidad_actual text,
  add column if not exists icecat_buscado_en timestamptz;
alter table public.foto_articulo_nuevo alter column proveedor_codigo drop not null;
alter table public.foto_articulo_nuevo alter column referencia drop not null;
alter table public.foto_articulo_nuevo drop constraint if exists foto_articulo_nuevo_ref_ok;
alter table public.foto_articulo_nuevo drop constraint if exists foto_articulo_nuevo_tipo_ok;
alter table public.foto_articulo_nuevo add constraint foto_articulo_nuevo_tipo_ok check (
  (tipo = 'nuevo' and proveedor_codigo is not null and public.fn_ref_normal(referencia) is not null)
  -- Los nombres de GeminisWin llevan espacios y paréntesis («433735 (1).jpg»): se admite todo menos subir de carpeta.
  or (tipo = 'sustituir' and articulo_codigo is not null and fichero !~ '(^|/)\.\.' and fichero !~ '^[/\\]' and fichero ~ '^[^/\\]+(/[^/\\]+)?\.[A-Za-z]{3,4}$'));
drop index if exists public.foto_articulo_nuevo_prov_ref;
create unique index if not exists foto_articulo_nuevo_prov_ref on public.foto_articulo_nuevo (proveedor_codigo, ref_normal) where tipo = 'nuevo';
create unique index if not exists foto_articulo_nuevo_fichero on public.foto_articulo_nuevo (lower(fichero)) where tipo = 'sustituir';

-- Carga la lista de fotos a sustituir: [{c: código, f: fichero relativo a Imagenes, q: calidad}]. No pisa las que ya están.
create or replace function public.fn_fotografo_cargar_sustituir(p_filas jsonb)
returns int language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero, calidad_actual, descripcion, marca, foto_actual_url, origen, creado_por)
  select 'sustituir', a.codigo_interno, x.f, nullif(x.q, ''), a.descripcion, a.marca_codigo,
         case when x.f !~ '/' then a.imagen_url end, 'manual', coalesce(fn_empleado_actual(), 'Fotógrafo')
    from jsonb_to_recordset(p_filas) x(c text, f text, q text)
    join articulo a on a.codigo_interno = x.c
  on conflict (lower(fichero)) where tipo = 'sustituir' do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Lo siguiente que buscar en Icecat: filas sin foto todavía, no buscadas, con EAN de fabricante. Las de galería
-- (fichero con subcarpeta) no: Icecat da una foto principal y no sabríamos cuál de la galería es.
create or replace function public.fn_fotografo_para_icecat(p_limite int default 10)
returns table (id bigint, eans text[], marca text, descripcion text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select f.id,
         case when f.tipo = 'nuevo' then array_remove(array[f.ean], null)
              else (select array_agg(distinct e) from (
                      select a.codigo_barras_principal e from articulo a where a.codigo_interno = f.articulo_codigo
                      union select b.codigo_barras from articulo_codigo_barras b where b.articulo_codigo = f.articulo_codigo) z
                    where e ~ '^\d{12,14}$' and e !~ '^84000') end,
         f.marca, f.descripcion
    from foto_articulo_nuevo f
   where (auth.uid() is null or fn_puede('/gestor-pedidos-proveedor'))
     and f.estado = 'sin_foto' and f.foto_ruta is null and f.icecat_buscado_en is null
     and (f.tipo = 'nuevo' or f.fichero !~ '/')
   order by f.id
   limit least(greatest(coalesce(p_limite, 10), 1), 25)
$$;

-- Apunta que ya se buscó en Icecat (haya salido o no) y por qué no hay foto, si no la hay.
create or replace function public.fn_fotografo_buscado(p_id bigint, p_aviso text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  update foto_articulo_nuevo set icecat_buscado_en = now(), aviso = coalesce(left(p_aviso, 300), aviso), actualizado_en = now()
   where id = p_id;
end $$;

-- fn_fotografo_foto: una sustitución nunca se aprueba sola; el aviso de la revisión queda a la vista.
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null,
  p_ancho int default null, p_alto int default null, p_revision jsonb default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_auto boolean; v_tipo text;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  select tipo into v_tipo from foto_articulo_nuevo where id = p_id;
  v_auto := v_tipo = 'nuevo' and auth.uid() is null and p_fuente in ('icecat', 'corenet') and coalesce((p_revision ->> 'ok')::boolean, false);
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    aviso = case when coalesce((p_revision ->> 'ok')::boolean, true) then null else left(p_revision ->> 'motivo', 300) end,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || ')' end,
    aprobada_en = case when v_auto then now() end,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $$;

revoke all on function public.fn_fotografo_cargar_sustituir(jsonb) from public, anon;
revoke all on function public.fn_fotografo_para_icecat(int) from public, anon;
revoke all on function public.fn_fotografo_buscado(bigint, text) from public, anon;
grant execute on function public.fn_fotografo_cargar_sustituir(jsonb) to authenticated, service_role;
grant execute on function public.fn_fotografo_para_icecat(int) to authenticated, service_role;
grant execute on function public.fn_fotografo_buscado(bigint, text) to authenticated, service_role;

-- Ficha del agente: buscar y revisar ya funcionan (Icecat, con revisión de marca); escribir en la carpeta, todavía no.
update public.agente_funcion set activa = true where agente = 'fotografo' and clave in ('buscar', 'revisar');
update public.agente_funcion set texto = 'Busco la foto en Icecat por el código de barras del fabricante (el catálogo gratuito: Canon, Epson, Brother, Kensington, Dymo…). Si no está, os dejo los enlaces de Lens y Google Imágenes.'
 where agente = 'fotografo' and clave = 'buscar';
update public.agente_funcion set texto = 'Reviso cada foto: que la marca de Icecat sea la del artículo y que mida al menos 600 px. Las fotos nuevas de Icecat que pasan la revisión las apruebo yo; las que sustituyen una foto que ya está en la web, siempre con vuestro clic, viendo la vieja y la nueva.'
 where agente = 'fotografo' and clave = 'revisar';
update public.agente set ultimo_error = null, actualizado_en = now() where codigo = 'fotografo';
