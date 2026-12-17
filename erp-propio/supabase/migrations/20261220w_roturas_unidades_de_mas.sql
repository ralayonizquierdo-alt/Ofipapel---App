-- Gestor de Devoluciones 2.0 · UNIDADES DE MÁS (Rober, 17/12/2026)
-- A veces un pedido de proveedor trae más unidades de las facturadas. No hay nada que reclamar ni que traspasar:
-- Almacén lo apunta y a Compras le llega un correo para que ponga esas unidades como BONIFICACIÓN en la liquidación.
-- No es un expediente de rotura (no se reclama, no se cuadra): va en su propia tabla, solo como registro y aviso.
-- La dirección del correo NO va en el código: es el parámetro «roturas.correo_compras». Sin dirección no se envía.

create table if not exists public.rotura_sobrante (
  id bigint generated always as identity primary key,
  parte uuid not null,
  proveedor_codigo text not null references public.proveedor(codigo),
  numero_pedido_geminis text not null,
  numero_factura_proveedor text not null,
  articulo_codigo text not null,
  articulo_referencia text,
  articulo_descripcion text,
  cantidad numeric not null check (cantidad >= 1),
  observaciones text,
  correo_id bigint,
  creado_por text,
  creado_en timestamptz not null default now(),
  unique (parte, articulo_codigo)
);
alter table public.rotura_sobrante enable row level security;
drop policy if exists rotura_sobrante_lee on public.rotura_sobrante;
create policy rotura_sobrante_lee on public.rotura_sobrante for select to authenticated using (public.fn_rotura_ve());
revoke all on public.rotura_sobrante from anon;
revoke insert, update, delete on public.rotura_sobrante from authenticated;
drop trigger if exists trg_auditoria_rotura_sobrante on public.rotura_sobrante;
create trigger trg_auditoria_rotura_sobrante after insert or update or delete on public.rotura_sobrante
  for each row execute function public.fn_auditoria_trigger();

create or replace function public.fn_rotura_sobrante_crear(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quien text := public.fn_empleado_actual();
  v_parte uuid := nullif(p ->> 'parte', '')::uuid;
  v_proveedor text := nullif(btrim(p ->> 'proveedor_codigo'), '');
  v_pedido text := nullif(btrim(p ->> 'numero_pedido_geminis'), '');
  v_factura text := nullif(btrim(p ->> 'numero_factura_proveedor'), '');
  v_obs text := nullif(btrim(p ->> 'observaciones'), '');
  v_para text := regexp_replace(replace(coalesce(public.fn_parametro_texto('roturas.correo_compras'), ''), ',', ';'), '\s', '', 'g');
  v_linea jsonb; v_art public.articulo; v_cantidad numeric; v_vistos text[] := '{}';
  v_nombre text; v_quien_nombre text; v_filas text; v_n integer; v_correo bigint; d text;
  esc constant text := '';
begin
  if not (public.fn_puede('/roturas-peticion') or public.fn_puede('/gestor-roturas')) then
    raise exception 'Sin permiso para registrar roturas.' using errcode = '42501';
  end if;
  if v_parte is null or v_proveedor is null then raise exception 'Falta indicar el proveedor.' using errcode = '22023'; end if;
  if v_pedido is null or v_factura is null then raise exception 'Faltan el nº de pedido o el nº de factura.' using errcode = '22023'; end if;
  select nombre into v_nombre from public.proveedor where codigo = v_proveedor;
  if not found then raise exception 'El proveedor no existe.' using errcode = '22023'; end if;

  -- Repetir el envío (mala conexión) no duplica nada.
  if not exists (select 1 from public.rotura_sobrante where parte = v_parte) then
    if jsonb_typeof(p -> 'lineas') <> 'array' or jsonb_array_length(p -> 'lineas') = 0 then
      raise exception 'Añade al menos un artículo que ha venido de más.' using errcode = '22023';
    end if;
    if jsonb_array_length(p -> 'lineas') > 60 then
      raise exception 'Demasiados artículos en un solo parte (máximo 60). Repártelo en dos.' using errcode = '22023';
    end if;
    for v_linea in select * from jsonb_array_elements(p -> 'lineas') loop
      select * into v_art from public.articulo where codigo_interno = nullif(btrim(v_linea ->> 'articulo_codigo'), '');
      if not found then raise exception 'Alguno de los artículos ya no existe en el catálogo.' using errcode = '22023'; end if;
      v_cantidad := nullif(v_linea ->> 'cantidad', '')::numeric;
      if v_cantidad is null or v_cantidad < 1 then raise exception 'Hay algún artículo sin cantidad.' using errcode = '22023'; end if;
      if v_art.codigo_interno = any (v_vistos) then
        raise exception 'Hay un artículo repetido en la lista: júntalo en una sola línea.' using errcode = '22023';
      end if;
      v_vistos := v_vistos || v_art.codigo_interno;
      insert into public.rotura_sobrante (parte, proveedor_codigo, numero_pedido_geminis, numero_factura_proveedor, articulo_codigo,
                                          articulo_referencia, articulo_descripcion, cantidad, observaciones, creado_por)
      values (v_parte, v_proveedor, v_pedido, v_factura, v_art.codigo_interno, v_art.codigo_compra_habitual,
              coalesce(v_art.descripcion, v_art.codigo_interno), v_cantidad, v_obs, v_quien);
    end loop;
  end if;

  if exists (select 1 from public.rotura_sobrante where parte = v_parte and correo_id is not null) then
    return jsonb_build_object('lineas', (select count(*) from public.rotura_sobrante where parte = v_parte), 'enviado', true);
  end if;
  if v_para = '' then
    return jsonb_build_object('lineas', (select count(*) from public.rotura_sobrante where parte = v_parte), 'enviado', false, 'motivo', 'sin_correo');
  end if;
  foreach d in array regexp_split_to_array(v_para, ';') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then
      return jsonb_build_object('lineas', (select count(*) from public.rotura_sobrante where parte = v_parte), 'enviado', false, 'motivo', 'correo_no_valido');
    end if;
  end loop;

  select coalesce(nombre, codigo) into v_quien_nombre from public.empleado where codigo = v_quien;
  select count(*), string_agg(format('<li><b>%s ud. de más</b> · Cód. %s · Ref. %s · %s</li>', trim(to_char(cantidad, 'FM999999990.###'), '.'),
           articulo_codigo, replace(replace(coalesce(articulo_referencia, '—'), '&', '&amp;'), '<', '&lt;'),
           replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;')), '' order by id),
         min(observaciones)
    into v_n, v_filas, v_obs
    from public.rotura_sobrante where parte = v_parte;
  insert into public.correo_pendiente (para, asunto, cuerpo_html, origen, buzon)
  values (v_para,
          left(format('Unidades de más · %s · pedido %s · factura %s', coalesce(v_nombre, v_proveedor), v_pedido, v_factura), 200),
          '<div style="font-family:Arial,sans-serif;font-size:14px">'
          || format('<p>Almacén ha recibido <b>unidades de más</b> de <b>%s</b> (pedido %s, factura %s): %s artículo(s).</p><ul>%s</ul>',
                    replace(replace(coalesce(v_nombre, v_proveedor), '&', '&amp;'), '<', '&lt;'),
                    replace(v_pedido, '<', '&lt;'), replace(v_factura, '<', '&lt;'), v_n, v_filas)
          || '<p>No hay nada que reclamar ni que traspasar. <b>Ponlas como bonificación en la liquidación de ese pedido.</b></p>'
          || case when v_obs is not null then format('<p>Observaciones de Almacén: %s</p>', replace(replace(v_obs, '&', '&amp;'), '<', '&lt;')) else '' end
          || format('<p>Lo ha apuntado: %s.</p>', replace(replace(coalesce(v_quien_nombre, v_quien, '—'), '&', '&amp;'), '<', '&lt;'))
          || '</div>',
          'rotura_aviso_sobrante', 'compras')
  returning id into v_correo;
  update public.rotura_sobrante set correo_id = v_correo where parte = v_parte;
  return jsonb_build_object('lineas', v_n, 'enviado', true, 'correo_id', v_correo);
end $function$;

revoke all on function public.fn_rotura_sobrante_crear(jsonb) from public, anon;
grant execute on function public.fn_rotura_sobrante_crear(jsonb) to authenticated, service_role;
