-- Fotógrafo: el cupo de Google sale de la cuenta de SerpApi, no de un tope fijo de 200 al mes (Rober, 7/12/2026:
-- «SerpApi ya tiene crédito nuevamente»). La Edge Function pregunta a SerpApi cuántas búsquedas quedan (Account API,
-- no gasta búsquedas) y lo apunta aquí; fn_fotografo_hay_trabajo lo usa para saber si puede volver a tirar de Google.
-- Si no hay dato reciente (de las últimas 24 h), se sigue con el contador del mes y el tope de 200 de antes.

create table if not exists public.fotografo_cupo (
  id smallint primary key default 1 check (id = 1),
  google_quedan integer not null,
  comprobado_en timestamptz not null default now()
);
alter table public.fotografo_cupo enable row level security; -- sin políticas: solo las funciones de abajo
revoke all on public.fotografo_cupo from public, anon, authenticated;

create or replace function public.fn_fotografo_cupo_google(p_quedan integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  insert into fotografo_cupo (id, google_quedan, comprobado_en) values (1, greatest(coalesce(p_quedan, 0), 0), now())
  on conflict (id) do update set google_quedan = excluded.google_quedan, comprobado_en = excluded.comprobado_en;
end $$;
revoke all on function public.fn_fotografo_cupo_google(integer) from public, anon;
grant execute on function public.fn_fotografo_cupo_google(integer) to authenticated, service_role;

create or replace function public.fn_fotografo_google_disponible()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select c.google_quedan > 0 from fotografo_cupo c where c.comprobado_en > now() - interval '1 day'),
                  fn_fotografo_google_mes() < 200)
$$;
revoke all on function public.fn_fotografo_google_disponible() from public, anon;
grant execute on function public.fn_fotografo_google_disponible() to authenticated, service_role;

create or replace function public.fn_fotografo_hay_trabajo()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from agente where codigo = 'fotografo' and activo)
     and exists (
    select 1 from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_disponible()))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and not (f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null))
$$;
