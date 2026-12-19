-- Catálogos impresos (Rober, 19/12/2026). El primero es el Catálogo Escolar: NO sale de la tarifa, sale de un
-- Excel que gerencia sube cada año (código de venta, descripción, precio). Se sube, se actualizan los precios
-- y se imprime una vez, en campaña escolar. El orden del Excel es el orden del catálogo.
create table if not exists public.catalogo_impreso (
  id bigint generated always as identity primary key,
  titulo text not null check (btrim(titulo) <> ''),
  subtitulo text,
  por_fila smallint not null default 4 check (por_fila in (3, 4, 5)),
  archivo text,
  cargado_por text,
  cargado_en timestamptz,
  creado_por text default public.fn_empleado_actual(),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create table if not exists public.catalogo_impreso_linea (
  catalogo_id bigint not null references public.catalogo_impreso (id) on delete cascade,
  orden integer not null,
  codigo text not null,                 -- tal cual viene en el Excel (código de venta)
  articulo_codigo text,                 -- el artículo del ERP, si se ha encontrado
  descripcion text,
  precio numeric(12, 2),
  primary key (catalogo_id, orden)
);
create index if not exists catalogo_impreso_linea_articulo on public.catalogo_impreso_linea (articulo_codigo);
alter table public.catalogo_impreso enable row level security;
alter table public.catalogo_impreso_linea enable row level security;
revoke all on public.catalogo_impreso, public.catalogo_impreso_linea from anon;
grant select, insert, update, delete on public.catalogo_impreso to authenticated;
grant select on public.catalogo_impreso_linea to authenticated;   -- las líneas solo se escriben con fn_catalogo_cargar
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'catalogo_impreso_todo') then
    create policy catalogo_impreso_todo on public.catalogo_impreso for all to authenticated
      using ((select public.fn_puede('/catalogos-impresos'))) with check ((select public.fn_puede('/catalogos-impresos')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'catalogo_impreso_linea_leer') then
    create policy catalogo_impreso_linea_leer on public.catalogo_impreso_linea for select to authenticated
      using ((select public.fn_puede('/catalogos-impresos')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_catalogo_impreso') then
    create trigger trg_auditoria_catalogo_impreso after insert or update or delete on public.catalogo_impreso
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

insert into public.permiso (codigo, descripcion, modulo, tipo, orden)
values ('/catalogos-impresos', 'Catálogos impresos', 'Ventas', 'menu', 20)
on conflict (codigo) do nothing;
insert into public.rol_permiso (rol_id, permiso_codigo)
select distinct rp.rol_id, '/catalogos-impresos' from public.rol_permiso rp where rp.permiso_codigo = '/presupuestos'
on conflict do nothing;

-- Carga el Excel del año: sustituye TODAS las líneas del catálogo por las nuevas, en el orden del Excel.
-- p_lineas: [{ "codigo": "14725", "descripcion": "...", "precio": 1.06 }, ...]
-- El artículo se busca por código de venta y, si no, por código interno (con o sin ceros delante).
create or replace function public.fn_catalogo_cargar(p_id bigint, p_archivo text, p_lineas jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_total int; v_sin int;
begin
  if not fn_puede('/catalogos-impresos') then raise exception 'Sin permiso para los catálogos impresos.' using errcode = '42501'; end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El Excel no trae ninguna línea. Tiene que llevar las columnas cod_venta, descrip y Precio.' using errcode = '22023';
  end if;
  if not exists (select 1 from catalogo_impreso where id = p_id) then raise exception 'Ese catálogo no existe.' using errcode = '22023'; end if;
  delete from catalogo_impreso_linea where catalogo_id = p_id;
  insert into catalogo_impreso_linea (catalogo_id, orden, codigo, articulo_codigo, descripcion, precio)
  select p_id, t.ord::int, c.codigo,
         coalesce((select a.codigo_interno from articulo a where a.codigo_venta = c.codigo limit 1),
                  (select a.codigo_interno from articulo a where a.codigo_interno = c.codigo limit 1),
                  (select a.codigo_interno from articulo a where ltrim(a.codigo_interno, '0') = ltrim(c.codigo, '0') and c.codigo ~ '^[0-9]+$' limit 1)),
         nullif(btrim(t.l ->> 'descripcion'), ''),
         case when (t.l ->> 'precio') ~ '^[0-9]+([.][0-9]+)?$' then round((t.l ->> 'precio')::numeric, 2) end
  from jsonb_array_elements(p_lineas) with ordinality as t(l, ord)
  cross join lateral (select btrim(t.l ->> 'codigo') as codigo) c
  where c.codigo <> '';
  select count(*), count(*) filter (where articulo_codigo is null) into v_total, v_sin from catalogo_impreso_linea where catalogo_id = p_id;
  update catalogo_impreso set archivo = p_archivo, cargado_por = fn_empleado_actual(), cargado_en = now(), actualizado_en = now() where id = p_id;
  return jsonb_build_object('lineas', v_total, 'sin_articulo', v_sin);
end $$;
revoke all on function public.fn_catalogo_cargar(bigint, text, jsonb) from public, anon;
grant execute on function public.fn_catalogo_cargar(bigint, text, jsonb) to authenticated;

-- Todo lo que hace falta para pintar el catálogo: cada línea con su foto, su familia y su sección.
-- Sección = familia de 4 cifras (p. ej. «MATERIAL ESCOLAR»); subfamilia = la de 6 cifras.
create or replace function public.fn_catalogo_datos(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/catalogos-impresos') then raise exception 'Sin permiso para los catálogos impresos.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'orden', l.orden, 'codigo', l.codigo, 'precio', l.precio,
      'nombre', coalesce(nullif(btrim(a.descripcion), ''), l.descripcion),
      'encontrado', a.codigo_interno is not null,
      'de_baja', a.fecha_baja is not null,
      'imagen', nullif(a.imagen_url, ''),
      'seccion_codigo', f2.codigo, 'seccion', coalesce(nullif(btrim(f2.web_descripcion), ''), f2.descripcion),
      'familia_codigo', f.codigo, 'familia', coalesce(nullif(btrim(f.web_descripcion), ''), f.descripcion)
    ) order by l.orden)
    from catalogo_impreso_linea l
    left join articulo a on a.codigo_interno = l.articulo_codigo
    left join familia f on f.codigo = a.familia_codigo
    left join familia f2 on f2.codigo = f.nivel2
    where l.catalogo_id = p_id), '[]'::jsonb);
end $$;
revoke all on function public.fn_catalogo_datos(bigint) from public, anon;
grant execute on function public.fn_catalogo_datos(bigint) to authenticated;
