-- TEMPORAL · Gestor de Devoluciones 2.0: carga de las devoluciones de la app antigua (17/12/2026).
-- Se usa UNA vez, desde la pantalla /roturas-peticion/importar (solo administradores), con el zip que exportó
-- la propia app. Después se borran estas funciones, la pantalla y las fn_rotura_importar* anteriores.
-- No guarda datos: solo las funciones. Se puede repetir sin duplicar (origen_id y origen_ruta son únicos).

-- Un expediente con su historial. En las rutas, «{ID}» se cambia por el id que recibe aquí el expediente
-- (los ficheros se suben después, a la carpeta de ese id).
create or replace function public.fn_rotura_importar_app(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_origen text := nullif(btrim(p ->> 'origen_id'), '');
  v_tipo text := nullif(p ->> 'tipo_cuadre', '');
  v_estado text := p ->> 'estado';
  v_lote jsonb := case when jsonb_typeof(p -> 'lote') = 'object' then p -> 'lote' end;
  v_marca text; v_id bigint; v_cuadre bigint; v_cant numeric; v_unit numeric; v_emp text; h jsonb;
begin
  if not public.fn_es_administrador() then raise exception 'Solo un administrador puede importar expedientes.' using errcode = '42501'; end if;
  if v_origen is null then raise exception 'Falta el identificador de origen.' using errcode = '22023'; end if;
  select id into v_id from public.rotura_expediente where origen_id = v_origen;
  if found then return jsonb_build_object('id', v_id, 'nuevo', false); end if;

  if not exists (select 1 from public.rotura_estado where codigo = v_estado) then raise exception 'Estado desconocido: %', v_estado using errcode = '22023'; end if;
  if not exists (select 1 from public.articulo where codigo_interno = p ->> 'articulo_codigo') then raise exception 'El artículo % no existe en el ERP.', p ->> 'articulo_codigo' using errcode = '22023'; end if;
  if not exists (select 1 from public.proveedor where codigo = p ->> 'proveedor_codigo') then raise exception 'El proveedor % no existe en el ERP.', p ->> 'proveedor_codigo' using errcode = '22023'; end if;
  if v_tipo is not null and v_tipo not in ('ABONO', 'COMPENSACION_GENERO') then raise exception 'Tipo de cuadre desconocido: %', v_tipo using errcode = '22023'; end if;

  v_id := nextval(pg_get_serial_sequence('public.rotura_expediente', 'id'));
  v_cant := (p ->> 'cantidad')::numeric;
  v_unit := nullif(p ->> 'coste_unitario', '')::numeric;
  select codigo into v_emp from public.empleado where codigo = nullif(btrim(p ->> 'empleado_solicitante_codigo'), '');

  if v_lote is not null then
    v_marca := 'Importado de la app antigua · lote ' || (v_lote ->> 'id');
    select id into v_cuadre from public.rotura_cuadre where observaciones = v_marca;
    if not found then
      insert into public.rotura_cuadre (proveedor_codigo, tipo, pdf_ruta, observaciones, creado_por, creado_en, traspaso_almacen4_numero, registrado_geminis_en, registrado_geminis_por)
      values (p ->> 'proveedor_codigo', coalesce(nullif(v_lote ->> 'tipo', ''), 'ABONO'), replace(nullif(v_lote ->> 'pdf_ruta', ''), '{ID}', v_id::text), v_marca,
              'app antigua', coalesce(nullif(v_lote ->> 'en', '')::timestamptz, now()), nullif(btrim(v_lote ->> 'traspaso_almacen4_numero'), ''),
              nullif(v_lote ->> 'registrado_en', '')::timestamptz, case when nullif(v_lote ->> 'registrado_en', '') is not null then 'app antigua' end)
      returning id into v_cuadre;
    end if;
  end if;

  insert into public.rotura_expediente (
    id, numero, fecha, estado, articulo_codigo, articulo_referencia, articulo_descripcion, proveedor_codigo, almacen_codigo,
    cantidad, motivo, descripcion, origen_rotura, procedencia, empleado_solicitante_codigo, empleado_entrega, empleado_entrega_numero,
    fecha_compra, importe_estimado, coste_unitario, observaciones, reclamacion_enviada_en, reclamacion_pdf, tipo_cuadre, lote_cuadre,
    compensacion_observaciones, pendiente_contabilizar, creado_offline, anulado_en, anulado_motivo, origen_id, estado_origen,
    creado_por, creado_en, actualizado_en, numero_traspaso, numero_peticion, traspaso_almacen4_numero)
  overriding system value
  values (
    v_id, p ->> 'numero', coalesce((nullif(p ->> 'creado_en', '')::timestamptz at time zone 'Atlantic/Canary')::date, current_date), v_estado, p ->> 'articulo_codigo',
    nullif(btrim(p ->> 'articulo_referencia'), ''), coalesce(nullif(btrim(p ->> 'articulo_descripcion'), ''), p ->> 'articulo_codigo'),
    p ->> 'proveedor_codigo', '04', v_cant, coalesce(nullif(btrim(p ->> 'motivo'), ''), 'Sin motivo'), nullif(btrim(p ->> 'descripcion'), ''),
    coalesce(nullif(upper(p ->> 'origen_rotura'), ''), 'ALMACEN'), nullif(btrim(p ->> 'procedencia'), ''), v_emp,
    nullif(btrim(p ->> 'empleado_entrega'), ''), nullif(btrim(p ->> 'empleado_entrega_numero'), ''),
    nullif(p ->> 'fecha_compra', '')::date, round(v_cant * v_unit, 2), v_unit, nullif(btrim(p ->> 'observaciones'), ''),
    nullif(p ->> 'reclamacion_enviada_en', '')::timestamptz, replace(nullif(p ->> 'reclamacion_pdf', ''), '{ID}', v_id::text), v_tipo, v_cuadre,
    nullif(btrim(p ->> 'compensacion_observaciones'), ''), false, coalesce((p ->> 'creado_offline')::boolean, false),
    nullif(p ->> 'anulado_en', '')::timestamptz, nullif(btrim(p ->> 'anulado_motivo'), ''), v_origen, v_estado,
    nullif(btrim(p ->> 'creado_por'), ''), coalesce(nullif(p ->> 'creado_en', '')::timestamptz, now()),
    coalesce(nullif(p ->> 'actualizado_en', '')::timestamptz, now()), nullif(btrim(p ->> 'numero_traspaso'), ''),
    nullif(btrim(p ->> 'numero_peticion'), ''), nullif(btrim(p ->> 'traspaso_almacen4_numero'), ''));

  if jsonb_typeof(p -> 'historial') = 'array' then
    for h in select * from jsonb_array_elements(p -> 'historial') loop
      continue when not exists (select 1 from public.rotura_estado where codigo = h ->> 'estado_nuevo');
      insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones, en)
      values (v_id, (select codigo from public.rotura_estado where codigo = h ->> 'estado_anterior'), h ->> 'estado_nuevo',
              nullif(left(btrim(h ->> 'quien'), 60), ''), nullif(btrim(h ->> 'observaciones'), ''), coalesce(nullif(h ->> 'en', '')::timestamptz, now()));
    end loop;
  end if;
  return jsonb_build_object('id', v_id, 'nuevo', true);
end $$;

-- Apunta un fichero ya subido a la carpeta del expediente. origen_ruta (la ruta en la app antigua) evita repetirlo.
create or replace function public.fn_rotura_importar_app_doc(p_expediente bigint, p_tipo text, p_nombre text, p_ruta text, p_origen_ruta text, p_en timestamptz, p_por text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint;
begin
  if not public.fn_es_administrador() then raise exception 'Solo un administrador puede importar expedientes.' using errcode = '42501'; end if;
  if p_ruta not like p_expediente::text || '/%' or p_ruta like '%..%' then raise exception 'La ruta del fichero no corresponde a este expediente.' using errcode = '22023'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = p_ruta) then raise exception 'El fichero no está subido.' using errcode = '22023'; end if;
  select id into v_id from public.rotura_documento where origen_ruta = p_origen_ruta or ruta = p_ruta limit 1;
  if found then return jsonb_build_object('id', v_id, 'nuevo', false); end if;
  insert into public.rotura_documento (expediente_id, tipo, nombre, ruta, creado_por, creado_en, origen_ruta)
  values (p_expediente, upper(p_tipo), left(coalesce(nullif(btrim(p_nombre), ''), 'fichero'), 200), p_ruta, nullif(left(btrim(p_por), 60), ''), coalesce(p_en, now()), p_origen_ruta)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'nuevo', true);
end $$;

revoke execute on function public.fn_rotura_importar_app(jsonb), public.fn_rotura_importar_app_doc(bigint, text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.fn_rotura_importar_app(jsonb), public.fn_rotura_importar_app_doc(bigint, text, text, text, text, timestamptz, text) to authenticated, service_role;
