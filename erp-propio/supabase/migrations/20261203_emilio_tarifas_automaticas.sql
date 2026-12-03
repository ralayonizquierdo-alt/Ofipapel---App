-- E-milio carga SOLO las tarifas en el ERP (Rober, 3/12/2026: «une E-milio con Gemma»). Hasta hoy E-milio guardaba el
-- fichero y la carga de precios la hacía Gemma a mano (convertir_tarifa.py + subir_tarifa.py en el PC de Rober).
--
-- · Cada tarifa en Excel/CSV/ODS con proveedor (llegue por correo, por «Subir tarifa» o reclasificada a mano como tarifa)
--   deja una orden «cargar_tarifa» para E-milio (trigger). E-milio lee la hoja y:
--     - si el proveedor tiene su FORMATO confirmado (qué columna es referencia, EAN, descripción, precio…), la carga con
--       fn_tarifa_ingesta, SIEMPRE desactivada, como hasta ahora;
--     - si no, la IA propone el formato y queda «por confirmar»: se confirma UNA vez en Gestor 2.0 → Correo de
--       proveedores, y las siguientes tarifas de ese proveedor entran solas.
-- · Las tarifas en PDF no se cargan solas (miles de líneas leídas con IA no son fiables): siguen a mano.
-- · El resultado de cada carga queda en correo_proveedor_documento.tarifa_carga.

create table if not exists public.compra_tarifa_formato (
  proveedor_codigo text primary key references public.proveedor(codigo),
  formato jsonb not null,           -- {hoja, fila_cabecera, columnas: {referencia, ean, descripcion, precio, unidad_precio, embalaje}, tipo_precio, unidad_precio}
  estado text not null default 'propuesto' check (estado in ('propuesto', 'confirmado')),
  muestra jsonb,                    -- cabecera y primeras filas de la hoja con la que se propuso, para confirmarlo viéndola
  documento_id bigint references public.correo_proveedor_documento(id) on delete set null,
  propuesto_en timestamptz not null default now(),
  confirmado_por text,
  confirmado_en timestamptz
);
comment on table public.compra_tarifa_formato is 'Formato de la tarifa en Excel de cada proveedor: con él E-milio carga solo sus tarifas (desactivadas).';
alter table public.compra_tarifa_formato enable row level security;
revoke all on public.compra_tarifa_formato from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_tarifa_formato_lee' and polrelid = 'public.compra_tarifa_formato'::regclass) then
    create policy compra_tarifa_formato_lee on public.compra_tarifa_formato for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_tarifa_formato') then
    create trigger trg_auditoria_compra_tarifa_formato after insert or update or delete on public.compra_tarifa_formato
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

alter table public.correo_proveedor_documento add column if not exists tarifa_carga jsonb;
comment on column public.correo_proveedor_documento.tarifa_carga is
  'Carga automática de la tarifa en el ERP: {estado: en_cola | por_confirmar | cargada | error, tarifa, guardadas, emparejadas, mensaje, en}.';

-- Quién la cargó: E-milio o Gemma (antes siempre decía Gemma).
drop function if exists public.fn_tarifa_ingesta(text, text, date, text, jsonb);
create or replace function public.fn_tarifa_ingesta(p_proveedor text, p_archivo text, p_fecha date, p_tipo_defecto text, p_lineas jsonb,
                                                     p_cargada_por text default 'Gemma (tarifas-ingesta)')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' set statement_timeout to '180s' as $$
declare v_id bigint; v_filas int; v_emp int; v_ref int; v_ean int; v_rep int;
begin
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  if nullif(btrim(p_archivo), '') is null then raise exception 'Falta el nombre del archivo.'; end if;
  if p_tipo_defecto is not null and p_tipo_defecto not in ('bruto', 'neto', 'dudoso') then raise exception 'tipo_precio debe ser bruto, neto o dudoso.'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 or jsonb_array_length(p_lineas) > 20000 then
    raise exception 'Se esperan entre 1 y 20.000 líneas por envío.';
  end if;
  if exists (select 1 from compra_tarifa where proveedor_codigo = p_proveedor and archivo = left(btrim(p_archivo), 200) and activa) then
    raise exception 'Ese archivo ya está activo en el ERP; no se reemplaza.';
  end if;
  select id into v_id from compra_tarifa where proveedor_codigo = p_proveedor and archivo = left(btrim(p_archivo), 200) and not activa order by id desc limit 1;
  if v_id is null then
    insert into compra_tarifa (proveedor_codigo, archivo, fecha_tarifa, cargada_por)
    values (p_proveedor, left(btrim(p_archivo), 200), coalesce(p_fecha, current_date), left(coalesce(p_cargada_por, 'Gemma (tarifas-ingesta)'), 60)) returning id into v_id;
  else
    delete from compra_tarifa_linea where tarifa_id = v_id;
    update compra_tarifa set fecha_tarifa = coalesce(p_fecha, fecha_tarifa), cargada_en = now(),
                             cargada_por = left(coalesce(p_cargada_por, cargada_por), 60) where id = v_id;
  end if;

  with l as (
    select (x->>'n')::int n, left(nullif(btrim(x->>'r'), ''), 60) r, nullif(regexp_replace(coalesce(x->>'e', ''), '\D', '', 'g'), '') e,
           left(nullif(btrim(x->>'d'), ''), 200) d, (x->>'p')::numeric p,
           coalesce(nullif((x->>'u')::numeric, 0), 1) u, nullif((x->>'emb')::numeric, 0) emb,
           coalesce(nullif(x->>'t', ''), p_tipo_defecto) t
      from jsonb_array_elements(p_lineas) x
     where (x->>'p') is not null and (x->>'p')::numeric >= 0 and (x->>'n') is not null
  ),
  por_ref as (
    select distinct on (l.n) l.n, ap.articulo_codigo art
      from l join articulo_proveedor ap on ap.proveedor_codigo = p_proveedor and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(l.r)
     where fn_ref_normal(l.r) is not null
     order by l.n, ap.articulo_codigo
  ),
  por_ref2 as (
    select distinct on (l.n) l.n, ar.codigo_interno art
      from l join articulo ar on ar.proveedor_habitual_codigo = p_proveedor and fn_ref_normal(ar.codigo_compra_habitual) = fn_ref_normal(l.r)
     where fn_ref_normal(l.r) is not null and not exists (select 1 from por_ref q where q.n = l.n)
     order by l.n, ar.codigo_interno
  ),
  por_ean as (
    select distinct on (l.n) l.n, coalesce(b.articulo_codigo, ar.codigo_interno) art
      from l
      left join articulo_codigo_barras b on b.codigo_barras = l.e
      left join articulo ar on ar.codigo_barras_principal = l.e and b.articulo_codigo is null
     where l.e is not null and length(l.e) >= 8 and coalesce(b.articulo_codigo, ar.codigo_interno) is not null
       and not exists (select 1 from por_ref q where q.n = l.n) and not exists (select 1 from por_ref2 q where q.n = l.n)
     order by l.n, coalesce(b.articulo_codigo, ar.codigo_interno)
  )
  insert into compra_tarifa_linea (tarifa_id, linea, referencia, ean, descripcion, precio, descuento_pct, precio_neto, articulo_codigo, emparejado_por, unidad_precio, unidades_embalaje, tipo_precio)
  select v_id, l.n, l.r, l.e, l.d, round(l.p / l.u, 6), 0, case when l.t = 'neto' then round(l.p / l.u, 6) end,
         coalesce(a.art, a2.art, e.art), case when coalesce(a.art, a2.art) is not null then 'referencia' when e.art is not null then 'ean' end,
         l.u, l.emb, l.t
    from l left join por_ref a on a.n = l.n left join por_ref2 a2 on a2.n = l.n left join por_ean e on e.n = l.n
  on conflict (tarifa_id, linea) do nothing;

  select count(*), count(articulo_codigo), count(*) filter (where emparejado_por = 'referencia'), count(*) filter (where emparejado_por = 'ean')
    into v_filas, v_emp, v_ref, v_ean from compra_tarifa_linea where tarifa_id = v_id;
  select coalesce(sum(c - 1), 0) into v_rep from (select count(*) c from compra_tarifa_linea where tarifa_id = v_id and articulo_codigo is not null group by articulo_codigo having count(*) > 1) z;
  update compra_tarifa set filas = v_filas, emparejadas = v_emp where id = v_id;
  return jsonb_build_object('ok', true, 'tarifa', v_id, 'activa', false, 'recibidas', jsonb_array_length(p_lineas), 'guardadas', v_filas,
                            'emparejadas', v_emp, 'por_referencia', v_ref, 'por_ean', v_ean, 'sin_emparejar', v_filas - v_emp,
                            'lineas_repetidas_del_mismo_articulo', v_rep);
end $$;
revoke all on function public.fn_tarifa_ingesta(text, text, date, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.fn_tarifa_ingesta(text, text, date, text, jsonb, text) to service_role;

-- Orden «cargar_tarifa» para E-milio: una por documento, sin repetir mientras haya otra pendiente.
create or replace function public.fn_tarifa_encolar(p_documento bigint)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if exists (select 1 from agente_orden where agente = 'correo_proveedores' and orden = 'cargar_tarifa' and estado = 'pendiente'
              and (parametros->>'documento')::bigint = p_documento) then
    return;
  end if;
  insert into agente_orden (agente, orden, parametros, estado) values ('correo_proveedores', 'cargar_tarifa', jsonb_build_object('documento', p_documento), 'pendiente');
  update correo_proveedor_documento set tarifa_carga = jsonb_build_object('estado', 'en_cola', 'en', now()) where id = p_documento;
end $$;
revoke all on function public.fn_tarifa_encolar(bigint) from public, anon, authenticated;

create or replace function public.fn_correo_tarifa_a_cola()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.tipo = 'tarifa' and new.proveedor_codigo is not null and coalesce(new.archivo, '') ~* '\.(xlsx|xlsm|xls|csv|ods)$'
     and (tg_op = 'INSERT' or old.tipo is distinct from 'tarifa' or old.proveedor_codigo is distinct from new.proveedor_codigo) then
    perform fn_tarifa_encolar(new.id);
  end if;
  return null;
end $$;
drop trigger if exists trg_correo_tarifa_a_cola on public.correo_proveedor_documento;
create trigger trg_correo_tarifa_a_cola after insert or update of tipo, proveedor_codigo on public.correo_proveedor_documento
  for each row execute function public.fn_correo_tarifa_a_cola();

-- Desde la pantalla: confirmar (o corregir) el formato de un proveedor y cargar esa tarifa; o volver a cargar una tarifa.
create or replace function public.fn_tarifa_formato_confirmar(p_proveedor text, p_formato jsonb, p_documento bigint default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare c jsonb := p_formato->'columnas';
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos. Pídeselo a Luis.' using errcode = '42501';
  end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No encuentro el proveedor %.', p_proveedor; end if;
  if jsonb_typeof(c) <> 'object' or (c->>'precio') is null or ((c->>'referencia') is null and (c->>'ean') is null) then
    raise exception 'Elige al menos la columna del precio y la de la referencia (o la del código de barras).';
  end if;
  if coalesce(p_formato->>'tipo_precio', '') not in ('bruto', 'neto', 'dudoso') then
    raise exception 'Di si el precio de la tarifa es bruto (falta el descuento) o neto (ya es nuestro precio).';
  end if;
  insert into compra_tarifa_formato (proveedor_codigo, formato, estado, documento_id, confirmado_por, confirmado_en)
  values (p_proveedor, p_formato, 'confirmado', p_documento, fn_empleado_actual()::text, now())
  on conflict (proveedor_codigo) do update set formato = excluded.formato, estado = 'confirmado',
    documento_id = coalesce(excluded.documento_id, compra_tarifa_formato.documento_id),
    confirmado_por = excluded.confirmado_por, confirmado_en = excluded.confirmado_en;
  if p_documento is not null then perform fn_tarifa_encolar(p_documento); end if;
end $$;
revoke all on function public.fn_tarifa_formato_confirmar(text, jsonb, bigint) from public, anon;
grant execute on function public.fn_tarifa_formato_confirmar(text, jsonb, bigint) to authenticated;

create or replace function public.fn_tarifa_cargar(p_documento bigint)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare d record;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos. Pídeselo a Luis.' using errcode = '42501';
  end if;
  select tipo, proveedor_codigo, archivo into d from correo_proveedor_documento where id = p_documento;
  if not found then raise exception 'No encuentro el documento %.', p_documento; end if;
  if d.tipo <> 'tarifa' then raise exception 'Solo se cargan tarifas: márcalo antes como tarifa.'; end if;
  if d.proveedor_codigo is null then raise exception 'Asigna antes el proveedor a esta tarifa.'; end if;
  if coalesce(d.archivo, '') !~* '\.(xlsx|xlsm|xls|csv|ods)$' then
    raise exception 'Solo se cargan solas las tarifas en Excel o CSV. Una tarifa en PDF hay que pasarla a Excel.';
  end if;
  perform fn_tarifa_encolar(p_documento);
end $$;
revoke all on function public.fn_tarifa_cargar(bigint) from public, anon;
grant execute on function public.fn_tarifa_cargar(bigint) to authenticated;
