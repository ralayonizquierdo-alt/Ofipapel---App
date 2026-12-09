-- La foto que ya sale en ofipapel.net con el mismo código es la buena (Rober, 08/12/2026): entra sola, sin que la IA
-- pueda vetarla (solo la marca de agua, que lo mira la función). Antes la IA dudaba («no se ve la marca»), quedaba para
-- revisar, se rechazaba y no se volvía a intentar: por eso el Excel decía «sin foto» de artículos que sí la tienen.
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null,
  p_ancho integer default null, p_alto integer default null, p_revision jsonb default null)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_auto boolean; v_tipo text; v_ok boolean; v_ia boolean; v_rech int; v_ruta text;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  select tipo, rechazos, foto_ruta into v_tipo, v_rech, v_ruta from foto_articulo_nuevo where id = p_id;
  if auth.uid() is null and v_ruta is not null then return; end if;
  v_ok := coalesce((p_revision ->> 'ok')::boolean, false);
  v_ia := coalesce((p_revision ->> 'ia')::boolean, false);
  v_auto := auth.uid() is null and v_ok and (
              (v_tipo = 'sustituir' and p_fuente = 'web')
              or (coalesce(v_rech, 0) = 0
                  and ((v_tipo = 'nuevo' and (p_fuente in ('icecat', 'corenet') or v_ia)) or (v_tipo = 'sustituir' and v_ia))));
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    aviso = case when v_auto then null when coalesce((p_revision ->> 'ok')::boolean, true) then null else left(p_revision ->> 'motivo', 300) end,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || (case when v_ia then ' + IA' else '' end) || ')' end,
    aprobada_en = case when v_auto then now() end,
    rechazo_anterior = null,
    tomada_en = null,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $function$;

-- Vuelven a la cola las fotos principales sin foto (o vacía), también las descartadas: se olvidan los rechazos de
-- fotos de ofipapel.net para que se puedan volver a traer.
update foto_articulo_nuevo set
  estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null, revision = null,
  rechazadas = array(select u from unnest(coalesce(rechazadas, '{}')) u where u !~ '^https://ofipapel\.net/'),
  icecat_buscado_en = null, tomada_en = null, aviso = 'En cola: cogiendo la foto de ofipapel.net.', actualizado_en = now()
 where estado in ('sin_foto', 'descartada') and tipo = 'sustituir'
   and coalesce(calidad_actual, 'sin foto') in ('sin foto', 'vacia') and fichero !~ '/';
