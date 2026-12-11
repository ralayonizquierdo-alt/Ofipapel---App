-- Licitaciones (Rober, 11/12/2026): Titsa invita por Vortal a pequeñas licitaciones y, al adjudicarlas, manda un Excel
-- con lo que ofertó cada licitador y la mejor oferta en amarillo. Hasta ahora se copiaban a mano a una «comparativa» en
-- Excel (una hoja por sección: material de oficina, consumibles informáticos y mobiliario) para saber a qué precio
-- ofertar. Aquí queda el histórico: se sube el Excel tal cual (Ventas → Licitaciones) y se consulta por artículo.
--   licitacion         una por expediente (sale del nombre del fichero: OFCSDACM081126PP… → «OFCSDACM 08/1126»)
--   licitacion_linea   los artículos pedidos
--   licitacion_oferta  el precio de cada licitador por artículo, y si se lo adjudicaron
-- Subir otra vez el mismo expediente (p. ej. el «__mod» de una corrección) sustituye sus líneas.

create table if not exists public.licitacion (
  id bigint generated always as identity primary key,
  cliente text not null default 'TITSA',
  expediente text not null,
  fecha date,
  seccion text not null check (seccion in ('oficina', 'consumibles', 'mobiliario')),
  departamento text,
  fichero text,
  origen text not null default 'vortal' check (origen in ('vortal', 'comparativa')),
  importado_por text,
  importado_en timestamptz not null default now(),
  unique (cliente, expediente)
);

create table if not exists public.licitacion_linea (
  id bigint generated always as identity primary key,
  licitacion_id bigint not null references public.licitacion (id) on delete cascade,
  orden integer not null,
  descripcion text not null,
  unidad text,
  cantidad numeric,
  precio_minimo numeric
);
create index if not exists licitacion_linea_lic_idx on public.licitacion_linea (licitacion_id, orden);

create table if not exists public.licitacion_oferta (
  linea_id bigint not null references public.licitacion_linea (id) on delete cascade,
  licitador text not null,
  precio numeric,
  total numeric,
  adjudicada boolean not null default false,
  primary key (linea_id, licitador)
);
create index if not exists licitacion_oferta_licitador_idx on public.licitacion_oferta (licitador);

do $$
declare t text;
begin
  foreach t in array array['licitacion', 'licitacion_linea', 'licitacion_oferta'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_ver', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select fn_puede(''/licitaciones'')))', t || '_ver', t);
    execute format('drop policy if exists %I on public.%I', t || '_borrar', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select fn_puede(''/licitaciones'')))', t || '_borrar', t);
    execute format('drop trigger if exists %I on public.%I', 'trg_auditoria_' || t, t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
  end loop;
end $$;
-- La sección y el departamento se pueden corregir a mano.
drop policy if exists licitacion_modificar on public.licitacion;
create policy licitacion_modificar on public.licitacion for update to authenticated
  using ((select fn_puede('/licitaciones'))) with check ((select fn_puede('/licitaciones')));

-- Clave para reconocer al mismo licitador aunque venga escrito distinto («Fungibles 7 Islas, S.L» / «…S.L.»).
create or replace function public.fn_licitador_clave(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;
create index if not exists licitacion_oferta_clave_idx on public.licitacion_oferta (fn_licitador_clave(licitador));

-- Importa una licitación: {cliente?, expediente, fecha?, seccion, departamento?, fichero?, origen?,
--   lineas: [{descripcion, unidad?, cantidad?, precio_minimo?, ofertas: [{licitador, precio?, total?, adjudicada?}]}]}
create or replace function public.fn_licitacion_importar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cliente text := coalesce(nullif(btrim(p ->> 'cliente'), ''), 'TITSA');
  v_exp text := nullif(btrim(regexp_replace(p ->> 'expediente', '\s+', ' ', 'g')), '');
  v_id bigint;
  v_habia boolean;
  v_linea bigint;
  l jsonb;
  o jsonb;
  v_orden int := 0;
  v_lic text;
  v_n int := 0;
begin
  if not fn_puede('/licitaciones') then raise exception 'Sin permiso de Licitaciones.' using errcode = '42501'; end if;
  if v_exp is null then raise exception 'Falta el nº de expediente.'; end if;
  if jsonb_typeof(p -> 'lineas') <> 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'El expediente % no trae artículos.', v_exp;
  end if;

  select id into v_id from licitacion where cliente = v_cliente and expediente = v_exp for update;
  v_habia := found;
  if v_habia then
    update licitacion
       set fecha = coalesce((p ->> 'fecha')::date, fecha), seccion = p ->> 'seccion',
           departamento = coalesce(nullif(btrim(p ->> 'departamento'), ''), departamento),
           fichero = coalesce(nullif(p ->> 'fichero', ''), fichero), origen = coalesce(p ->> 'origen', 'vortal'),
           importado_por = coalesce(fn_empleado_actual(), 'ERP'), importado_en = now()
     where id = v_id;
    delete from licitacion_linea where licitacion_id = v_id;
  else
    insert into licitacion (cliente, expediente, fecha, seccion, departamento, fichero, origen, importado_por)
    values (v_cliente, v_exp, (p ->> 'fecha')::date, p ->> 'seccion', nullif(btrim(p ->> 'departamento'), ''),
            nullif(p ->> 'fichero', ''), coalesce(p ->> 'origen', 'vortal'), coalesce(fn_empleado_actual(), 'ERP'))
    returning id into v_id;
  end if;

  for l in select * from jsonb_array_elements(p -> 'lineas') loop
    continue when nullif(btrim(l ->> 'descripcion'), '') is null;
    v_orden := v_orden + 1;
    insert into licitacion_linea (licitacion_id, orden, descripcion, unidad, cantidad, precio_minimo)
    values (v_id, v_orden, btrim(l ->> 'descripcion'), nullif(btrim(l ->> 'unidad'), ''),
            (l ->> 'cantidad')::numeric, (l ->> 'precio_minimo')::numeric)
    returning id into v_linea;
    for o in select * from jsonb_array_elements(coalesce(l -> 'ofertas', '[]'::jsonb)) loop
      v_lic := nullif(btrim(regexp_replace(o ->> 'licitador', '\s+', ' ', 'g')), '');
      continue when v_lic is null;
      -- El mismo licitador, con el nombre con que ya está guardado.
      select lo.licitador into v_lic from licitacion_oferta lo
       where fn_licitador_clave(lo.licitador) = fn_licitador_clave(v_lic) limit 1;
      v_lic := coalesce(v_lic, nullif(btrim(regexp_replace(o ->> 'licitador', '\s+', ' ', 'g')), ''));
      insert into licitacion_oferta (linea_id, licitador, precio, total, adjudicada)
      values (v_linea, v_lic, (o ->> 'precio')::numeric, (o ->> 'total')::numeric, coalesce((o ->> 'adjudicada')::boolean, false))
      on conflict (linea_id, licitador) do nothing;
    end loop;
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('id', v_id, 'expediente', v_exp, 'sustituida', v_habia, 'lineas', v_n);
end $$;
revoke all on function public.fn_licitacion_importar(jsonb) from public, anon;
grant execute on function public.fn_licitacion_importar(jsonb) to authenticated;

-- Resumen por licitación (listado): totales por licitador y quién ganó cada cosa.
create or replace view public.v_licitacion_resumen with (security_invoker = true) as
select l.id, l.cliente, l.expediente, l.fecha, l.seccion, l.departamento, l.fichero, l.origen, l.importado_en,
       (select count(*) from licitacion_linea ll where ll.licitacion_id = l.id) as lineas,
       (select coalesce(jsonb_agg(x order by x.total nulls last), '[]'::jsonb) from (
          select o.licitador, sum(o.total) as total, count(*) filter (where o.adjudicada) as ganadas, count(*) as ofertadas
            from licitacion_linea ll join licitacion_oferta o on o.linea_id = ll.id
           where ll.licitacion_id = l.id group by o.licitador) x) as licitadores
  from licitacion l;
grant select on public.v_licitacion_resumen to authenticated;
