-- Subir la foto de un artículo desde su ficha (Archivo → Artículos), también en el móvil (Rober, 8/12/2026).
-- Antes la carpeta amarilla de la ficha solo pedía una dirección web. Ahora la ficha sube la foto por el mismo
-- camino que «Fotos» del Gestor 2.0: almacén «fotografo» → fn_fotografo_foto → aprobada → la «mano» la encuadra
-- y la deja en la carpeta de imágenes del servidor como <código>.jpg. Nada de esto escribe en GeminisWin.
--
-- fn_fotografo_preparar_articulo(código) devuelve la fila del Fotógrafo para la foto PRINCIPAL del artículo:
-- la que ya hay, reabierta si ya estaba escrita, o una nueva de tipo «sustituir». Se marca como ya buscada para que
-- el Fotógrafo no se ponga a buscar otra mientras la persona sube la suya.
create or replace function public.fn_fotografo_preparar_articulo(p_articulo text)
returns bigint
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_id bigint; v_estado text;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_articulo is null or p_articulo !~ '^[A-Za-z0-9._-]+$' then raise exception 'Código de artículo no válido.'; end if;
  if not exists (select 1 from articulo where codigo_interno = p_articulo) then raise exception 'No existe el artículo %.', p_articulo; end if;

  select id, estado into v_id, v_estado from foto_articulo_nuevo
   where articulo_codigo = p_articulo and (fichero is null or fichero !~ '/')
   order by (tipo = 'sustituir') desc, id desc limit 1 for update;

  if v_id is null then
    insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero, descripcion, marca, foto_actual_url, origen, creado_por, icecat_buscado_en, google_buscado_en)
    select 'sustituir', a.codigo_interno, a.codigo_interno || '.jpg', a.descripcion, a.marca_codigo, a.imagen_url, 'manual',
           coalesce(fn_empleado_actual(), 'Fotógrafo'), now(), now()
      from articulo a where a.codigo_interno = p_articulo
    on conflict (lower(fichero)) where tipo = 'sustituir' do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from foto_articulo_nuevo where tipo = 'sustituir' and lower(fichero) = lower(p_articulo || '.jpg');
    end if;
  elsif v_estado in ('escrita', 'ya_tenia', 'descartada') then
    update foto_articulo_nuevo set estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null,
      foto_ancho = null, foto_alto = null, revision = null, aprobada_por = null, aprobada_en = null, escrita_en = null,
      foto_actual_url = (select imagen_url from articulo where codigo_interno = p_articulo),
      icecat_buscado_en = now(), google_buscado_en = now(), aviso = null, actualizado_en = now()
     where id = v_id;
  end if;
  return v_id;
end $$;

revoke all on function public.fn_fotografo_preparar_articulo(text) from public, anon;
grant execute on function public.fn_fotografo_preparar_articulo(text) to authenticated, service_role;
