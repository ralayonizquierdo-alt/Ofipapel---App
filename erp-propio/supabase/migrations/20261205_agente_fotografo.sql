-- El FOTÓGRAFO, fase 1 (Rober, 5/12/2026): agente nuevo y especializado que busca la foto de los artículos NUEVOS y la
-- deja en la carpeta de imágenes del servidor como <código>.jpg. Diseño completo: erp-propio/docs/AGENTE_FOTOGRAFO.md.
--
-- Fase 1 (esta migración): el alta del agente, la tabla de fotos de artículos nuevos, el bucket privado para las fotos
-- candidatas, las funciones para añadir, aprobar y descartar, y el emparejamiento con el código cuando GeminisWin crea el
-- artículo (por proveedor + referencia del proveedor, y por EAN cuando lo hay). Sin código de artículo no hay foto en la
-- carpeta: GeminisWin la busca por el código.
--
-- NO hace todavía: buscar en Icecat ni revisar con IA (fase 2) ni escribir en la carpeta del servidor (fase 3, la «mano»
-- en el PC de Mónica). Nunca escribe en tablas ni carpetas de GeminisWin.

-- 1. El agente --------------------------------------------------------------------------------------------------------
insert into public.agente (codigo, nombre, que_hace, funcion, cada, permiso, ordenes, activo, ultimo_error, intro)
values ('fotografo', 'Fotógrafo',
        'El Fotógrafo busca la foto de los artículos nuevos de las compras, la revisa y, cuando GeminisWin da el código del '
        || 'artículo, la deja en la carpeta de imágenes del servidor como <código>.jpg. Solo artículos nuevos y sin foto: '
        || 'nunca cambia ni borra una foto que ya existe, ni escribe en GeminisWin.',
        'fotografo', 'cuando hay artículos nuevos', '/gestor-pedidos-proveedor',
        array['pausar', 'reanudar'], true,
        'Sin claves de Icecat todavía: de momento las fotos se suben a mano en «Fotos de artículos nuevos».',
        '¡Hola! Soy el Fotógrafo de Ofipapel. Busco la foto de cada artículo nuevo para que salga en GeminisWin y en las webs sin que nadie tenga que buscarla.')
on conflict (codigo) do update set nombre = excluded.nombre, que_hace = excluded.que_hace, intro = excluded.intro;

insert into public.agente_funcion (agente, orden, clave, texto)
select 'fotografo', o, c, t from (values
  (1, 'buscar', 'Cuando una compra trae artículos nuevos, busco su foto con el EAN, el proveedor, la referencia y el nombre: primero en Icecat y, si no está, en las webs de fabricantes y distribuidores (nunca en la competencia).'),
  (2, 'revisar', 'Reviso cada foto: que sea el mismo producto (marca, modelo y color), que tenga al menos 600 px y fondo blanco. Las de Icecat que pasan la revisión las apruebo yo; las demás os las dejo para aprobar con un clic.'),
  (3, 'emparejar', 'Cuando GeminisWin crea el artículo, lo reconozco solo por el proveedor y su referencia (o por el EAN) y le pongo la foto que tenía guardada. Si dudo entre dos, os pregunto.'),
  (4, 'escribir', 'Dejo la foto en la carpeta de imágenes del servidor como <código>.jpg, ya encuadrada, para que la vean GeminisWin, la web actual y la web nueva. Si ya hay una foto con ese nombre, no la piso y os aviso.'),
  (5, null, 'Lo dejo todo en el Gestor de Pedidos 2.0 → «Fotos de artículos nuevos». Guardo de dónde salió cada foto y quién la aprobó.')
) v(o, c, t)
where not exists (select 1 from public.agente_funcion f where f.agente = 'fotografo');
-- Buscar y revisar (fase 2) y escribir en la carpeta (fase 3) todavía no están: salen «No activa» en la ficha.
update public.agente_funcion set activa = false where agente = 'fotografo' and clave in ('buscar', 'revisar', 'escribir');

-- 2. La tabla ---------------------------------------------------------------------------------------------------------
-- Una fila por artículo nuevo (proveedor + referencia del proveedor). Estados:
--   sin_foto   todavía no hay foto candidata
--   revisar    hay una foto candidata esperando un clic
--   aprobada   foto aprobada, esperando a que GeminisWin dé el código
--   emparejada ya tiene código; esperando a que la «mano» la escriba en la carpeta (fase 3)
--   escrita    ya está en la carpeta del servidor
--   descartada no se quiere foto para este artículo (o se apartó)
--   ya_tenia   al crearse en GeminisWin el artículo ya tenía foto: no se toca
create table if not exists public.foto_articulo_nuevo (
  id               bigint generated always as identity primary key,
  proveedor_codigo text not null,
  referencia       text not null,
  ref_normal       text generated always as (public.fn_ref_normal(referencia)) stored,
  ean              text,
  descripcion      text,
  marca            text,
  origen           text not null default 'manual' check (origen in ('manual', 'compra', 'expositor')),
  estado           text not null default 'sin_foto'
                   check (estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'escrita', 'descartada', 'ya_tenia')),
  foto_ruta        text,            -- objeto del bucket privado «fotografo»
  foto_fuente      text check (foto_fuente in ('icecat', 'corenet', 'buscador', 'manual')),
  foto_origen_url  text,            -- de dónde salió (por los derechos de la foto)
  foto_ancho       int,
  foto_alto        int,
  revision         jsonb,           -- veredicto de la revisión con IA (fase 2)
  aprobada_por     text,
  aprobada_en      timestamptz,
  articulo_codigo  text,
  emparejada_como  text check (emparejada_como in ('referencia', 'ean', 'a_mano')),
  emparejada_en    timestamptz,
  escrita_en       timestamptz,
  aviso            text,
  creado_por       text,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  constraint foto_articulo_nuevo_ref_ok check (public.fn_ref_normal(referencia) is not null)
);
create unique index if not exists foto_articulo_nuevo_prov_ref on public.foto_articulo_nuevo (proveedor_codigo, ref_normal);
create index if not exists foto_articulo_nuevo_estado on public.foto_articulo_nuevo (estado);

alter table public.foto_articulo_nuevo enable row level security;
revoke all on public.foto_articulo_nuevo from anon;
revoke insert, update, delete on public.foto_articulo_nuevo from authenticated;
drop policy if exists foto_articulo_nuevo_lee on public.foto_articulo_nuevo;
create policy foto_articulo_nuevo_lee on public.foto_articulo_nuevo for select to authenticated
  using ((select public.fn_puede('/gestor-pedidos-proveedor')));

drop trigger if exists trg_auditoria_foto_articulo_nuevo on public.foto_articulo_nuevo;
create trigger trg_auditoria_foto_articulo_nuevo after insert or update or delete on public.foto_articulo_nuevo
  for each row execute function public.fn_auditoria_trigger();

-- 3. Bucket privado de fotos candidatas --------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotografo', 'fotografo', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists fotografo_lee on storage.objects;
create policy fotografo_lee on storage.objects for select to authenticated
  using (bucket_id = 'fotografo' and (select public.fn_puede('/gestor-pedidos-proveedor')));
drop policy if exists fotografo_sube on storage.objects;
create policy fotografo_sube on storage.objects for insert to authenticated
  with check (bucket_id = 'fotografo' and (select public.fn_puede('/gestor-pedidos-proveedor'))
              and name ~ '^[0-9]+/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$');

-- 4. Funciones --------------------------------------------------------------------------------------------------------
-- Añade (o actualiza) un artículo nuevo de una compra. Si el artículo ya existe en GeminisWin con foto, no se añade.
create or replace function public.fn_fotografo_anadir(p_proveedor text, p_referencia text, p_ean text default null,
  p_descripcion text default null, p_marca text default null, p_origen text default 'manual')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint; v_art text; v_foto text;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if nullif(trim(p_proveedor), '') is null then raise exception 'Falta el proveedor.'; end if;
  if fn_ref_normal(p_referencia) is null then raise exception 'Falta la referencia del proveedor.'; end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;

  v_art := fn_fotografo_buscar_articulo(p_proveedor, p_referencia, p_ean) ->> 'codigo';
  if v_art is not null then
    select imagen_url into v_foto from articulo where codigo_interno = v_art;
    if v_foto is not null then
      return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_foto', 'articulo', v_art);
    end if;
  end if;

  insert into foto_articulo_nuevo (proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
  values (p_proveedor, trim(p_referencia), nullif(regexp_replace(coalesce(p_ean, ''), '\D', '', 'g'), ''),
          nullif(trim(p_descripcion), ''), nullif(trim(p_marca), ''), coalesce(p_origen, 'manual'), coalesce(fn_empleado_actual(), 'Fotógrafo'))
  on conflict (proveedor_codigo, ref_normal) do update set
    ean = coalesce(excluded.ean, foto_articulo_nuevo.ean),
    descripcion = coalesce(excluded.descripcion, foto_articulo_nuevo.descripcion),
    marca = coalesce(excluded.marca, foto_articulo_nuevo.marca),
    actualizado_en = now()
  returning id into v_id;
  perform fn_fotografo_emparejar(v_id);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Busca el artículo de GeminisWin por proveedor (y sus fichas hermanas) + referencia; si no, por EAN. Devuelve el código
-- solo si es UNO; si hay varios, los devuelve para decidir a mano.
create or replace function public.fn_fotografo_buscar_articulo(p_proveedor text, p_referencia text, p_ean text)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  por_ref as (
    select ap.articulo_codigo c from articulo_proveedor ap
     where ap.proveedor_codigo in (select codigo from provs) and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(p_referencia)
    union
    select a.codigo_interno from articulo a
     where a.proveedor_habitual_codigo in (select codigo from provs) and fn_ref_normal(a.codigo_compra_habitual) = fn_ref_normal(p_referencia)),
  por_ean as (
    select b.articulo_codigo c from articulo_codigo_barras b where nullif(p_ean, '') is not null and b.codigo_barras = p_ean
    union
    select a.codigo_interno from articulo a where nullif(p_ean, '') is not null and a.codigo_barras_principal = p_ean),
  r as (select array_agg(distinct c) cs from por_ref),
  e as (select array_agg(distinct c) cs from por_ean)
  select case
    when cardinality(r.cs) = 1 then jsonb_build_object('codigo', r.cs[1], 'como', 'referencia')
    when cardinality(r.cs) > 1 then jsonb_build_object('varios', to_jsonb(r.cs), 'como', 'referencia')
    when cardinality(e.cs) = 1 then jsonb_build_object('codigo', e.cs[1], 'como', 'ean')
    when cardinality(e.cs) > 1 then jsonb_build_object('varios', to_jsonb(e.cs), 'como', 'ean')
    else '{}'::jsonb end
  from r, e
$$;
revoke all on function public.fn_fotografo_buscar_articulo(text, text, text) from public, anon, authenticated;  -- solo la usan las funciones de abajo

-- Empareja con su código de GeminisWin las filas que aún no lo tienen (o solo la fila p_id). Lo llama el cron cada
-- 10 minutos, después de que el espejo traiga los artículos nuevos.
create or replace function public.fn_fotografo_emparejar(p_id bigint default null)
returns int language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare f record; b jsonb; v_foto text; n int := 0;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  for f in select * from foto_articulo_nuevo
            where articulo_codigo is null and estado in ('sin_foto', 'revisar', 'aprobada') and (p_id is null or id = p_id)
  loop
    b := fn_fotografo_buscar_articulo(f.proveedor_codigo, f.referencia, f.ean);
    if b ? 'varios' then
      update foto_articulo_nuevo set aviso = 'Hay varios artículos con esta referencia: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(b -> 'varios') x) || '. Elige el bueno.',
             actualizado_en = now()
       where id = f.id and aviso is distinct from 'Hay varios artículos con esta referencia: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(b -> 'varios') x) || '. Elige el bueno.';
      continue;
    end if;
    continue when b ->> 'codigo' is null;
    select imagen_url into v_foto from articulo where codigo_interno = b ->> 'codigo';
    update foto_articulo_nuevo set
      articulo_codigo = b ->> 'codigo', emparejada_como = b ->> 'como', emparejada_en = now(), aviso = null,
      estado = case when v_foto is not null then 'ya_tenia' when estado = 'aprobada' then 'emparejada' else estado end,
      actualizado_en = now()
     where id = f.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Guarda la foto candidata (subida a mano, o la que encuentre el agente en la fase 2).
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null,
  p_ancho int default null, p_alto int default null, p_revision jsonb default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_auto boolean;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  -- Se aprueba sola solo si la pone el agente (sin usuario), viene de Icecat o Corenet y pasa la revisión con IA.
  v_auto := auth.uid() is null and p_fuente in ('icecat', 'corenet') and coalesce((p_revision ->> 'ok')::boolean, false);
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || ')' end,
    aprobada_en = case when v_auto then now() end,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $$;

-- Aprobar, descartar, volver a abrir, o elegir a mano el código de artículo.
create or replace function public.fn_fotografo_decidir(p_id bigint, p_accion text, p_articulo text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare f foto_articulo_nuevo;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  select * into f from foto_articulo_nuevo where id = p_id for update;
  if not found then raise exception 'No existe.'; end if;
  if f.estado in ('escrita', 'ya_tenia') then raise exception 'Esta foto ya no se puede cambiar.'; end if;
  if p_accion = 'aprobar' then
    if f.foto_ruta is null then raise exception 'Primero sube una foto.'; end if;
    update foto_articulo_nuevo set estado = case when articulo_codigo is null then 'aprobada' else 'emparejada' end,
      aprobada_por = coalesce(fn_empleado_actual(), 'Fotógrafo'), aprobada_en = now(), actualizado_en = now() where id = p_id;
  elsif p_accion = 'descartar' then
    update foto_articulo_nuevo set estado = 'descartada', actualizado_en = now() where id = p_id;
  elsif p_accion = 'reabrir' then
    update foto_articulo_nuevo set estado = case when foto_ruta is null then 'sin_foto' else 'revisar' end,
      aprobada_por = null, aprobada_en = null, actualizado_en = now() where id = p_id;
  elsif p_accion = 'articulo' then
    if not exists (select 1 from articulo where codigo_interno = p_articulo) then raise exception 'No existe el artículo %.', p_articulo; end if;
    if exists (select 1 from articulo where codigo_interno = p_articulo and imagen_url is not null) then
      raise exception 'El artículo % ya tiene foto: el Fotógrafo no la cambia.', p_articulo;
    end if;
    update foto_articulo_nuevo set articulo_codigo = p_articulo, emparejada_como = 'a_mano', emparejada_en = now(), aviso = null,
      estado = case when estado = 'aprobada' then 'emparejada' else estado end, actualizado_en = now() where id = p_id;
  else
    raise exception 'Acción no válida.';
  end if;
end $$;

revoke all on function public.fn_fotografo_anadir(text, text, text, text, text, text) from public, anon;
revoke all on function public.fn_fotografo_emparejar(bigint) from public, anon;
revoke all on function public.fn_fotografo_foto(bigint, text, text, text, int, int, jsonb) from public, anon;
revoke all on function public.fn_fotografo_decidir(bigint, text, text) from public, anon;
grant execute on function public.fn_fotografo_anadir(text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.fn_fotografo_emparejar(bigint) to authenticated, service_role;
grant execute on function public.fn_fotografo_foto(bigint, text, text, text, int, int, jsonb) to authenticated, service_role;
grant execute on function public.fn_fotografo_decidir(bigint, text, text) to authenticated, service_role;

-- 5. Cron: emparejar cada 10 minutos (el espejo trae los artículos nuevos cada 10) -------------------------------------
select cron.unschedule('erp_fotografo_emparejar') where exists (select 1 from cron.job where jobname = 'erp_fotografo_emparejar');
select cron.schedule('erp_fotografo_emparejar', '7-59/10 * * * *', $c$select public.fn_fotografo_emparejar()$c$);

-- 6. Ficha del hub (fn_agente_resumen_publico, anon): solo números -----------------------------------------------------
do $$
declare d text := pg_get_functiondef('public.fn_agente_resumen_publico(text)'::regprocedure);
begin
  if position('''fotografo''' in d) = 0 then
    d := replace(d, 'from hoy) end,' || chr(10) || '    ''pendiente''',
      'from hoy) when p_agente = ''fotografo'' then (select jsonb_build_object('
      || '''fotos_nuevas'', (select count(*) from foto_articulo_nuevo f where f.foto_ruta is not null and f.actualizado_en >= hoy.desde), '
      || '''aprobadas'', (select count(*) from foto_articulo_nuevo f where f.aprobada_en >= hoy.desde), '
      || '''emparejadas'', (select count(*) from foto_articulo_nuevo f where f.emparejada_en >= hoy.desde), '
      || '''en_carpeta'', (select count(*) from foto_articulo_nuevo f where f.escrita_en >= hoy.desde)) from hoy) end,' || chr(10) || '    ''pendiente''');
    d := replace(d, 'from vigilancia_aviso v) end' || chr(10) || '  ) end',
      'from vigilancia_aviso v) when p_agente = ''fotografo'' then (select jsonb_build_object('
      || '''sin_foto'', count(*) filter (where f.estado = ''sin_foto''), '
      || '''por_revisar'', count(*) filter (where f.estado = ''revisar''), '
      || '''esperando_codigo'', count(*) filter (where f.estado = ''aprobada''), '
      || '''por_escribir'', count(*) filter (where f.estado = ''emparejada'')) from foto_articulo_nuevo f) end' || chr(10) || '  ) end');
    if (length(d) - length(replace(d, '''fotografo''', ''))) / length('''fotografo''') <> 2 then
      raise exception 'No se pudo añadir el Fotógrafo a fn_agente_resumen_publico';
    end if;
    execute d;
  end if;
end $$;
