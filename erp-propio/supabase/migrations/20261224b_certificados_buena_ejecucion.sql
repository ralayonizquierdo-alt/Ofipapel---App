-- Certificados de buena ejecución (Rober, 24/12/2026): «¿Cómo podríamos hacer para, en el futuro, tener ya los certificados
-- de buena ejecución firmados por el cliente?». En el concurso del IASS (CONT147/2026) pidieron subsanar la solvencia técnica
-- con 3 días naturales de plazo, y los certificados hubo que pedirlos todos a la vez.
--
-- Cómo funciona:
--  · certificado_familia_regla: qué familias de artículos van a cada grupo de CPV (gana el prefijo más largo; categoría
--    null = no cuenta). certificado_categoria: el CPV y el texto de cada grupo.
--  · certificado_venta_anual: ventas sin IGIC por año, cliente y grupo (se calcula con pg_cron de madrugada: recorrer un año
--    de líneas de GeminisWin tarda cerca de un minuto, más que lo que deja una pantalla).
--  · certificado_buena_ejecucion: un certificado por cliente (NIF) y año, con sus líneas por CPV y su estado
--    (propuesto → enviado → firmado; o rechazado / descartado). El PDF firmado se guarda en el almacenamiento «certificados».
--  · Cada día de enero a marzo, a las 04:17, se recalcula el año anterior y se proponen los certificados de los clientes
--    que pasan del mínimo (parámetro certificados.minimo, 3.000 € por defecto).
--  · Permiso: el de Licitaciones (/licitaciones/certificados cuelga de /licitaciones).

create schema if not exists certificado_privado;
revoke all on schema certificado_privado from public, anon, authenticated;

create table if not exists public.certificado_categoria (
  codigo text primary key,
  nombre text not null,
  cpv text not null,
  objeto text not null,
  orden smallint not null default 0
);

create table if not exists public.certificado_familia_regla (
  prefijo text primary key,
  categoria text references public.certificado_categoria(codigo)
);

insert into public.certificado_categoria (codigo, nombre, cpv, objeto, orden) values
  ('PAP', 'Papelería e impresos', '22800000-8', 'Material de papelería e impresos de papel o cartón (papel, sobres, blocs, cuadernos, archivo y carpetas)', 1),
  ('PUB', 'Publicidad y promocionales', '22462000-6', 'Material de publicidad y artículos promocionales', 2),
  ('INF', 'Informática y telecomunicaciones', '30200000-1', 'Equipo y material informático (consumibles de impresión, periféricos, equipos y accesorios) y telefonía', 3),
  ('ART', 'Artículos artísticos y de juego', '37000000-8', 'Material de bellas artes, manualidades, juegos y artículos recreativos', 4),
  ('MOB', 'Mobiliario', '39130000-2', 'Mobiliario de oficina (sillas, mesas, armarios, bucs y complementos)', 5)
on conflict (codigo) do nothing;

insert into public.certificado_familia_regla (prefijo, categoria) values
  ('55', 'PAP'), ('56', 'PAP'), ('58', 'PAP'), ('65', 'PAP'), ('11', 'PAP'),
  ('0550', 'PUB'),
  ('83', 'INF'), ('7080', 'INF'), ('7084', 'INF'),
  ('15', 'ART'), ('12', 'ART'),
  ('90', 'MOB'), ('96', 'MOB'), ('839102', 'MOB')
on conflict (prefijo) do nothing;

create table if not exists public.certificado_venta_anual (
  anio int not null,
  cliente_codigo text not null,
  categoria text not null references public.certificado_categoria(codigo),
  base numeric(14,2) not null,
  desde date,
  hasta date,
  dias int,
  calculado_en timestamptz not null default now(),
  primary key (anio, cliente_codigo, categoria)
);

create table if not exists public.certificado_buena_ejecucion (
  id bigint generated always as identity primary key,
  anio int not null,
  cliente_nif text not null,
  cliente_nombre text not null,
  cliente_codigos text[] not null default '{}',
  publico boolean not null default false,
  lineas jsonb not null default '[]',   -- [{categoria, cpv, objeto, importe, desde, hasta}]
  importe numeric(14,2) not null default 0,
  estado text not null default 'propuesto' check (estado in ('propuesto', 'enviado', 'firmado', 'rechazado', 'descartado')),
  email text,
  enviado_en timestamptz,
  envios int not null default 0,
  ultimo_correo_id bigint,
  firmado_en date,
  archivo_ruta text,
  nota text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (anio, cliente_nif)
);

alter table public.certificado_categoria enable row level security;
alter table public.certificado_familia_regla enable row level security;
alter table public.certificado_venta_anual enable row level security;
alter table public.certificado_buena_ejecucion enable row level security;

do $$
declare t text;
begin
  foreach t in array array['certificado_categoria', 'certificado_familia_regla', 'certificado_venta_anual', 'certificado_buena_ejecucion'] loop
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select fn_puede(''/licitaciones/certificados'')))', t || '_ver', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop trigger if exists %I on public.%I', 'trg_auditoria_' || t, t);
    if t <> 'certificado_venta_anual' then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
    end if;
  end loop;
end $$;

-- Almacenamiento privado de los certificados (el que se envía y el firmado).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('certificados', 'certificados', false, 15728640, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'certificados_sube') then
    create policy certificados_sube on storage.objects for insert to authenticated
      with check (bucket_id = 'certificados' and (select public.fn_puede('/licitaciones/certificados')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'certificados_lee') then
    create policy certificados_lee on storage.objects for select to authenticated
      using (bucket_id = 'certificados' and (select public.fn_puede('/licitaciones/certificados')));
  end if;
end $$;

-- Ventas de un año por cliente y grupo de CPV (sin IGIC, abonos restados).
create or replace function certificado_privado.recalcular(p_anio int)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  delete from certificado_venta_anual where anio = p_anio;
  with fam as (
    select f.codigo, (select r.categoria from certificado_familia_regla r where starts_with(f.codigo, r.prefijo)
                      order by length(r.prefijo) desc limit 1) cat
      from familia f
  )
  insert into certificado_venta_anual (anio, cliente_codigo, categoria, base, desde, hasta, dias)
  select p_anio, v.cliente_codigo, fam.cat, round(sum(coalesce(l.total_base, 0)), 2), min(l.fecha), max(l.fecha), count(distinct l.fecha)
    from gw_venta_linea l
    join gw_venta v on v.oficina = l.oficina and v.id_venta = l.id_venta
    join articulo a on a.codigo_interno = l.articulo_codigo
    join fam on fam.codigo = a.familia_codigo and fam.cat is not null
   where l.fecha between make_date(p_anio, 1, 1) and make_date(p_anio, 12, 31) and v.cliente_codigo is not null
   group by v.cliente_codigo, fam.cat
  having sum(coalesce(l.total_base, 0)) > 0;
  get diagnostics n = row_count;
  return n;
end $$;

-- Propone (o pone al día, si siguen sin enviar) los certificados de un año: un certificado por NIF con los grupos de CPV
-- en los que ese cliente pasa de 500 €, para los clientes que suman el mínimo en al menos un grupo. Fuera: genéricos,
-- librerías revendedoras (tipos 11 y 12), empleados (EEE) y clientes sin NIF.
create or replace function certificado_privado.proponer(p_anio int, p_minimo numeric)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_nuevos int; v_al_dia int;
begin
  with x as (
    select upper(btrim(c.nif)) nif, va.categoria, sum(va.base) base, min(va.desde) desde, max(va.hasta) hasta,
           (array_agg(coalesce(nullif(btrim(c.razon_social), ''), c.nombre) order by va.base desc))[1] nombre,
           (array_agg(nullif(btrim(c.email), '') order by va.base desc) filter (where nullif(btrim(c.email), '') is not null))[1] email
      from certificado_venta_anual va
      join cliente c on c.codigo = va.cliente_codigo
     where va.anio = p_anio and not coalesce(c.es_generico, false) and coalesce(btrim(c.nif), '') <> ''
       and coalesce(c.tipo_cliente_codigo, '') not in ('11', '12', 'EEE')
     group by 1, 2
  ), cli as (
    select x.nif, (array_agg(x.nombre order by x.base desc))[1] nombre, (array_agg(x.email) filter (where x.email is not null))[1] email,
           jsonb_agg(jsonb_build_object('categoria', x.categoria, 'cpv', k.cpv, 'objeto', k.objeto, 'importe', round(x.base, 2),
                                        'desde', x.desde, 'hasta', x.hasta) order by k.orden) filter (where x.base >= 500) lineas,
           sum(x.base) filter (where x.base >= 500) importe
      from x join certificado_categoria k on k.codigo = x.categoria
     group by x.nif
    having max(x.base) >= p_minimo
  ), ins as (
    insert into certificado_buena_ejecucion as c (anio, cliente_nif, cliente_nombre, cliente_codigos, publico, lineas, importe, email)
    select p_anio, cli.nif, cli.nombre,
           (select array_agg(distinct va.cliente_codigo order by va.cliente_codigo) from certificado_venta_anual va join cliente c2 on c2.codigo = va.cliente_codigo
             where va.anio = p_anio and upper(btrim(c2.nif)) = cli.nif),
           cli.nif ~ '^[PQS]', cli.lineas, round(cli.importe, 2), cli.email
      from cli
    on conflict (anio, cliente_nif) do update
       set lineas = excluded.lineas, importe = excluded.importe, cliente_codigos = excluded.cliente_codigos,
           email = coalesce(c.email, excluded.email), actualizado_en = now()
     where c.estado = 'propuesto' and (c.lineas is distinct from excluded.lineas)
    returning (xmax = 0) nuevo
  )
  select count(*) filter (where nuevo), count(*) filter (where not nuevo) into v_nuevos, v_al_dia from ins;
  return jsonb_build_object('nuevos', v_nuevos, 'actualizados', v_al_dia);
end $$;

create or replace function certificado_privado.minimo() returns numeric language sql stable security definer
set search_path = public, pg_temp as $$
  select coalesce((select (valor #>> '{}')::numeric from parametro where clave = 'certificados.minimo'), 3000)
$$;

-- Para pg_cron: año anterior, de enero a marzo (los abonos de enero también cuentan).
create or replace function certificado_privado.tarea_diaria()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_anio int := extract(year from now() at time zone 'Atlantic/Canary')::int - 1;
begin
  perform certificado_privado.recalcular(v_anio);
  perform certificado_privado.proponer(v_anio, certificado_privado.minimo());
end $$;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'certificados_buena_ejecucion';
  perform cron.schedule('certificados_buena_ejecucion', '17 4 * 1-3 *', 'select certificado_privado.tarea_diaria()');
end $$;

-- ===== Funciones de la pantalla =====

create or replace function public.fn_certificado_proponer(p_anio int, p_minimo numeric default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_min numeric := coalesce(p_minimo, certificado_privado.minimo());
begin
  if not fn_puede('/licitaciones/certificados') then raise exception 'Sin permiso de Licitaciones.' using errcode = '42501'; end if;
  if not exists (select 1 from certificado_venta_anual where anio = p_anio) then
    raise exception 'Las ventas de % aún no están calculadas: se calculan de madrugada (o pídeselo a Claude).', p_anio;
  end if;
  if p_minimo is not null then
    insert into parametro (clave, valor) values ('certificados.minimo', to_jsonb(v_min))
    on conflict (clave) do update set valor = excluded.valor;
  end if;
  return certificado_privado.proponer(p_anio, v_min) || jsonb_build_object('minimo', v_min);
end $$;

create or replace function public.fn_certificado_enviar(p_id bigint, p_para text, p_asunto text, p_texto text, p_ruta text, p_nombre text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_para text := btrim(coalesce(p_para, '')); d text; v_html text; v_correo bigint; v_remitente text; c record;
begin
  if not fn_puede('/licitaciones/certificados') then raise exception 'Sin permiso de Licitaciones.' using errcode = '42501'; end if;
  select * into c from certificado_buena_ejecucion where id = p_id for update;
  if not found then raise exception 'No encuentro el certificado %.', p_id; end if;
  if c.estado in ('firmado', 'descartado') then raise exception 'Este certificado está %: no se envía.', c.estado; end if;
  if v_para = '' then raise exception 'Falta el correo del cliente.' using errcode = '22023'; end if;
  foreach d in array regexp_split_to_array(v_para, '\s*[;,]\s*') loop
    if d <> '' and d !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then raise exception 'El correo «%» no es válido.', d using errcode = '22023'; end if;
  end loop;
  if nullif(btrim(p_asunto), '') is null or nullif(btrim(p_texto), '') is null then
    raise exception 'Falta el asunto o el texto del correo.' using errcode = '22023';
  end if;
  if coalesce(p_ruta, '') not like c.anio || '/' || c.id || '/%' or p_ruta like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'certificados' and o.name = p_ruta) then
    raise exception 'El PDF no está subido.' using errcode = '22023';
  end if;
  select nullif(btrim(e.email), '') into v_remitente from empleado e where e.codigo = fn_empleado_actual();
  if v_remitente is null or v_remitente !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$'
     or lower(split_part(v_remitente, '@', 2)) <> lower(split_part(coalesce((select correo_remitente from empresa order by codigo limit 1), ''), '@', 2)) then
    raise exception 'Para enviar desde el ERP necesitas un correo de Ofipapel en tu ficha de empleado (Archivo → Empleados).' using errcode = '22023';
  end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">'
         || replace(replace(replace(p_texto, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '</div>'
         || fn_firma_correo_html(fn_empleado_actual());
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos, remitente)
  values (v_para, left(btrim(p_asunto), 200), v_html, 'certificado', 'general',
          jsonb_build_array(jsonb_build_object('bucket', 'certificados', 'ruta', p_ruta,
                                               'nombre', coalesce(nullif(btrim(p_nombre), ''), 'certificado-buena-ejecucion.pdf'))),
          v_remitente)
  returning id into v_correo;
  update certificado_buena_ejecucion
     set estado = 'enviado', email = v_para, enviado_en = now(), envios = envios + 1, ultimo_correo_id = v_correo, actualizado_en = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'correo_id', v_correo, 'remitente', v_remitente);
end $$;

create or replace function public.fn_certificado_correo_estado(p_id bigint)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('enviado_en', enviado_en, 'error', error)
    from correo_pendiente where id = p_id and origen = 'certificado' and fn_puede('/licitaciones/certificados')
$$;

-- Firmado: con el PDF (o la foto) que ha devuelto el cliente.
create or replace function public.fn_certificado_firmado(p_id bigint, p_ruta text, p_fecha date default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/licitaciones/certificados') then raise exception 'Sin permiso de Licitaciones.' using errcode = '42501'; end if;
  if coalesce(p_ruta, '') not like '%/' || p_id || '/%' or p_ruta like '%..%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'certificados' and o.name = p_ruta) then
    raise exception 'El certificado firmado no está subido.' using errcode = '22023';
  end if;
  update certificado_buena_ejecucion
     set estado = 'firmado', archivo_ruta = p_ruta, firmado_en = coalesce(p_fecha, (now() at time zone 'Atlantic/Canary')::date), actualizado_en = now()
   where id = p_id;
  if not found then raise exception 'No encuentro el certificado %.', p_id; end if;
end $$;

-- Cambiar a mano: propuesto / rechazado / descartado, el correo y la nota, y si es Administración Pública.
create or replace function public.fn_certificado_cambiar(p_id bigint, p_estado text default null, p_email text default null,
                                                         p_nota text default null, p_publico boolean default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/licitaciones/certificados') then raise exception 'Sin permiso de Licitaciones.' using errcode = '42501'; end if;
  if p_estado is not null and p_estado not in ('propuesto', 'rechazado', 'descartado') then
    raise exception 'Estado no válido: %.', p_estado using errcode = '22023';
  end if;
  update certificado_buena_ejecucion
     set estado = coalesce(p_estado, estado),
         archivo_ruta = case when p_estado is not null then null else archivo_ruta end,
         firmado_en = case when p_estado is not null then null else firmado_en end,
         email = case when p_email is null then email else nullif(btrim(p_email), '') end,
         nota = case when p_nota is null then nota else nullif(btrim(p_nota), '') end,
         publico = coalesce(p_publico, publico),
         actualizado_en = now()
   where id = p_id;
  if not found then raise exception 'No encuentro el certificado %.', p_id; end if;
end $$;

revoke all on function public.fn_certificado_proponer(int, numeric), public.fn_certificado_enviar(bigint, text, text, text, text, text),
  public.fn_certificado_correo_estado(bigint), public.fn_certificado_firmado(bigint, text, date),
  public.fn_certificado_cambiar(bigint, text, text, text, boolean) from public, anon;
grant execute on function public.fn_certificado_proponer(int, numeric), public.fn_certificado_enviar(bigint, text, text, text, text, text),
  public.fn_certificado_correo_estado(bigint), public.fn_certificado_firmado(bigint, text, date),
  public.fn_certificado_cambiar(bigint, text, text, text, boolean) to authenticated;
