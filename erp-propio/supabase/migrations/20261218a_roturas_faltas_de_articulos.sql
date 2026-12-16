-- Gestor de Devoluciones 2.0 · FALTAS DE ARTÍCULOS (17/12/2026)
-- A veces un pedido de proveedor llega sin algún artículo que sí viene facturado. Se reclama al
-- proveedor igual que una rotura de transporte, pero no hay género que guardar, separar ni destruir:
--   · se marca con origen_rotura = 'FALTA' (mismo parte que la rotura de transporte, sin traspaso al 06);
--   · al cuadrar (abono o el proveedor envía lo que faltaba) el expediente queda cerrado directamente;
--   · la compra negativa del abono va contra el almacén 04 (decisión de gerencia), no contra el 06.

alter table public.rotura_expediente drop constraint if exists rotura_expediente_origen_rotura_check;
alter table public.rotura_expediente add constraint rotura_expediente_origen_rotura_check
  check (origen_rotura = any (array['REPARTO', 'PROVEEDOR', 'TIENDA', 'ALMACEN', 'TRANSPORTE', 'FALTA']));

-- Una falta nunca puede acabar en un estado de «hay género en el almacén»: lo impide la propia tabla,
-- se llegue por la función que se llegue.
create or replace function roturas_privado.falta_sin_genero() returns trigger
 language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.origen_rotura = 'FALTA'
     and new.estado in ('SEPARADO_PROVEEDOR', 'OBSOLETO_DESTRUIR', 'ABONADO_DESTRUIR', 'COMPENSADO_DESTRUIR', 'DESTRUIDO') then
    raise exception 'El expediente % es una falta de artículos: no hay género que separar ni destruir.', new.numero using errcode = '22023';
  end if;
  return new;
end $function$;

drop trigger if exists rotura_expediente_falta_sin_genero on public.rotura_expediente;
create trigger rotura_expediente_falta_sin_genero
  before insert or update of estado, origen_rotura on public.rotura_expediente
  for each row execute function roturas_privado.falta_sin_genero();

-- Mismo parte que la rotura de transporte; con «tipo»: «FALTA» no pide traspaso al 06.
create or replace function public.fn_rotura_transporte_crear(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text := public.fn_empleado_actual();
  v_nombre text;
  v_entrega uuid := nullif(p ->> 'rotura_transporte_id', '')::uuid;
  v_proveedor text := nullif(btrim(p ->> 'proveedor_codigo'), '');
  v_pedido text := nullif(btrim(p ->> 'numero_pedido_geminis'), '');
  v_factura text := nullif(btrim(p ->> 'numero_factura_proveedor'), '');
  v_traspaso text := nullif(btrim(p ->> 'numero_traspaso'), '');
  v_total numeric := nullif(p ->> 'importe_factura_total', '')::numeric;
  v_obs text := nullif(btrim(p ->> 'observaciones'), '');
  v_falta boolean := upper(coalesce(p ->> 'tipo', '')) = 'FALTA';
  v_linea jsonb; v_art public.articulo; v_cantidad numeric; v_motivo text; v_coste numeric;
  v_id bigint; v_numero text; v_hechos jsonb := '[]'::jsonb; v_vistos text[] := '{}';
begin
  if not (public.fn_puede('/roturas-peticion') or public.fn_puede('/gestor-roturas')) then
    raise exception 'Sin permiso para registrar roturas.' using errcode = '42501';
  end if;
  if v_entrega is null or v_proveedor is null then raise exception 'Falta indicar el proveedor.' using errcode = '22023'; end if;
  if exists (select 1 from public.rotura_expediente where rotura_transporte_id = v_entrega) then
    return jsonb_build_object('repetido', true, 'expedientes', (
      select jsonb_agg(jsonb_build_object('id', id, 'numero', numero, 'articulo_codigo', articulo_codigo) order by id)
        from public.rotura_expediente where rotura_transporte_id = v_entrega));
  end if;
  if not exists (select 1 from public.proveedor where codigo = v_proveedor) then raise exception 'El proveedor no existe.' using errcode = '22023'; end if;
  if v_falta then v_traspaso := null; end if;
  if v_pedido is null or v_factura is null or (not v_falta and v_traspaso is null) then
    raise exception '%', case when v_falta then 'Faltan el nº de pedido o el nº de factura.' else 'Faltan el nº de pedido, el nº de factura o el nº de traspaso.' end using errcode = '22023';
  end if;
  if v_total is not null and v_total < 0 then raise exception 'El importe total de la factura no es válido.' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'lineas') <> 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception '%', case when v_falta then 'Añade al menos un artículo que no ha llegado.' else 'Añade al menos un artículo dañado.' end using errcode = '22023';
  end if;
  if jsonb_array_length(p -> 'lineas') > 60 then
    raise exception 'Demasiados artículos en un solo parte (máximo 60). Repártelo en dos.' using errcode = '22023';
  end if;
  select coalesce(nombre, codigo) into v_nombre from public.empleado where codigo = v_quien;

  for v_linea in select * from jsonb_array_elements(p -> 'lineas') loop
    select * into v_art from public.articulo where codigo_interno = nullif(btrim(v_linea ->> 'articulo_codigo'), '');
    if not found then raise exception 'Alguno de los artículos ya no existe en el catálogo.' using errcode = '22023'; end if;
    v_cantidad := nullif(v_linea ->> 'cantidad', '')::numeric;
    v_motivo := coalesce(nullif(btrim(v_linea ->> 'motivo'), ''), case when v_falta then 'No ha llegado' end);
    if v_cantidad is null or v_cantidad < 1 or v_motivo is null then
      raise exception 'Hay algún artículo sin cantidad o sin motivo.' using errcode = '22023';
    end if;
    if v_art.codigo_interno = any (v_vistos) then
      raise exception 'Hay un artículo repetido en la lista: júntalo en una sola línea.' using errcode = '22023';
    end if;
    v_vistos := v_vistos || v_art.codigo_interno;
    v_coste := coalesce(nullif(v_art.precio_medio_compra, 0), nullif(v_art.coste_neto, 0));
    v_numero := roturas_privado.siguiente_numero();
    insert into public.rotura_expediente (
      numero, estado, articulo_codigo, articulo_referencia, articulo_descripcion, proveedor_codigo, almacen_codigo, cantidad,
      motivo, descripcion, origen_rotura, empleado_solicitante_codigo, empleado_entrega, empleado_entrega_numero,
      numero_traspaso, coste_unitario, importe_estimado, observaciones, rotura_transporte_id, numero_pedido_geminis,
      numero_factura_proveedor, importe_factura_total, creado_por
    ) values (
      v_numero, 'ABONO_PROVEEDOR', v_art.codigo_interno, v_art.codigo_compra_habitual, coalesce(v_art.descripcion, v_art.codigo_interno),
      v_proveedor, roturas_privado.almacen_venta(), v_cantidad, v_motivo, v_motivo, case when v_falta then 'FALTA' else 'TRANSPORTE' end, v_quien, v_nombre, v_quien,
      v_traspaso, v_coste, round(v_cantidad * v_coste, 2), v_obs, v_entrega, v_pedido, v_factura, v_total, v_quien
    ) returning id into v_id;
    insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
    values (v_id, null, 'ABONO_PROVEEDOR', v_quien,
            case when v_falta then 'Falta de artículos: no ha llegado con el pedido ' || v_pedido || ' (factura ' || v_factura || '). Pasa directa a reclamar al proveedor.'
                 else 'Rotura de transporte en la recepción del pedido ' || v_pedido || ' (factura ' || v_factura || '). Pasa directa a reclamar al proveedor.' end);
    v_hechos := v_hechos || jsonb_build_object('id', v_id, 'numero', v_numero, 'articulo_codigo', v_art.codigo_interno);
  end loop;
  return jsonb_build_object('repetido', false, 'expedientes', v_hechos);
end $function$;

-- Cuadre: las faltas se cierran al cuadrar (no pasan por «destruir») y no piden nº de traspaso.
create or replace function public.fn_rotura_cuadrar_app(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text := public.fn_empleado_actual();
  v_obs text := nullif(btrim(p ->> 'observaciones'), '');
  v_traspaso text := nullif(btrim(p ->> 'traspaso_almacen4_numero'), '');
  v_abono bigint[] := coalesce((select array_agg(distinct x::bigint) from jsonb_array_elements_text(coalesce(p -> 'abono', '[]'::jsonb)) x), '{}');
  v_comp bigint[] := coalesce((select array_agg(distinct x::bigint) from jsonb_array_elements_text(coalesce(p -> 'compensacion', '[]'::jsonb)) x), '{}');
  v_ids bigint[]; v_n integer; v_prov integer; v_proveedor text; v_nombre text; v_mal text; v_primero bigint;
  v_cuadre bigint; v_x public.rotura_expediente; v_destino text; v_tipo text; v_doc jsonb; v_ruta text; v_primera text;
  v_numeros text[] := '{}';
begin
  if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso para cuadrar abonos.' using errcode = '42501'; end if;
  if v_abono && v_comp then raise exception 'Un artículo no puede ir a la vez como abono y como compensación.' using errcode = '22023'; end if;
  v_ids := v_abono || v_comp;
  if cardinality(v_ids) = 0 then raise exception 'Selecciona al menos un artículo para cuadrar.' using errcode = '22023'; end if;
  if cardinality(v_abono) > 0 and coalesce(jsonb_array_length(p -> 'documentos'), 0) = 0 then
    raise exception 'Adjunta al menos un documento del proveedor para los artículos de abono.' using errcode = '22023';
  end if;
  if v_traspaso is null and exists (select 1 from public.rotura_expediente where id = any (v_comp) and origen_rotura <> 'FALTA') then
    raise exception 'Indica el nº de traspaso al Almacén 04 de los artículos compensados con género antes de confirmar.' using errcode = '22023';
  end if;

  perform 1 from public.rotura_expediente where id = any (v_ids) for update;
  select count(*), count(distinct proveedor_codigo), min(proveedor_codigo), min(id),
         min(numero) filter (where anulado_en is not null or tipo_cuadre is not null or estado not in ('ABONO_PROVEEDOR', 'PENDIENTE', 'SEPARADO_PROVEEDOR'))
    into v_n, v_prov, v_proveedor, v_primero, v_mal
    from public.rotura_expediente where id = any (v_ids);
  if v_n <> cardinality(v_ids) then raise exception 'Uno de los expedientes seleccionados ya no existe.' using errcode = '22023'; end if;
  if v_mal is not null then raise exception 'La petición % ya no está pendiente de abono.', v_mal using errcode = '22023'; end if;
  if v_prov > 1 then raise exception 'Todos los artículos seleccionados deben ser del mismo proveedor.' using errcode = '22023'; end if;
  select nombre into v_nombre from public.proveedor where codigo = v_proveedor;

  for v_doc in select * from jsonb_array_elements(coalesce(p -> 'documentos', '[]'::jsonb)) loop
    v_ruta := btrim(coalesce(v_doc ->> 'ruta', ''));
    if v_ruta not like v_primero::text || '/%' or v_ruta like '%..%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_ruta) then
      raise exception 'Un documento del proveedor no está guardado donde debe.' using errcode = '22023';
    end if;
    v_primera := coalesce(v_primera, v_ruta);
  end loop;

  insert into public.rotura_cuadre (proveedor_codigo, tipo, documento_numero, pdf_ruta, observaciones, traspaso_almacen4_numero, creado_por)
  values (v_proveedor, case when cardinality(v_abono) > 0 then 'ABONO' else 'COMPENSACION_GENERO' end,
          nullif(btrim(p ->> 'documento_numero'), ''), v_primera, v_obs, v_traspaso, v_quien)
  returning id into v_cuadre;

  for v_x in select * from public.rotura_expediente where id = any (v_ids) order by id loop
    v_tipo := case when v_x.id = any (v_abono) then 'ABONO' else 'COMPENSACION_GENERO' end;
    v_destino := case when v_x.origen_rotura = 'FALTA' then 'ABONADO'
                      when v_tipo = 'COMPENSACION_GENERO' then 'COMPENSADO_DESTRUIR'
                      when v_x.estado = 'SEPARADO_PROVEEDOR' then 'ABONADO' else 'ABONADO_DESTRUIR' end;
    update public.rotura_expediente
       set estado = v_destino, tipo_cuadre = v_tipo, lote_cuadre = v_cuadre,
           compensacion_observaciones = v_obs,
           traspaso_almacen4_numero = case when v_tipo = 'COMPENSACION_GENERO' and v_x.origen_rotura <> 'FALTA' then v_traspaso end
     where id = v_x.id;
    insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
    values (v_x.id, v_x.estado, v_destino, v_quien,
            case when v_x.origen_rotura = 'FALTA' and v_tipo = 'ABONO'
                   then 'Falta resuelta: ' || coalesce(v_nombre, v_proveedor) || ' abona el artículo que no llegó.'
                 when v_x.origen_rotura = 'FALTA'
                   then 'Falta resuelta: ' || coalesce(v_nombre, v_proveedor) || ' ha enviado el género que faltaba.' || coalesce(' ' || v_obs, '')
                 when v_tipo = 'ABONO' and v_x.estado = 'SEPARADO_PROVEEDOR'
                   then 'Abono de ' || coalesce(v_nombre, v_proveedor) || ' recibido y emparejado (el proveedor ya se había llevado el artículo).'
                 when v_tipo = 'ABONO' then 'Abono de ' || coalesce(v_nombre, v_proveedor) || ' recibido y emparejado: a destruir.'
                 else coalesce(v_nombre, v_proveedor) || ' compensa con género sin cargo: traspasado del Almacén 6 al Almacén 04 (nº ' || v_traspaso || ').' || coalesce(' ' || v_obs, '') end);
    v_numeros := v_numeros || v_x.numero;
  end loop;

  for v_doc in select * from jsonb_array_elements(coalesce(p -> 'documentos', '[]'::jsonb)) loop
    insert into public.rotura_documento (expediente_id, tipo, nombre, ruta, creado_por)
    values (v_primero, case when cardinality(v_abono) > 0 then 'ABONO' else 'ALBARAN' end,
            left(coalesce(nullif(btrim(v_doc ->> 'nombre'), ''), 'documento del proveedor.pdf'), 200), btrim(v_doc ->> 'ruta'), v_quien)
    on conflict (ruta) do nothing;
  end loop;

  return jsonb_build_object('cuadre_id', v_cuadre, 'proveedor', coalesce(v_nombre, v_proveedor), 'expedientes', to_jsonb(v_numeros));
end $function$;

-- Aviso por correo a Compras: dice si es una falta o una rotura de transporte.
create or replace function public.fn_rotura_avisar_compras(p_tipo text, p_ref text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_para text := regexp_replace(replace(coalesce(public.fn_parametro_texto('roturas.correo_compras'), ''), ',', ';'), '\s', '', 'g');
  v_n integer; v_prov text; v_nombre text; v_pdf text; v_filas text; v_asunto text; v_html text;
  v_factura text; v_pedido text; v_cuadre public.rotura_cuadre; v_correo bigint; d text; v_falta boolean := false;
  v_adj jsonb := null;
begin
  if not public.fn_rotura_ve() then raise exception 'Sin permiso de Roturas.' using errcode = '42501'; end if;
  if v_para = '' then return jsonb_build_object('enviado', false, 'motivo', 'sin_correo'); end if;
  foreach d in array regexp_split_to_array(v_para, ';') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then
      raise exception 'El correo de avisos de Compras «%» no es válido (parámetro roturas.correo_compras).', d using errcode = '22023';
    end if;
  end loop;

  if p_tipo = 'transporte' then
    select count(*), min(proveedor_codigo), min(reclamacion_pdf), min(numero_factura_proveedor), min(numero_pedido_geminis),
           string_agg(format('<li>%s · %s · %s · %s ud. · %s</li>', numero, articulo_codigo,
             replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;'), cantidad,
             replace(replace(coalesce(motivo, ''), '&', '&amp;'), '<', '&lt;')), '' order by id),
           coalesce(bool_and(origen_rotura = 'FALTA'), false)
      into v_n, v_prov, v_pdf, v_factura, v_pedido, v_filas, v_falta
      from public.rotura_expediente where rotura_transporte_id = p_ref::uuid and anulado_en is null;
    if v_n = 0 then raise exception 'No se encontró esa rotura de transporte.' using errcode = '22023'; end if;
    select nombre into v_nombre from public.proveedor where codigo = v_prov;
    v_asunto := format(case when v_falta then 'Falta de artículos' else 'Rotura de transporte' end || ' · %s · factura %s', coalesce(v_nombre, v_prov), coalesce(v_factura, '—'));
    v_html := format('<p>Almacén ha registrado ' || case when v_falta then 'una falta de artículos (género que no ha llegado)' else 'una rotura de transporte' end || ' de <b>%s</b> (pedido %s, factura %s): %s artículo(s).</p><ul>%s</ul>'
                     || '<p>Va adjunto el parte. Para reclamarla al proveedor: Gestor de Devoluciones 2.0 → Gestión de Roturas → Reclamar a proveedor.</p>',
                     replace(replace(coalesce(v_nombre, v_prov), '&', '&amp;'), '<', '&lt;'),
                     replace(coalesce(v_pedido, '—'), '<', '&lt;'), replace(coalesce(v_factura, '—'), '<', '&lt;'), v_n, v_filas);
    if v_pdf is not null and exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_pdf) then
      v_adj := jsonb_build_array(jsonb_build_object('bucket', 'roturas', 'ruta', v_pdf, 'nombre', case when v_falta then 'parte-falta-articulos.pdf' else 'parte-rotura-transporte.pdf' end));
    end if;

  elsif p_tipo = 'cuadre' then
    if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso para cuadrar.' using errcode = '42501'; end if;
    select * into v_cuadre from public.rotura_cuadre where id = p_ref::bigint;
    if not found then raise exception 'No se encontró ese lote cuadrado.' using errcode = '22023'; end if;
    select count(*), string_agg(format('<li>%s · %s · %s · %s ud. · %s</li>', numero, articulo_codigo,
             replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;'), cantidad,
             case when tipo_cuadre = 'COMPENSACION_GENERO' then 'compensado con género' else 'abono' end), '' order by id)
      into v_n, v_filas from public.rotura_expediente where lote_cuadre = v_cuadre.id and anulado_en is null;
    select nombre into v_nombre from public.proveedor where codigo = v_cuadre.proveedor_codigo;
    v_asunto := format('Documento de proveedor cuadrado · %s · lote %s', coalesce(v_nombre, v_cuadre.proveedor_codigo), v_cuadre.id);
    v_html := format('<p>Se ha cuadrado un documento de <b>%s</b> con %s artículo(s) (lote %s).</p><ul>%s</ul>'
                     || '<p><b>Falta registrarlo en GeminisWin</b>: Gestor de Devoluciones 2.0 → Gestión de Roturas → Lotes cuadrados → «Excel» '
                     || '(compra negativa contra el almacén 06) y, cuando esté importado, «Ya está en GeminisWin».</p>',
                     replace(replace(coalesce(v_nombre, v_cuadre.proveedor_codigo), '&', '&amp;'), '<', '&lt;'), v_n, v_cuadre.id, coalesce(v_filas, ''));
    if v_cuadre.pdf_ruta is not null and exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_cuadre.pdf_ruta) then
      v_adj := jsonb_build_array(jsonb_build_object('bucket', 'roturas', 'ruta', v_cuadre.pdf_ruta, 'nombre', 'documento-proveedor.pdf'));
    end if;
  else
    raise exception 'Tipo de aviso desconocido.' using errcode = '22023';
  end if;

  insert into public.correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v_para, left(v_asunto, 200), '<div style="font-family:Arial,sans-serif;font-size:14px">' || v_html || '</div>',
          'rotura_aviso_' || p_tipo, 'compras', v_adj)
  returning id into v_correo;
  return jsonb_build_object('enviado', true, 'correo_id', v_correo);
end $function$;
