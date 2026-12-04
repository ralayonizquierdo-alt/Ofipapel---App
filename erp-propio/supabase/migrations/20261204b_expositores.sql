-- EXPOSITORES SURTIDOS (Rober, 4/12/2026): Apli y Cabero (Finocam) venden expositores que nosotros damos de entrada artículo a
-- artículo, no como expositor. El proveedor manda el desglose (Apli: un Excel por expositor junto a la factura, «MR12044_ES_….xlsx»,
-- con la cabecera del expositor y debajo REF / EAN / DESCRIPCIÓN / UDS EXPOSITOR / TARIFA). Aquí se guarda ese contenido y, al sacar
-- el Excel de entrada para GeminisWin, cada línea de expositor se cambia por sus artículos (fn_compras_desglosar_lineas).
-- Los datos (referencias, precios) NO van en este fichero: el repositorio es público. Se cargan desde E-milio o desde el ERP.

create table if not exists public.compra_expositor (
  id bigint generated always as identity primary key,
  proveedor_codigo text not null references public.proveedor(codigo),
  referencia text not null,                -- referencia del proveedor del expositor (MR12044)
  ean text,
  descripcion text,
  articulo_codigo text,                    -- nuestro artículo del expositor (el que se pide), si está dado de alta
  unidades numeric,                        -- unidades que trae en total
  tarifa_total numeric,                    -- precio de tarifa del expositor = suma de su contenido
  origen text not null default 'manual',   -- correo | manual
  documento_id bigint,                     -- correo_proveedor_documento del que salió
  archivo text,
  actualizado_en timestamptz not null default now(),
  actualizado_por text,
  unique (proveedor_codigo, referencia)
);
create table if not exists public.compra_expositor_linea (
  expositor_id bigint not null references public.compra_expositor(id) on delete cascade,
  linea integer not null,
  referencia text,
  ean text,
  descripcion text,
  unidades numeric not null check (unidades > 0),
  tarifa numeric,                          -- precio de tarifa por unidad
  articulo_codigo text,                    -- nuestro artículo; null = no está dado de alta (artículo nuevo)
  primary key (expositor_id, linea)
);
comment on table public.compra_expositor is 'Expositores surtidos de proveedor y su contenido: al dar la entrada en GeminisWin se desglosan artículo a artículo.';

do $$
declare t text;
begin
  foreach t in array array['compra_expositor', 'compra_expositor_linea'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    if not exists (select 1 from pg_policy where polname = t || '_lee' and polrelid = ('public.' || t)::regclass) then
      execute format('create policy %I on public.%I for select to authenticated using ((select public.fn_puede(''/gestor-pedidos-proveedor'')))', t || '_lee', t);
    end if;
    if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_' || t) then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
    end if;
  end loop;
end $$;
create index if not exists compra_expositor_articulo on public.compra_expositor (articulo_codigo);

/** Nuestro artículo para una referencia o EAN de un proveedor (o de otra ficha suya con el mismo NIF: Apli tiene dos). */
create or replace function public.fn_expositor_articulo(p_proveedor text, p_ref text, p_ean text)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with provs as (
    select p2.codigo from proveedor p1 join proveedor p2 on p2.codigo = p1.codigo
        or (nullif(p1.nif, '') is not null and p2.nif = p1.nif)
     where p1.codigo = p_proveedor)
  select coalesce(
    (select ap.articulo_codigo from articulo_proveedor ap
      where ap.proveedor_codigo in (select codigo from provs) and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(p_ref)
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select a.codigo_interno from articulo a
      where a.proveedor_habitual_codigo in (select codigo from provs) and fn_ref_normal(a.codigo_compra_habitual) = fn_ref_normal(p_ref)
      order by a.codigo_interno limit 1),
    (select b.articulo_codigo from articulo_codigo_barras b where nullif(p_ean, '') is not null and b.codigo_barras = p_ean limit 1),
    (select a.codigo_interno from articulo a where nullif(p_ean, '') is not null and a.codigo_barras_principal = p_ean limit 1))
$$;

/**
 * Guarda (o sustituye) el desglose de un expositor. p_cab = {referencia, ean, descripcion, unidades, tarifa_total};
 * p_lineas = [{referencia, ean, descripcion, unidades, tarifa}]. Empareja expositor y contenido con nuestros artículos.
 */
create or replace function public.fn_expositor_guardar(p_proveedor text, p_cab jsonb, p_lineas jsonb, p_origen text default 'manual',
                                                       p_documento bigint default null, p_archivo text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_id bigint; v_ref text := upper(btrim(p_cab->>'referencia')); v_n int; v_emp int;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  if nullif(v_ref, '') is null then raise exception 'Falta la referencia del expositor.'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 or jsonb_array_length(p_lineas) > 500 then
    raise exception 'El desglose tiene que traer entre 1 y 500 artículos.';
  end if;
  insert into compra_expositor (proveedor_codigo, referencia, ean, descripcion, articulo_codigo, unidades, tarifa_total, origen, documento_id, archivo, actualizado_por)
  values (p_proveedor, left(v_ref, 60), nullif(regexp_replace(coalesce(p_cab->>'ean', ''), '\D', '', 'g'), ''), left(p_cab->>'descripcion', 200),
          fn_expositor_articulo(p_proveedor, v_ref, regexp_replace(coalesce(p_cab->>'ean', ''), '\D', '', 'g')),
          nullif(p_cab->>'unidades', '')::numeric, nullif(p_cab->>'tarifa_total', '')::numeric, coalesce(p_origen, 'manual'), p_documento, p_archivo,
          coalesce((select email from auth.users where id = auth.uid()), 'E-milio (correo)'))
  on conflict (proveedor_codigo, referencia) do update set
    ean = excluded.ean, descripcion = excluded.descripcion, articulo_codigo = excluded.articulo_codigo, unidades = excluded.unidades,
    tarifa_total = excluded.tarifa_total, origen = excluded.origen, documento_id = excluded.documento_id, archivo = excluded.archivo,
    actualizado_en = now(), actualizado_por = excluded.actualizado_por
  returning id into v_id;
  delete from compra_expositor_linea where expositor_id = v_id;
  insert into compra_expositor_linea (expositor_id, linea, referencia, ean, descripcion, unidades, tarifa, articulo_codigo)
  select v_id, x.n, left(upper(btrim(x.l->>'referencia')), 60), nullif(regexp_replace(coalesce(x.l->>'ean', ''), '\D', '', 'g'), ''),
         left(x.l->>'descripcion', 200), (x.l->>'unidades')::numeric, nullif(x.l->>'tarifa', '')::numeric,
         fn_expositor_articulo(p_proveedor, x.l->>'referencia', regexp_replace(coalesce(x.l->>'ean', ''), '\D', '', 'g'))
    from jsonb_array_elements(p_lineas) with ordinality x(l, n)
   where coalesce((x.l->>'unidades')::numeric, 0) > 0;
  -- Sin la tarifa total en la cabecera, la suma del contenido.
  update compra_expositor e set tarifa_total = coalesce(e.tarifa_total, s.t), unidades = coalesce(e.unidades, s.u)
    from (select sum(unidades * tarifa) t, sum(unidades) u from compra_expositor_linea where expositor_id = v_id) s where e.id = v_id;
  select count(*), count(articulo_codigo) into v_n, v_emp from compra_expositor_linea where expositor_id = v_id;
  return jsonb_build_object('expositor', v_id, 'referencia', v_ref, 'articulos', v_n, 'emparejados', v_emp,
                            'expositor_dado_de_alta', (select articulo_codigo is not null from compra_expositor where id = v_id));
end $$;

/**
 * Líneas del Excel de entrada de GeminisWin con los expositores desglosados. Cada línea cuyo artículo (o referencia) es un
 * expositor con desglose se cambia por su contenido: unidades = las del artículo × expositores pedidos; precio = la tarifa del
 * artículo × (precio del expositor en el pedido / tarifa del expositor en el desglose), para que el total no cambie aunque la
 * tarifa haya subido; mismo descuento e IGIC. Las demás líneas, tal cual. Cada línea desglosada lleva «desglose» (la
 * referencia del expositor) y «nuevo» = true si el artículo no está dado de alta en el ERP.
 */
create or replace function public.fn_compras_desglosar_lineas(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with provs as (
    select p2.codigo from proveedor p1 join proveedor p2 on p2.codigo = p1.codigo
        or (nullif(p1.nif, '') is not null and p2.nif = p1.nif)
     where p1.codigo = p_proveedor),
  l as (select x.l, x.n from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) with ordinality x(l, n)),
  ex as (
    select l.n, (select e.id from compra_expositor e
                  where e.proveedor_codigo in (select codigo from provs)
                    and ((nullif(l.l->>'articulo', '') is not null and e.articulo_codigo = l.l->>'articulo')
                         or fn_ref_normal(e.referencia) = fn_ref_normal(l.l->>'ref'))
                    and exists (select 1 from compra_expositor_linea c where c.expositor_id = e.id)
                  order by (e.articulo_codigo = l.l->>'articulo') desc nulls last, e.actualizado_en desc limit 1) id
      from l),
  salida as (
    -- líneas normales
    select l.n, 0 sub, l.l
      from l join ex on ex.n = l.n where ex.id is null
    union all
    -- expositores desglosados
    select l.n, c.linea,
           jsonb_build_object(
             'ean', coalesce(nullif(a.codigo_barras_principal, ''), c.ean, ''),
             'marca', coalesce(a.marca_codigo, l.l->>'marca', ''),
             'ref', coalesce(c.referencia, ''),
             'descripcion', coalesce(a.descripcion, c.descripcion, ''),
             'cajas', null, 'uds_caja', null,
             'unidades', c.unidades * (l.l->>'unidades')::numeric,
             'precio', round(coalesce(c.tarifa, 0) * f.factor, 4),
             'descuento', coalesce((l.l->>'descuento')::numeric, 0),
             'igic', coalesce((l.l->>'igic')::numeric, 0),
             'importe', round(c.unidades * (l.l->>'unidades')::numeric * coalesce(c.tarifa, 0) * f.factor
                              * (1 - coalesce((l.l->>'descuento')::numeric, 0) / 100), 2),
             'familia', coalesce(a.familia_codigo, l.l->>'familia', ''),
             'articulo', c.articulo_codigo,
             'desglose', e.referencia,
             'nuevo', c.articulo_codigo is null)
      from l join ex on ex.n = l.n
      join compra_expositor e on e.id = ex.id
      join compra_expositor_linea c on c.expositor_id = e.id
      left join articulo a on a.codigo_interno = c.articulo_codigo
      cross join lateral (select case when coalesce(e.tarifa_total, 0) > 0 and coalesce((l.l->>'precio')::numeric, 0) > 0
                                      then (l.l->>'precio')::numeric / e.tarifa_total else 1 end factor) f)
  select coalesce(jsonb_agg(s.l order by s.n, s.sub), '[]'::jsonb) from salida s
$$;
revoke all on function public.fn_expositor_guardar(text, jsonb, jsonb, text, bigint, text) from public, anon;
revoke all on function public.fn_compras_desglosar_lineas(text, jsonb) from public, anon;
revoke all on function public.fn_expositor_articulo(text, text, text) from public, anon;
grant execute on function public.fn_expositor_guardar(text, jsonb, jsonb, text, bigint, text) to authenticated;
grant execute on function public.fn_compras_desglosar_lineas(text, jsonb) to authenticated;

-- E-milio guarda los desgloses que llegan por correo con su propio tipo (aplicada aparte como «correo_tipo_desglose»).
alter table public.correo_proveedor_documento drop constraint correo_proveedor_documento_tipo_check;
alter table public.correo_proveedor_documento add constraint correo_proveedor_documento_tipo_check
  check (tipo in ('propuesta', 'factura', 'albaran', 'tarifa', 'plantilla', 'desglose', 'otro', 'sin_clasificar'));
