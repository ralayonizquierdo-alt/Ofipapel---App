-- Roturas: la base de datos se pone al día con la app «Devoluciones y Roturas» de Rober, cuyas
-- pantallas pasan al ERP (17/12/2026). Había 0 expedientes al aplicarlo.
--
-- 1. Campos que la app usa y el ERP no tenía (nº de traspaso, nº de petición, rotura de transporte…).
-- 2. Origen «TRANSPORTE».
-- 3. El ERP DEJA DE MOVER STOCK por las roturas: el stock del ERP es una copia de GeminisWin, que
--    sigue siendo el maestro. El traspaso al 06 y la compra negativa se hacen en GeminisWin
--    (a mano o por Excel), igual que las compras.
-- 4. El circuito es el de la app: Bandeja de decisión → Reclamar a proveedor (ABONO_PROVEEDOR) →
--    al enviar la reclamación pasa a PENDIENTE → cuadre (abono y/o género en el mismo documento).
-- 5. El cuadre ya no crea una factura de abono en el ERP (iría duplicada con la de GeminisWin).

alter table public.rotura_expediente
  add column if not exists numero_traspaso text,
  add column if not exists numero_peticion text,
  add column if not exists empleado_entrega_numero text,
  add column if not exists coste_unitario numeric,
  add column if not exists traspaso_almacen4_numero text,
  add column if not exists rotura_transporte_id uuid,
  add column if not exists numero_pedido_geminis text,
  add column if not exists numero_factura_proveedor text,
  add column if not exists importe_factura_total numeric,
  add column if not exists parte_transporte_enviado_en timestamptz;

create index if not exists rotura_expediente_transporte_idx
  on public.rotura_expediente (rotura_transporte_id) where rotura_transporte_id is not null;

alter table public.rotura_expediente drop constraint if exists rotura_expediente_origen_rotura_check;
alter table public.rotura_expediente add constraint rotura_expediente_origen_rotura_check
  check (origen_rotura = any (array['REPARTO', 'PROVEEDOR', 'TIENDA', 'ALMACEN', 'TRANSPORTE']));

alter table public.rotura_cuadre
  add column if not exists traspaso_almacen4_numero text,
  add column if not exists registrado_geminis_en timestamptz,
  add column if not exists registrado_geminis_por text;

-- 3. Sin movimientos de stock en el ERP. Se deja la función (la llaman otras) pero no hace nada.
create or replace function roturas_privado.mover(p_expediente bigint, p_almacen text, p_sentido integer, p_tipo text, p_observaciones text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  -- GeminisWin es el maestro del stock: el ERP no apunta movimientos por roturas (17/12/2026).
  return;
end $function$;

-- Alta de una petición de abono (como la app: nº de traspaso y empleado que entrega).
create or replace function public.fn_rotura_crear(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text := public.fn_empleado_actual();
  v_art public.articulo;
  v_id bigint; v_numero text;
  v_clave uuid := nullif(p ->> 'clave_cliente', '')::uuid;
  v_cantidad numeric := nullif(p ->> 'cantidad', '')::numeric;
  v_proveedor text := nullif(btrim(p ->> 'proveedor_codigo'), '');
  v_almacen text := coalesce(nullif(btrim(p ->> 'almacen_codigo'), ''), roturas_privado.almacen_venta());
  v_origen text := upper(nullif(btrim(p ->> 'origen_rotura'), ''));
  v_motivo text := nullif(btrim(p ->> 'motivo'), '');
  v_coste numeric := nullif(p ->> 'coste_unitario', '')::numeric;
begin
  if not (public.fn_puede('/roturas-peticion') or public.fn_puede('/gestor-roturas')) then
    raise exception 'Sin permiso para registrar roturas.' using errcode = '42501';
  end if;
  if v_clave is not null then
    select id, numero into v_id, v_numero from public.rotura_expediente where clave_cliente = v_clave;
    if found then return jsonb_build_object('id', v_id, 'numero', v_numero, 'repetido', true); end if;
  end if;
  select * into v_art from public.articulo where codigo_interno = nullif(btrim(p ->> 'articulo_codigo'), '');
  if not found then raise exception 'El artículo no existe.' using errcode = '22023'; end if;
  v_proveedor := coalesce(v_proveedor, v_art.proveedor_habitual_codigo);
  if v_proveedor is null or not exists (select 1 from public.proveedor where codigo = v_proveedor) then
    raise exception 'Falta el proveedor (o no existe).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.almacen where codigo = v_almacen) then
    raise exception 'El almacén no existe.' using errcode = '22023';
  end if;
  if v_cantidad is null or v_cantidad <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.' using errcode = '22023'; end if;
  if v_motivo is null then raise exception 'Falta el motivo de la rotura.' using errcode = '22023'; end if;
  if v_origen is null or v_origen not in ('REPARTO', 'PROVEEDOR', 'TIENDA', 'ALMACEN') then
    raise exception 'Origen de la rotura no válido.' using errcode = '22023';
  end if;
  if v_origen = 'TIENDA' and nullif(btrim(p ->> 'procedencia'), '') is null then
    raise exception 'Falta indicar de qué tienda viene la rotura.' using errcode = '22023';
  end if;
  -- El nº de traspaso y el empleado que entrega los exige la pantalla nueva. Aquí no se exigen
  -- todavía para no romper la pantalla antigua, que sigue en vivo hasta que se publique la nueva.
  if v_coste is not null and v_coste < 0 then raise exception 'El coste no puede ser negativo.' using errcode = '22023'; end if;
  v_coste := coalesce(v_coste, nullif(v_art.precio_medio_compra, 0), nullif(v_art.coste_neto, 0));

  v_numero := roturas_privado.siguiente_numero();
  insert into public.rotura_expediente (
    numero, articulo_codigo, articulo_referencia, articulo_descripcion, proveedor_codigo, almacen_codigo, cantidad, motivo,
    descripcion, origen_rotura, procedencia, empleado_solicitante_codigo, empleado_entrega, empleado_entrega_numero,
    numero_traspaso, numero_peticion, fecha_compra, coste_unitario, importe_estimado,
    observaciones, creado_offline, sincronizado_en, clave_cliente, creado_por
  ) values (
    v_numero, v_art.codigo_interno,
    coalesce(nullif(btrim(p ->> 'articulo_referencia'), ''), v_art.codigo_compra_habitual),
    coalesce(v_art.descripcion, v_art.codigo_interno),
    v_proveedor, v_almacen, v_cantidad, v_motivo,
    -- El desperfecto es obligatorio: si no se detalla más, vale el propio motivo («Caja aplastada»…).
    coalesce(nullif(btrim(p ->> 'descripcion'), ''), v_motivo), v_origen, nullif(btrim(p ->> 'procedencia'), ''),
    v_quien, nullif(btrim(p ->> 'empleado_entrega'), ''), nullif(btrim(p ->> 'empleado_entrega_numero'), ''),
    nullif(btrim(p ->> 'numero_traspaso'), ''), nullif(btrim(p ->> 'numero_peticion'), ''),
    nullif(p ->> 'fecha_compra', '')::date, v_coste, round(v_cantidad * v_coste, 2),
    nullif(btrim(p ->> 'observaciones'), ''), coalesce((p ->> 'creado_offline')::boolean, false),
    case when coalesce((p ->> 'creado_offline')::boolean, false) then now() end, v_clave, v_quien
  ) returning id into v_id;
  insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
  values (v_id, null, 'PENDIENTE_COMPRAS', v_quien, 'Petición de abono registrada');
  return jsonb_build_object('id', v_id, 'numero', v_numero, 'repetido', false);
end $function$;

-- Rotura de transporte: un pedido llega con género dañado por la agencia. Un expediente por
-- artículo, todos con el mismo identificador de entrega, y directos a «Reclamar a proveedor».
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
  if v_pedido is null or v_factura is null or v_traspaso is null then
    raise exception 'Faltan el nº de pedido, el nº de factura o el nº de traspaso.' using errcode = '22023';
  end if;
  if v_total is not null and v_total < 0 then raise exception 'El importe total de la factura no es válido.' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'lineas') <> 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'Añade al menos un artículo dañado.' using errcode = '22023';
  end if;
  if jsonb_array_length(p -> 'lineas') > 60 then
    raise exception 'Demasiados artículos en un solo parte (máximo 60). Repártelo en dos.' using errcode = '22023';
  end if;
  select coalesce(nombre, codigo) into v_nombre from public.empleado where codigo = v_quien;

  for v_linea in select * from jsonb_array_elements(p -> 'lineas') loop
    select * into v_art from public.articulo where codigo_interno = nullif(btrim(v_linea ->> 'articulo_codigo'), '');
    if not found then raise exception 'Alguno de los artículos ya no existe en el catálogo.' using errcode = '22023'; end if;
    v_cantidad := nullif(v_linea ->> 'cantidad', '')::numeric;
    v_motivo := nullif(btrim(v_linea ->> 'motivo'), '');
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
      v_proveedor, roturas_privado.almacen_venta(), v_cantidad, v_motivo, v_motivo, 'TRANSPORTE', v_quien, v_nombre, v_quien,
      v_traspaso, v_coste, round(v_cantidad * v_coste, 2), v_obs, v_entrega, v_pedido, v_factura, v_total, v_quien
    ) returning id into v_id;
    insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
    values (v_id, null, 'ABONO_PROVEEDOR', v_quien,
            'Rotura de transporte en la recepción del pedido ' || v_pedido || ' (factura ' || v_factura || '). Pasa directa a reclamar al proveedor.');
    v_hechos := v_hechos || jsonb_build_object('id', v_id, 'numero', v_numero, 'articulo_codigo', v_art.codigo_interno);
  end loop;
  return jsonb_build_object('repetido', false, 'expedientes', v_hechos);
end $function$;

-- El parte de transporte (PDF con fotos) queda guardado en la entrega para que Compras lo vea.
create or replace function public.fn_rotura_transporte_parte(p_entrega uuid, p_pdf_ruta text, p_nombre text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_primero bigint; v_n integer; v_ruta text := btrim(coalesce(p_pdf_ruta, ''));
begin
  if not public.fn_rotura_ve() then raise exception 'Sin permiso de Roturas.' using errcode = '42501'; end if;
  select min(id), count(*) into v_primero, v_n from public.rotura_expediente where rotura_transporte_id = p_entrega;
  if v_n = 0 then raise exception 'No se encontró esa rotura de transporte.' using errcode = '22023'; end if;
  if v_ruta not like v_primero::text || '/%' or v_ruta like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_ruta) then
    raise exception 'No se encuentra el PDF del parte.' using errcode = '22023';
  end if;
  insert into public.rotura_documento (expediente_id, tipo, nombre, ruta, creado_por)
  values (v_primero, 'PDF', left(coalesce(nullif(btrim(p_nombre), ''), 'Parte de rotura de transporte.pdf'), 200), v_ruta, public.fn_empleado_actual())
  on conflict (ruta) do nothing;
  update public.rotura_expediente set parte_transporte_enviado_en = now(), reclamacion_pdf = v_ruta
   where rotura_transporte_id = p_entrega;
  return jsonb_build_object('articulos', v_n);
end $function$;

-- Reclamar: como en la app, se reclama lo que está en «Reclamar a proveedor» y, enviado el correo,
-- pasa a «Pendiente de respuesta».
create or replace function public.fn_rotura_reclamar(p_ids bigint[], p_para text, p_asunto text, p_cuerpo text, p_pdf_ruta text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text := public.fn_empleado_actual();
  v_n integer; v_prov integer; v_mal text; v_correo bigint; v_primero bigint;
  v_para text := regexp_replace(coalesce(p_para, ''), '\s', '', 'g');
  v_asunto text := nullif(btrim(p_asunto), '');
  v_cuerpo text := nullif(btrim(p_cuerpo), '');
  v_ruta text := btrim(coalesce(p_pdf_ruta, ''));
  v_html text; d text;
begin
  if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso para reclamar a proveedores.' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'No has marcado ningún expediente.' using errcode = '22023'; end if;

  perform 1 from public.rotura_expediente where id = any (p_ids) for update;
  select count(*), count(distinct proveedor_codigo), min(id),
         min(numero) filter (where anulado_en is not null or estado not in ('PENDIENTE_COMPRAS', 'ABONO_PROVEEDOR'))
    into v_n, v_prov, v_primero, v_mal
    from public.rotura_expediente where id = any (p_ids);
  if v_n <> cardinality(p_ids) then raise exception 'Alguno de los expedientes marcados no existe.' using errcode = '22023'; end if;
  if v_mal is not null then raise exception '% ya no está pendiente de reclamar.', v_mal using errcode = '22023'; end if;
  if v_prov > 1 then raise exception 'Todos los expedientes de una reclamación tienen que ser del mismo proveedor.' using errcode = '22023'; end if;

  if v_para = '' then raise exception 'Falta el correo del proveedor.' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '[;,]') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if v_asunto is null or v_cuerpo is null then raise exception 'Falta el asunto o el texto del correo.' using errcode = '22023'; end if;
  if v_ruta not like v_primero::text || '/%' or v_ruta like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_ruta) then
    raise exception 'No se encuentra el PDF de la reclamación.' using errcode = '22023';
  end if;

  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(v_cuerpo, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>';
  insert into public.correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v_para, left(v_asunto, 200), v_html, 'rotura_reclamacion', 'compras',
          jsonb_build_array(jsonb_build_object('bucket', 'roturas', 'ruta', v_ruta, 'nombre', 'reclamacion-ofipapel.pdf')))
  returning id into v_correo;

  insert into public.rotura_documento (expediente_id, tipo, nombre, ruta, creado_por)
  values (v_primero, 'PDF', 'Reclamación al proveedor.pdf', v_ruta, v_quien)
  on conflict (ruta) do nothing;

  insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
  select id, estado, case when estado = 'PENDIENTE_COMPRAS' then 'ABONO_PROVEEDOR' else 'PENDIENTE' end, v_quien, 'Reclamación enviada a ' || v_para
    from public.rotura_expediente where id = any (p_ids);
  -- Desde PENDIENTE_COMPRAS solo reclama la pantalla antigua (aún en vivo): quitar ese caso al retirarla.
  update public.rotura_expediente
     set estado = case when estado = 'PENDIENTE_COMPRAS' then 'ABONO_PROVEEDOR' else 'PENDIENTE' end, reclamacion_enviada_en = now(), reclamacion_correo_id = v_correo, reclamacion_pdf = v_ruta
   where id = any (p_ids);
  return jsonb_build_object('correo_id', v_correo, 'expedientes', v_n);
end $function$;

-- Cuadre como en la app: en un mismo documento del proveedor, cada artículo va como ABONO o como
-- COMPENSACIÓN CON GÉNERO. No toca stock ni crea factura en el ERP: lo que haya que registrar en
-- GeminisWin (compra negativa contra el 06) sale en Excel desde «Lotes cuadrados».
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
  if cardinality(v_comp) > 0 and v_traspaso is null then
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
    v_destino := case when v_tipo = 'COMPENSACION_GENERO' then 'COMPENSADO_DESTRUIR'
                      when v_x.estado = 'SEPARADO_PROVEEDOR' then 'ABONADO' else 'ABONADO_DESTRUIR' end;
    update public.rotura_expediente
       set estado = v_destino, tipo_cuadre = v_tipo, lote_cuadre = v_cuadre,
           compensacion_observaciones = v_obs,
           traspaso_almacen4_numero = case when v_tipo = 'COMPENSACION_GENERO' then v_traspaso end
     where id = v_x.id;
    insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
    values (v_x.id, v_x.estado, v_destino, v_quien,
            case when v_tipo = 'ABONO' and v_x.estado = 'SEPARADO_PROVEEDOR'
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

-- Compras marca un lote como ya registrado en GeminisWin (la compra negativa contra el 06).
create or replace function public.fn_rotura_cuadre_registrado(p_cuadre bigint, p_hecho boolean default true)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  update public.rotura_cuadre
     set registrado_geminis_en = case when p_hecho then now() end,
         registrado_geminis_por = case when p_hecho then public.fn_empleado_actual() end
   where id = p_cuadre;
  if not found then raise exception 'Ese lote no existe.' using errcode = '22023'; end if;
end $function$;

-- Correcciones desde la ficha: nº de petición, proveedor y cantidad.
create or replace function public.fn_rotura_editar(p_id bigint, p jsonb)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_x public.rotura_expediente; v_prov text; v_cant numeric; v_coste numeric;
begin
  if not public.fn_rotura_ve() then raise exception 'Sin permiso de Roturas.' using errcode = '42501'; end if;
  select * into v_x from public.rotura_expediente where id = p_id for update;
  if not found then raise exception 'El expediente no existe.' using errcode = '22023'; end if;
  if v_x.anulado_en is not null then raise exception 'El expediente está anulado.' using errcode = '22023'; end if;

  if p ? 'numero_peticion' then
    if not public.fn_puede('/gestor-roturas') then raise exception 'Solo Compras o Gerencia cambian el nº de petición.' using errcode = '42501'; end if;
    update public.rotura_expediente set numero_peticion = nullif(btrim(p ->> 'numero_peticion'), '') where id = p_id;
  end if;
  if p ? 'proveedor_codigo' or p ? 'cantidad' or p ? 'coste_unitario' then
    if v_x.tipo_cuadre is not null or exists (select 1 from public.rotura_estado where codigo = v_x.estado and final) then
      raise exception 'El expediente ya está cuadrado o cerrado: no se puede cambiar.' using errcode = '22023';
    end if;
  end if;
  if p ? 'proveedor_codigo' then
    v_prov := nullif(btrim(p ->> 'proveedor_codigo'), '');
    if v_prov is null or not exists (select 1 from public.proveedor where codigo = v_prov) then
      raise exception 'Proveedor no encontrado.' using errcode = '22023';
    end if;
    if v_x.reclamacion_enviada_en is not null then
      raise exception 'Ya se reclamó a su proveedor: no se puede cambiar.' using errcode = '22023';
    end if;
    update public.rotura_expediente set proveedor_codigo = v_prov where id = p_id;
  end if;
  if p ? 'cantidad' or p ? 'coste_unitario' then
    v_cant := coalesce(nullif(p ->> 'cantidad', '')::numeric, v_x.cantidad);
    v_coste := case when p ? 'coste_unitario' then nullif(p ->> 'coste_unitario', '')::numeric else v_x.coste_unitario end;
    if v_cant <= 0 then raise exception 'La cantidad tiene que ser mayor que cero.' using errcode = '22023'; end if;
    if v_coste < 0 then raise exception 'El coste no puede ser negativo.' using errcode = '22023'; end if;
    update public.rotura_expediente set cantidad = v_cant, coste_unitario = v_coste, importe_estimado = round(v_cant * v_coste, 2) where id = p_id;
  end if;
end $function$;

-- Corrección manual de estado (casos raros): solo Compras/Gerencia y siempre con motivo, que queda
-- en el historial. No vale para expedientes ya cuadrados (eso descuadraría el lote).
create or replace function public.fn_rotura_corregir_estado(p_id bigint, p_destino text, p_motivo text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_x public.rotura_expediente; v_motivo text := nullif(btrim(p_motivo), '');
begin
  if not public.fn_puede('/gestor-roturas') then raise exception 'No tienes permiso para corregir el estado de un expediente.' using errcode = '42501'; end if;
  if v_motivo is null then raise exception 'Explica el motivo de la corrección.' using errcode = '22023'; end if;
  if not exists (select 1 from public.rotura_estado where codigo = p_destino) then raise exception 'Estado no válido.' using errcode = '22023'; end if;
  select * into v_x from public.rotura_expediente where id = p_id for update;
  if not found then raise exception 'Expediente no encontrado.' using errcode = '22023'; end if;
  if v_x.anulado_en is not null then raise exception 'El expediente está anulado.' using errcode = '22023'; end if;
  if v_x.tipo_cuadre is not null then raise exception 'El expediente ya está cuadrado en un lote: no se corrige a mano.' using errcode = '22023'; end if;
  if v_x.estado = p_destino then raise exception 'Ya está en ese estado.' using errcode = '22023'; end if;
  update public.rotura_expediente set estado = p_destino where id = p_id;
  insert into public.rotura_historial (expediente_id, estado_anterior, estado_nuevo, empleado_codigo, observaciones)
  values (p_id, v_x.estado, p_destino, public.fn_empleado_actual(), 'Corrección manual: ' || v_motivo);
  return jsonb_build_object('id', p_id, 'estado_anterior', v_x.estado, 'estado', p_destino);
end $function$;

revoke all on function public.fn_rotura_transporte_crear(jsonb), public.fn_rotura_transporte_parte(uuid, text, text),
  public.fn_rotura_cuadrar_app(jsonb), public.fn_rotura_cuadre_registrado(bigint, boolean),
  public.fn_rotura_editar(bigint, jsonb), public.fn_rotura_corregir_estado(bigint, text, text) from public, anon;
grant execute on function public.fn_rotura_transporte_crear(jsonb), public.fn_rotura_transporte_parte(uuid, text, text),
  public.fn_rotura_cuadrar_app(jsonb), public.fn_rotura_cuadre_registrado(bigint, boolean),
  public.fn_rotura_editar(bigint, jsonb), public.fn_rotura_corregir_estado(bigint, text, text) to authenticated;
