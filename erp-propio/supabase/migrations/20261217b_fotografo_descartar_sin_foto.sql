-- Arreglo de 20261217: «Descartar» en el ordenador también vale para fichas SIN foto («no hace falta foto»). Entonces
-- no es un rechazo: ni cuenta, ni dice «rechazada dos veces», ni deja nada que recuperar al volver a abrirla.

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
  if p_accion in ('aprobar', 'reabrir') and f.rechazo_anterior ->> 'foto_ruta' is not null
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
      update foto_articulo_nuevo set estado = 'descartada',
        rechazos = case when foto_ruta is null then rechazos else rechazos + 1 end,
        rechazadas = case when foto_origen_url is null or foto_origen_url = any(rechazadas) then rechazadas else rechazadas || foto_origen_url end,
        rechazo_anterior = case when foto_ruta is null then null else jsonb_build_object('foto_ruta', foto_ruta, 'foto_origen_url', foto_origen_url) end,
        aprobada_por = null, aprobada_en = null,
        aviso = case when foto_ruta is null then 'Descartada a mano, sin foto.'
                     when v_galeria then 'Rechazada: buscarla a mano con los enlaces.'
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

