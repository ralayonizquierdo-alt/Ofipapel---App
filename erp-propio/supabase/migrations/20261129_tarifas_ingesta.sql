-- Puerta para que Gemma (PC de Rober) suba las tarifas ya normalizadas, sin sesión de empleado (29/11/2026).
-- Las tarifas se cargan SIEMPRE inactivas: la comparativa solo mira precio_neto > 0 de tarifas activas, y una tarifa
-- «bruta» no tiene precio neto hasta que se cierre el descuento (otro frente). Activarla es un paso aparte.
--  · precio = precio de la tarifa por UNA unidad (precio del fichero / unidad_precio).
--  · precio_neto solo se rellena si tipo_precio = 'neto'. En 'bruto' o 'dudoso' queda vacío.
--  · No toca descuentos ni compra_proveedor_condicion.
alter table public.compra_tarifa_linea add column if not exists unidad_precio numeric not null default 1 check (unidad_precio > 0);
alter table public.compra_tarifa_linea add column if not exists unidades_embalaje numeric;
alter table public.compra_tarifa_linea add column if not exists tipo_precio text check (tipo_precio is null or tipo_precio in ('bruto', 'neto', 'dudoso'));
comment on column public.compra_tarifa_linea.unidad_precio is 'A cuántas unidades se refería el precio del fichero (1, 1000, caja…). precio ya va dividido.';
comment on column public.compra_tarifa_linea.tipo_precio is 'bruto = falta descuento; neto = ya es nuestro precio; dudoso = pendiente de decidir qué columna es.';

-- Clave del programa de tarifas (solo la huella; la clave vive en el PC de Rober).
create table if not exists reparto_privado.puente_tarifas (
  id smallserial primary key,
  equipo text not null,
  clave_sha256 text not null unique,
  creado_en timestamptz not null default now()
);
revoke all on reparto_privado.puente_tarifas from public, anon, authenticated;

create or replace function public.fn_tarifas_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select length(coalesce(p_clave, '')) >= 32
     and exists (select 1 from reparto_privado.puente_tarifas c where c.clave_sha256 = encode(sha256(convert_to(p_clave, 'UTF8')), 'hex'))
$$;
revoke all on function public.fn_tarifas_clave_ok(text) from public, anon, authenticated;

-- p_lineas: [{n, r (referencia), e (código de barras), d (descripción), p (precio), u (unidad_precio), emb, t (tipo_precio)}]
-- Volver a mandar el mismo archivo de un proveedor reemplaza sus líneas mientras la tarifa siga inactiva.
create or replace function public.fn_tarifa_ingesta(p_proveedor text, p_archivo text, p_fecha date, p_tipo_defecto text, p_lineas jsonb)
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
    values (p_proveedor, left(btrim(p_archivo), 200), coalesce(p_fecha, current_date), 'Gemma (tarifas-ingesta)') returning id into v_id;
  else
    delete from compra_tarifa_linea where tarifa_id = v_id;
    update compra_tarifa set fecha_tarifa = coalesce(p_fecha, fecha_tarifa), cargada_en = now() where id = v_id;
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
revoke all on function public.fn_tarifa_ingesta(text, text, date, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_tarifa_ingesta(text, text, date, text, jsonb) to service_role;
