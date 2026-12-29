-- NEXA consulta «el cerebro» (Rober, 27/12/2026).
-- El original vive en el repositorio privado RAX-OS, carpeta conocimiento/. Aquí hay una COPIA de solo lectura, partida por
-- apartados: la carga la función cerebro-ingesta cada vez que cambia la rama principal. Nadie la edita desde el ERP.
-- Quién lee cada ficha lo dice su cabecera (quien_ve): grupos de acceso en minúsculas o «todos». Los administradores leen
-- todo; sin quien_ve, solo ellos. Lo aplica la base (RLS), así que vale también para consultar_bd.

create or replace function public.fn_cerebro_normaliza(p text) returns text
language sql immutable parallel safe set search_path to 'pg_catalog' as $$
  select translate(lower(coalesce(p, '')), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc')
$$;

create table if not exists public.cerebro_apartado (
  ruta text not null,
  orden integer not null,
  titulo text not null,
  apartado text not null,
  resumen text not null default '',
  responsable text not null default '',
  estado text not null default 'borrador',
  revisado date,
  quien_ve text[] not null default '{administradores}',
  temas text[] not null default '{}',
  otros_nombres text[] not null default '{}',
  texto text not null,
  busca tsvector not null,
  actualizado_en timestamptz not null default now(),
  primary key (ruta, orden)
);
comment on table public.cerebro_apartado is 'Copia de solo lectura del cerebro (RAX-OS, conocimiento/), por apartados. La usa NEXA. No se edita aquí.';
create index if not exists cerebro_apartado_busca_idx on public.cerebro_apartado using gin (busca);

create or replace function public.fn_cerebro_puede(p_quien_ve text[]) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select public.fn_es_administrador() or exists (
    select 1 from public.empleado e left join public.rol r on r.id = e.rol_id
    where e.auth_user_id = auth.uid() and e.activo
      and ('todos' = any (p_quien_ve) or lower(r.codigo) = any (p_quien_ve)))
$$;
revoke all on function public.fn_cerebro_puede(text[]) from public, anon;
grant execute on function public.fn_cerebro_puede(text[]) to authenticated, service_role;

alter table public.cerebro_apartado enable row level security;
drop policy if exists cerebro_apartado_lee on public.cerebro_apartado;
create policy cerebro_apartado_lee on public.cerebro_apartado for select to authenticated using (public.fn_cerebro_puede(quien_ve));
revoke all on public.cerebro_apartado from anon, authenticated;
grant select on public.cerebro_apartado to authenticated;
grant all on public.cerebro_apartado to service_role;

create or replace trigger trg_auditoria_cerebro_apartado after insert or update or delete on public.cerebro_apartado
  for each row execute function public.fn_auditoria_trigger();

-- Carga completa: solo toca lo que ha cambiado (así la auditoría apunta cambios de verdad). Solo el servidor.
create or replace function public.fn_cerebro_cargar(p_filas jsonb) returns jsonb
language plpgsql set search_path to 'public', 'pg_temp' as $$
declare v_n int; v_cambia int; v_borra int;
begin
  select count(*) into v_n from jsonb_array_elements(p_filas);
  if v_n < 50 then raise exception 'Cerebro: llegan solo % apartados; no se cambia nada.', v_n; end if;
  with f as (
    select * from jsonb_to_recordset(p_filas) as x(ruta text, orden int, titulo text, apartado text, resumen text, responsable text,
      estado text, revisado date, quien_ve text[], temas text[], otros_nombres text[], texto text)
  ), n as (
    select f.ruta, f.orden, f.titulo, f.apartado, f.resumen, f.responsable, f.estado, f.revisado,
      case when cardinality(f.quien_ve) > 0 then f.quien_ve else '{administradores}'::text[] end as quien_ve,
      coalesce(f.temas, '{}') as temas, coalesce(f.otros_nombres, '{}') as otros_nombres, f.texto,
      setweight(to_tsvector('spanish', fn_cerebro_normaliza(f.titulo || ' ' || f.apartado)), 'A')
      || setweight(to_tsvector('spanish', fn_cerebro_normaliza(array_to_string(f.otros_nombres, ' ') || ' ' || array_to_string(f.temas, ' ') || ' ' || f.resumen)), 'C')
      || setweight(to_tsvector('spanish', fn_cerebro_normaliza(f.texto)), 'B') as busca
    from f
  )
  insert into cerebro_apartado as c (ruta, orden, titulo, apartado, resumen, responsable, estado, revisado, quien_ve, temas, otros_nombres, texto, busca)
  select ruta, orden, titulo, apartado, resumen, responsable, estado, revisado, quien_ve, temas, otros_nombres, texto, busca from n
  on conflict (ruta, orden) do update set titulo = excluded.titulo, apartado = excluded.apartado, resumen = excluded.resumen,
    responsable = excluded.responsable, estado = excluded.estado, revisado = excluded.revisado, quien_ve = excluded.quien_ve,
    temas = excluded.temas, otros_nombres = excluded.otros_nombres, texto = excluded.texto, busca = excluded.busca, actualizado_en = now()
  where (c.titulo, c.apartado, c.resumen, c.responsable, c.estado, c.revisado, c.quien_ve, c.temas, c.otros_nombres, c.texto, c.busca)
    is distinct from (excluded.titulo, excluded.apartado, excluded.resumen, excluded.responsable, excluded.estado, excluded.revisado,
      excluded.quien_ve, excluded.temas, excluded.otros_nombres, excluded.texto, excluded.busca);
  get diagnostics v_cambia = row_count;
  delete from cerebro_apartado c where not exists (
    select 1 from jsonb_to_recordset(p_filas) as x(ruta text, orden int) where x.ruta = c.ruta and x.orden = c.orden);
  get diagnostics v_borra = row_count;
  return jsonb_build_object('apartados', v_n, 'cambiados', v_cambia, 'borrados', v_borra);
end $$;
revoke all on function public.fn_cerebro_cargar(jsonb) from public, anon, authenticated;
grant execute on function public.fn_cerebro_cargar(jsonb) to service_role;

-- Búsqueda de NEXA, con los permisos de quien pregunta. Con p_ficha devuelve la ficha entera; si no, los 6 apartados que mejor casan.
create or replace function public.fn_cerebro_buscar(p_texto text, p_ficha text default null) returns jsonb
language plpgsql stable set search_path to 'public', 'pg_temp' as $$
declare v_q tsquery; v_r jsonb;
begin
  if nullif(btrim(p_ficha), '') is null then
    select string_agg(quote_literal(lexeme), ' | ')::tsquery into v_q
      from unnest(to_tsvector('spanish', fn_cerebro_normaliza(left(p_texto, 500))));
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) - 'puntos' order by t.puntos desc, t.ruta, t.orden), '[]') into v_r from (
    select c.ruta as ficha, c.ruta, c.orden, c.titulo, c.apartado, c.responsable, c.estado, c.revisado, left(c.texto, 5000) as texto,
      case when v_q is null then 0 else ts_rank(c.busca, v_q, 1) end as puntos
    from cerebro_apartado c
    where case when v_q is null then c.ruta = btrim(p_ficha) else c.busca @@ v_q end
    order by puntos desc, c.ruta, c.orden limit case when v_q is null then 60 else 6 end) t;
  return v_r;
end $$;
revoke all on function public.fn_cerebro_buscar(text, text) from public, anon;
grant execute on function public.fn_cerebro_buscar(text, text) to authenticated, service_role;
