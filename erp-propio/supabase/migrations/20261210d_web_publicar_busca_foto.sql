-- Botón NO → WEB de los pedidos a proveedor: si el artículo no tiene foto, el Fotógrafo se pone a buscarla
-- (Rober, 10/12/2026: «si yo no lo marco para subir a la web, no se pone a buscar la foto, ¿no?»).
-- Antes el botón solo marcaba web_articulo.publicar; el Fotógrafo no se enteraba y el artículo salía sin foto.
-- Ahora, al publicar un artículo sin foto, se pone en la cola del Fotógrafo como «sustituir» (foto principal,
-- <código>.jpg) con las búsquedas por hacer: el reloj de cada 10 minutos (erp_fotografo_buscar) lo recoge y prueba
-- la web actual, Icecat por código de barras y Google, como con el resto. Si ya estaba en la cola, no se duplica.
-- Al quitarlo de la web no se toca la cola (una foto buscada sirve igual en GeminisWin).
create or replace function public.fn_articulo_web_publicar(p_codigo text, p_si boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_gw boolean; v_foto text; v_cola boolean := false;
begin
  if not fn_puede('/pedidos-proveedor') and not fn_puede('/gestor-pedidos-proveedor') and not fn_puede('/web/contenidos') then
    raise exception 'No tienes permiso para publicar artículos en la web.' using errcode = '42501';
  end if;
  select coalesce(web_publicado, false), nullif(trim(imagen_url), '') into v_gw, v_foto from articulo where codigo_interno = p_codigo;
  if not found then raise exception 'No encuentro el artículo %.', p_codigo; end if;
  insert into web_articulo (articulo_codigo, publicar, oculto)
  values (p_codigo, p_si, false)
  on conflict (articulo_codigo) do update
    set publicar = excluded.publicar,
        oculto = case when p_si then false else web_articulo.oculto end;

  if p_si and v_foto is null and p_codigo ~ '^[A-Za-z0-9._-]+$' then
    if exists (select 1 from foto_articulo_nuevo where articulo_codigo = p_codigo and estado not in ('escrita', 'ya_tenia', 'descartada')) then
      v_cola := true;  -- ya la está buscando o espera revisión
    else
      update foto_articulo_nuevo set estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null,
             foto_ancho = null, foto_alto = null, revision = null, aprobada_por = null, aprobada_en = null, escrita_en = null,
             icecat_buscado_en = null, google_buscado_en = null, tomada_en = null,
             aviso = 'En cola: publicado en la web desde el ERP sin foto.', actualizado_en = now()
       where tipo = 'sustituir' and lower(fichero) = lower(p_codigo || '.jpg');
      if not found then
        insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero, descripcion, marca, origen, creado_por, aviso)
        select 'sustituir', a.codigo_interno, a.codigo_interno || '.jpg', a.descripcion, a.marca_codigo, 'manual',
               coalesce(fn_empleado_actual(), 'Fotógrafo') || ' (web desde el ERP)', 'En cola: publicado en la web desde el ERP sin foto.'
          from articulo a where a.codigo_interno = p_codigo
        on conflict do nothing;
      end if;
      v_cola := true;
    end if;
  end if;

  return jsonb_build_object('codigo', p_codigo, 'publicar', p_si, 'en_geminiswin', v_gw, 'buscando_foto', v_cola);
end $function$;

revoke all on function public.fn_articulo_web_publicar(text, boolean) from public, anon;
grant execute on function public.fn_articulo_web_publicar(text, boolean) to authenticated;
