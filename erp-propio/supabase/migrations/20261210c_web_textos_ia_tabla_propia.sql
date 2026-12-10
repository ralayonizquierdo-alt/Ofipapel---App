-- Arregla 20261210b: la tabla web_articulo_ia YA ERA la del buscador de la web (tipo/busca). Se le devuelve su estado
-- (sin política de lectura, sin auditoría, su comentario) y las propuestas de textos web van a una tabla propia.
drop policy if exists web_articulo_ia_lee on public.web_articulo_ia;
drop trigger if exists trg_auditoria_web_articulo_ia on public.web_articulo_ia;
comment on table public.web_articulo_ia is 'Para el buscador de la web: qué es cada artículo (tipo) y cómo lo buscaría un cliente (busca), según la IA. Se rehace solo si el artículo cambia de nombre.';

-- Textos web con IA (Rober, 10/12/2026): nombre limpio, título y descripción SEO, descripción corta y palabras clave,
-- SOLO para la web nueva. No toca GeminisWin ni ofipapel.net. Son PROPUESTAS hasta que se aplican.
create table if not exists public.web_articulo_texto_ia (
  articulo_codigo text primary key references public.articulo (codigo_interno) on delete cascade,
  nombre text,
  seo_titulo text,
  seo_descripcion text,
  descripcion_corta text,
  palabras_clave text,
  nombre_origen text,
  modelo text,
  estado text not null default 'propuesto' check (estado in ('propuesto', 'aplicado', 'descartado')),
  generado_en timestamptz not null default now()
);
comment on table public.web_articulo_texto_ia is 'Propuestas de textos web escritas por la IA. Solo web nueva; GeminisWin no se toca.';
alter table public.web_articulo_texto_ia enable row level security;
drop policy if exists web_articulo_texto_ia_lee on public.web_articulo_texto_ia;
create policy web_articulo_texto_ia_lee on public.web_articulo_texto_ia for select to authenticated
  using ((select fn_puede('/web/contenidos')));
drop trigger if exists trg_auditoria_web_articulo_texto_ia on public.web_articulo_texto_ia;
create trigger trg_auditoria_web_articulo_texto_ia after insert or update or delete on public.web_articulo_texto_ia
  for each row execute function public.fn_auditoria_trigger();

-- Pendientes: publicados sin propuesta, los que más se venden primero.
create or replace function public.fn_web_textos_pendientes(p_limite int)
returns table (codigo text, nombre text, familia text, marca text, fabricante text, descripcion text, ref_proveedor text)
language sql stable security definer set search_path to 'public' as $$
  select v.codigo, v.nombre, v.familia_nombre, v.marca, v.fabricante, left(v.descripcion, 1200), v.ref_proveedor
  from v_web_articulo_publico v
  left join web_popularidad pop on pop.articulo_codigo = v.codigo
  where not exists (select 1 from web_articulo_texto_ia i where i.articulo_codigo = v.codigo)
  order by coalesce(pop.tickets, 0) desc, (v.imagen is null), v.codigo
  limit least(greatest(coalesce(p_limite, 25), 1), 100)
$$;
revoke all on function public.fn_web_textos_pendientes(int) from public, anon, authenticated;
grant execute on function public.fn_web_textos_pendientes(int) to service_role;

create or replace function public.fn_web_textos_guardar(p_filas jsonb, p_modelo text)
returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  insert into web_articulo_texto_ia (articulo_codigo, nombre, seo_titulo, seo_descripcion, descripcion_corta, palabras_clave, nombre_origen, modelo)
  select f->>'c', nullif(f->>'nombre', ''), nullif(left(f->>'seo_titulo', 70), ''), nullif(left(f->>'seo_descripcion', 170), ''),
         nullif(f->>'descripcion_corta', ''), nullif(f->>'palabras_clave', ''), f->>'nombre_origen', p_modelo
  from jsonb_array_elements(p_filas) f
  where exists (select 1 from articulo a where a.codigo_interno = f->>'c')
  on conflict (articulo_codigo) do update set
    nombre = excluded.nombre, seo_titulo = excluded.seo_titulo, seo_descripcion = excluded.seo_descripcion,
    descripcion_corta = excluded.descripcion_corta, palabras_clave = excluded.palabras_clave,
    nombre_origen = excluded.nombre_origen, modelo = excluded.modelo, estado = 'propuesto', generado_en = now()
  where web_articulo_texto_ia.estado <> 'aplicado';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fn_web_textos_guardar(jsonb, text) from public, anon, authenticated;
grant execute on function public.fn_web_textos_guardar(jsonb, text) to service_role;

-- Despierta la Edge Function. p_limite = cuántos artículos como mucho en esta llamada; p_encadenar = seguir sola
-- hasta acabar (de momento NO: primero la prueba de 50 y que Rober vea la calidad).
create or replace function public.fn_web_textos_lanzar(p_limite int default 50, p_encadenar boolean default false)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v_clave text;
begin
  if not exists (select 1 from fn_web_textos_pendientes(1)) then return false; end if;
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'web_buscador_ia_clave' limit 1;
  if v_clave is null then raise exception 'Falta la clave interna en el Vault.'; end if;
  perform net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/web-textos-ia',
          body := jsonb_build_object('limite', least(greatest(coalesce(p_limite, 50), 1), 500), 'encadenar', coalesce(p_encadenar, false)),
          timeout_milliseconds := 150000,
          headers := jsonb_build_object('Content-Type', 'application/json', 'x-buscador-clave', v_clave));
  return true;
end $$;
revoke all on function public.fn_web_textos_lanzar(int, boolean) from public, anon, authenticated;
grant execute on function public.fn_web_textos_lanzar(int, boolean) to service_role;
