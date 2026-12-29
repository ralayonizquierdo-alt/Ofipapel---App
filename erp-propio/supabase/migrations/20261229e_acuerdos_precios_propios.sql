-- Acuerdos de precios hechos en el ERP (Rober, 29/12/2026): subir una tarifa en Excel (la de Quantum que manda su jefe de
-- compras, revisada) como acuerdo nuevo «QUANTUM 2027», para calcular ahí los precios nuevos y sacar el Excel para
-- importarlo en GeminisWin. Código ERP-0001, ERP-0002… Sus artículos van en acuerdo_precio_linea_extra. El coste «del
-- acuerdo» se toma, si se pide, del acuerdo de GeminisWin que sustituye (así se ve cuánto ha subido); si no, el de hoy.

create sequence if not exists public.acuerdo_precio_propio_seq;
create table if not exists public.acuerdo_precio_propio (
  codigo text primary key default 'ERP-' || lpad(nextval('public.acuerdo_precio_propio_seq')::text, 4, '0'),
  concepto text not null,
  fecha date not null default (now() at time zone 'Atlantic/Canary')::date,
  fecha_desde date,
  fecha_hasta date,
  cliente_tarifa text,
  observaciones text,
  creado_por text,
  creado_en timestamptz not null default now()
);
alter table public.acuerdo_precio_propio enable row level security;
drop policy if exists acuerdo_precio_propio_ver on public.acuerdo_precio_propio;
create policy acuerdo_precio_propio_ver on public.acuerdo_precio_propio for select to authenticated using ((select fn_puede('/acuerdos-precios')));
drop trigger if exists trg_auditoria_acuerdo_precio_propio on public.acuerdo_precio_propio;
create trigger trg_auditoria_acuerdo_precio_propio after insert or update or delete on public.acuerdo_precio_propio
  for each row execute function fn_auditoria_trigger();

create or replace function reparto_privado.acuerdo_existe(p_codigo text) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from gw_modificacion_precio where codigo = p_codigo)
      or exists (select 1 from acuerdo_precio_propio where codigo = p_codigo)
$$;

-- Lista: los de GeminisWin y los del ERP.
do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdos_precios_lista(boolean)'::regprocedure);
begin
  if v_def like '%acuerdo_precio_propio%' then return; end if;
  v_def := replace(v_def, $a$    select g.* from gw_modificacion_precio g
     where p_todos or g.fecha_hasta >= current_date - 60$a$,
    $a$    select g.codigo, g.concepto, g.fecha, g.fecha_desde, g.fecha_hasta, g.cliente_tarifa, g.observaciones, false propio
      from gw_modificacion_precio g
     where p_todos or g.fecha_hasta >= current_date - 60
    union all
    select p.codigo, p.concepto, p.fecha, p.fecha_desde, p.fecha_hasta, p.cliente_tarifa, p.observaciones, true
      from acuerdo_precio_propio p$a$);
  v_def := replace(v_def, $a$'codigo', m.codigo, 'concepto', m.concepto,$a$, $a$'codigo', m.codigo, 'propio', m.propio, 'concepto', m.concepto,$a$);
  v_def := replace(v_def, $a$                                                         from gw_modificacion_precio s where s.codigo = f.sustituido_por),$a$,
    $a$                                                         from (select codigo, concepto, fecha_hasta from gw_modificacion_precio
                                                               union all select codigo, concepto, fecha_hasta from acuerdo_precio_propio) s
                                                        where s.codigo = f.sustituido_por),$a$);
  execute v_def;
end $$;

-- Guardar ficha y añadir artículos: también en los acuerdos del ERP.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.fn_acuerdo_precio_guardar(text, text, text, jsonb)'::regprocedure);
  v_def := replace(v_def, 'not exists (select 1 from gw_modificacion_precio where codigo = p_codigo)', 'not reparto_privado.acuerdo_existe(p_codigo)');
  v_def := replace(v_def, 'not exists (select 1 from gw_modificacion_precio where codigo = btrim(p_sustituido_por))', 'not reparto_privado.acuerdo_existe(btrim(p_sustituido_por))');
  execute v_def;
  v_def := pg_get_functiondef('public.fn_acuerdo_precio_anadir(text, text, numeric, text)'::regprocedure);
  v_def := replace(v_def, 'not exists (select 1 from gw_modificacion_precio where codigo = p_codigo)', 'not reparto_privado.acuerdo_existe(p_codigo)');
  execute v_def;
end $$;

-- Crear un acuerdo del ERP desde una lista (código + precio). p_costes_de: acuerdos de GeminisWin de los que tomar el coste
-- del acuerdo (el más reciente que tenga el artículo); p_clientes_de: acuerdo del que copiar a quién se aplica.
create or replace function public.fn_acuerdo_precio_crear(p_concepto text, p_fecha_hasta date, p_tarifa text, p_lineas jsonb,
  p_costes_de text[] default null, p_clientes_de text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_cod text; v_no text[] := '{}'; e jsonb; v_art text; v_n int := 0; v_precio numeric;
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if nullif(btrim(p_concepto), '') is null then raise exception 'Pon el nombre del acuerdo.'; end if;
  insert into acuerdo_precio_propio (concepto, fecha_hasta, cliente_tarifa, observaciones, creado_por)
  values (btrim(p_concepto), p_fecha_hasta, nullif(btrim(p_tarifa), ''),
          case when nullif(btrim(p_tarifa), '') is not null then 'PRECIOS EN T-' || btrim(p_tarifa) end, coalesce(fn_empleado_actual(), 'ERP'))
  returning codigo into v_cod;
  for e in select * from jsonb_array_elements(coalesce(p_lineas, '[]')) loop
    v_precio := nullif(e ->> 'precio', '')::numeric;
    select codigo_interno into v_art from articulo
     where codigo_interno = btrim(e ->> 'codigo') or ltrim(codigo_interno, '0 ') = ltrim(btrim(e ->> 'codigo'), '0')
     order by codigo_interno = btrim(e ->> 'codigo') desc limit 1;
    if v_art is null or v_precio is null then v_no := v_no || (e ->> 'codigo'); continue; end if;
    insert into acuerdo_precio_linea_extra (codigo, articulo_codigo, precio, coste_al_anadir, origen, creado_por)
    select v_cod, v_art, v_precio,
           coalesce((select l.precio_liquido from gw_modificacion_precio_linea l join gw_modificacion_precio m on m.codigo = l.codigo
                      where l.articulo_codigo = v_art and l.codigo = any(coalesce(p_costes_de, '{}')) and l.precio_liquido > 0
                      order by m.fecha desc limit 1), a.precio_liquidado),
           'Excel', coalesce(fn_empleado_actual(), 'ERP')
      from articulo a where a.codigo_interno = v_art
    on conflict (codigo, articulo_codigo) do update set precio = excluded.precio;
    v_n := v_n + 1;
  end loop;
  if p_clientes_de is not null then
    insert into acuerdo_precio_cliente (codigo, cliente_codigo, tipo_cliente_codigo, origen)
    select v_cod, cliente_codigo, tipo_cliente_codigo, 'manual' from acuerdo_precio_cliente where codigo = p_clientes_de
    on conflict do nothing;
  end if;
  return jsonb_build_object('codigo', v_cod, 'articulos', v_n, 'no_encontrados', to_jsonb(v_no));
end $$;

create or replace function public.fn_acuerdo_precio_borrar_propio(p_codigo text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  if not exists (select 1 from acuerdo_precio_propio where codigo = p_codigo) then raise exception 'Solo se pueden borrar los acuerdos hechos en el ERP.'; end if;
  delete from acuerdo_precio_linea_extra where codigo = p_codigo;
  delete from acuerdo_precio_cliente where codigo = p_codigo;
  delete from acuerdo_precio_ficha where codigo = p_codigo;
  delete from acuerdo_precio_propio where codigo = p_codigo;
end $$;

revoke all on function public.fn_acuerdo_precio_crear(text, date, text, jsonb, text[], text), public.fn_acuerdo_precio_borrar_propio(text) from public, anon;
grant execute on function public.fn_acuerdo_precio_crear(text, date, text, jsonb, text[], text), public.fn_acuerdo_precio_borrar_propio(text) to authenticated;
