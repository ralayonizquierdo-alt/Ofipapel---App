-- Fotógrafo: al RECHAZAR una foto, busca otra él solo, una vez (Rober, 6/12/2026: «sí, hazlo»).
--
-- Antes: rechazar dejaba la fila en «descartada» y ahí se quedaba; si nadie miraba la pestaña, el artículo se
-- quedaba sin foto mejor. Ahora:
--   1.er rechazo  → la fila vuelve a «sin_foto», se apunta la foto rechazada (para no volver a traerla) y se despierta
--                   al Fotógrafo. La que traiga NUNCA se aprueba sola: ya hubo una persona que dijo que no.
--   2.º rechazo   → «descartada», con el aviso de buscarla a mano con los enlaces. Así no se gasta Google en bucle
--                   (el plan gratuito de SerpApi tiene tope al mes).
-- Deshacer / cambiar de opinión: si se pulsa Aceptar (o se deshace) sobre la foto rechazada mientras el Fotógrafo
-- todavía no ha traído otra, se recupera tal cual estaba. Si ya ha traído otra, se avisa de recargar: así nunca se
-- aprueba una foto que la persona no ha visto (la pantalla manda p_ruta, la foto que tenía delante).
-- Galerías de «sustituir» (fichero con «/») sin «buscar como»: el Fotógrafo no las busca solo, así que no se reintenta.

alter table public.foto_articulo_nuevo
  add column if not exists rechazos int not null default 0,
  add column if not exists rechazadas text[] not null default '{}',
  add column if not exists rechazo_anterior jsonb;

comment on column public.foto_articulo_nuevo.rechazos is 'Veces que una persona ha rechazado la foto propuesta. Con 1 el Fotógrafo ya buscó otra; con 2 queda para buscar a mano.';
comment on column public.foto_articulo_nuevo.rechazadas is 'Direcciones de las fotos rechazadas: el Fotógrafo no las vuelve a traer.';
comment on column public.foto_articulo_nuevo.rechazo_anterior is 'La foto rechazada tal cual estaba, para poder deshacer el rechazo mientras no haya otra.';

drop function if exists public.fn_fotografo_decidir(bigint, text, text);

create or replace function public.fn_fotografo_decidir(p_id bigint, p_accion text, p_articulo text default null, p_ruta text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare f foto_articulo_nuevo; a jsonb; v_galeria boolean;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  select * into f from foto_articulo_nuevo where id = p_id for update;
  if not found then raise exception 'No existe.'; end if;
  if f.estado in ('escrita', 'ya_tenia') then raise exception 'Esta foto ya no se puede cambiar.'; end if;

  -- La pantalla dice qué foto tenía delante: si el Fotógrafo ya ha traído otra, no se decide a ciegas.
  if p_ruta is not null and p_accion in ('aprobar', 'descartar')
     and p_ruta is distinct from f.foto_ruta and p_ruta is distinct from (f.rechazo_anterior ->> 'foto_ruta') then
    raise exception 'El Fotógrafo ya ha traído otra foto para este artículo: recarga para verla.';
  end if;
  if p_ruta is not null and p_accion = 'descartar' and p_ruta is distinct from f.foto_ruta then
    raise exception 'Esta foto ya está rechazada.';
  end if;

  -- Deshacer un rechazo (Aceptar o Volver a abrir sobre la foto rechazada).
  if p_accion in ('aprobar', 'reabrir') and f.rechazo_anterior is not null
     and (f.foto_ruta is null or f.estado = 'descartada') then
    a := f.rechazo_anterior;
    update foto_articulo_nuevo set
      foto_ruta = coalesce(foto_ruta, a ->> 'foto_ruta'),
      foto_fuente = case when foto_ruta is null then a ->> 'foto_fuente' else foto_fuente end,
      foto_origen_url = case when foto_ruta is null then a ->> 'foto_origen_url' else foto_origen_url end,
      foto_ancho = case when foto_ruta is null then (a ->> 'foto_ancho')::int else foto_ancho end,
      foto_alto = case when foto_ruta is null then (a ->> 'foto_alto')::int else foto_alto end,
      revision = case when foto_ruta is null then a -> 'revision' else revision end,
      icecat_buscado_en = coalesce(icecat_buscado_en, (a ->> 'icecat_buscado_en')::timestamptz),
      google_buscado_en = coalesce(google_buscado_en, (a ->> 'google_buscado_en')::timestamptz),
      rechazos = greatest(rechazos - 1, 0),
      rechazadas = array_remove(rechazadas, a ->> 'foto_origen_url'),
      rechazo_anterior = null, aviso = null, estado = 'revisar', actualizado_en = now()
     where id = p_id
     returning * into f;
  end if;

  if p_accion = 'aprobar' then
    if f.foto_ruta is null then raise exception 'Primero sube una foto.'; end if;
    update foto_articulo_nuevo set estado = case when articulo_codigo is null then 'aprobada' else 'emparejada' end,
      aprobada_por = coalesce(fn_empleado_actual(), 'Fotógrafo'), aprobada_en = now(), actualizado_en = now() where id = p_id;

  elsif p_accion = 'descartar' then
    v_galeria := f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null;
    if f.rechazos = 0 and f.foto_ruta is not null and not v_galeria then
      -- 1.er rechazo: a buscar otra.
      update foto_articulo_nuevo set
        rechazo_anterior = jsonb_build_object('foto_ruta', foto_ruta, 'foto_fuente', foto_fuente, 'foto_origen_url', foto_origen_url,
          'foto_ancho', foto_ancho, 'foto_alto', foto_alto, 'revision', revision,
          'icecat_buscado_en', icecat_buscado_en, 'google_buscado_en', google_buscado_en),
        rechazadas = case when foto_origen_url is null or foto_origen_url = any(rechazadas) then rechazadas else rechazadas || foto_origen_url end,
        rechazos = 1, estado = 'sin_foto',
        foto_ruta = null, foto_fuente = null, foto_origen_url = null, foto_ancho = null, foto_alto = null, revision = null,
        aprobada_por = null, aprobada_en = null,
        icecat_buscado_en = null, google_buscado_en = null, tomada_en = null,
        aviso = 'Rechazada: el Fotógrafo está buscando otra.', actualizado_en = now()
       where id = p_id;
      perform fn_fotografo_lanzar();
    else
      update foto_articulo_nuevo set estado = 'descartada', rechazos = rechazos + 1,
        rechazadas = case when foto_origen_url is null or foto_origen_url = any(rechazadas) then rechazadas else rechazadas || foto_origen_url end,
        rechazo_anterior = jsonb_build_object('foto_ruta', foto_ruta, 'foto_origen_url', foto_origen_url),
        aprobada_por = null, aprobada_en = null,
        aviso = case when v_galeria then 'Rechazada: buscarla a mano con los enlaces.'
                     else 'Rechazada dos veces: buscarla a mano con los enlaces.' end,
        actualizado_en = now()
       where id = p_id;
    end if;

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
end $function$;

revoke all on function public.fn_fotografo_decidir(bigint, text, text, text) from public, anon;
grant execute on function public.fn_fotografo_decidir(bigint, text, text, text) to authenticated, service_role;

-- La foto que trae el Fotógrafo tras un rechazo no se aprueba sola, y el Fotógrafo (sin sesión) nunca pisa una foto
-- que ya está puesta: si alguien deshizo el rechazo mientras buscaba, lo que traiga se tira.
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null,
  p_ancho integer default null, p_alto integer default null, p_revision jsonb default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_auto boolean; v_tipo text; v_ok boolean; v_ia boolean; v_rech int; v_ruta text;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  select tipo, rechazos, foto_ruta into v_tipo, v_rech, v_ruta from foto_articulo_nuevo where id = p_id;
  if auth.uid() is null and v_ruta is not null then return; end if;
  v_ok := coalesce((p_revision ->> 'ok')::boolean, false);
  v_ia := coalesce((p_revision ->> 'ia')::boolean, false);
  v_auto := auth.uid() is null and v_ok and coalesce(v_rech, 0) = 0
            and ((v_tipo = 'nuevo' and (p_fuente in ('icecat', 'corenet') or v_ia)) or (v_tipo = 'sustituir' and v_ia));
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    aviso = case when coalesce((p_revision ->> 'ok')::boolean, true) then null else left(p_revision ->> 'motivo', 300) end,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || (case when v_ia then ' + IA' else '' end) || ')' end,
    aprobada_en = case when v_auto then now() end,
    rechazo_anterior = null,
    tomada_en = null,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $function$;

revoke all on function public.fn_fotografo_foto(bigint, text, text, text, integer, integer, jsonb) from public, anon;
grant execute on function public.fn_fotografo_foto(bigint, text, text, text, integer, integer, jsonb) to authenticated, service_role;

-- Si alguien deshizo el rechazo mientras el Fotógrafo buscaba, su «no la he encontrado» no se apunta en una fila
-- que ya tiene foto.
create or replace function public.fn_fotografo_buscado(p_id bigint, p_aviso text default null, p_fase text default 'icecat')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_fase not in ('icecat', 'google') then raise exception 'Paso no válido.'; end if;
  update foto_articulo_nuevo set
    icecat_buscado_en = coalesce(icecat_buscado_en, now()),
    google_buscado_en = case when p_fase = 'google' then now() else google_buscado_en end,
    aviso = case when foto_ruta is null then coalesce(left(p_aviso, 300), aviso) else aviso end,
    tomada_en = null, actualizado_en = now()
   where id = p_id;
end $function$;
