-- «Sube a la web» también en los artículos YA dados de alta de un pedido (Rober, 09/12/2026): por defecto marcado si
-- está en la web y desmarcado si no. La casilla web del artículo es de GeminisWin (el ERP no escribe allí), así que el
-- cambio se apunta como PETICIÓN pendiente hasta que se haga en GeminisWin; cuando el espejo trae el valor pedido, la
-- petición se da por hecha sola.
create table if not exists public.articulo_web_peticion (
  articulo_codigo text primary key references public.articulo (codigo_interno) on delete cascade,
  quiere_web boolean not null,
  pedido_tienda text,
  pedido_numero bigint,
  pedido_por text default public.fn_empleado_actual()::text,
  pedido_en timestamptz not null default now()
);
alter table public.articulo_web_peticion enable row level security;
drop policy if exists articulo_web_peticion_lee on public.articulo_web_peticion;
create policy articulo_web_peticion_lee on public.articulo_web_peticion for select to authenticated
  using ((select public.fn_puede('/pedidos-proveedor')) or (select public.fn_puede('/gestor-pedidos-proveedor')));
drop trigger if exists trg_auditoria_articulo_web_peticion on public.articulo_web_peticion;
create trigger trg_auditoria_articulo_web_peticion after insert or update or delete on public.articulo_web_peticion
  for each row execute function public.fn_auditoria_trigger();

create or replace function public.fn_articulo_web_pedir(p_articulo text, p_web boolean, p_tienda text default null, p_numero bigint default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_actual boolean;
begin
  if not fn_puede('/pedidos-proveedor') and not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select coalesce(web_publicado, false) into v_actual from articulo where codigo_interno = p_articulo;
  if not found then raise exception 'No existe el artículo %.', p_articulo; end if;
  if v_actual = p_web then
    delete from articulo_web_peticion where articulo_codigo = p_articulo;  -- vuelve a como está en GeminisWin
    return jsonb_build_object('ok', true, 'pendiente', false);
  end if;
  insert into articulo_web_peticion (articulo_codigo, quiere_web, pedido_tienda, pedido_numero)
  values (p_articulo, p_web, p_tienda, p_numero)
  on conflict (articulo_codigo) do update set quiere_web = excluded.quiere_web, pedido_tienda = excluded.pedido_tienda,
         pedido_numero = excluded.pedido_numero, pedido_por = public.fn_empleado_actual()::text, pedido_en = now();
  return jsonb_build_object('ok', true, 'pendiente', true);
end $$;
revoke all on function public.fn_articulo_web_pedir(text, boolean, text, bigint) from public, anon;
grant execute on function public.fn_articulo_web_pedir(text, boolean, text, bigint) to authenticated;

-- Cuando GeminisWin ya tiene el valor pedido (llega por el espejo), la petición sobra.
create or replace function public.fn_articulo_web_peticion_cumplida() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  delete from articulo_web_peticion where articulo_codigo = new.codigo_interno and quiere_web = coalesce(new.web_publicado, false);
  return new;
end $$;
drop trigger if exists trg_articulo_web_peticion_cumplida on public.articulo;
create trigger trg_articulo_web_peticion_cumplida after update of web_publicado on public.articulo
  for each row when (old.web_publicado is distinct from new.web_publicado) execute function public.fn_articulo_web_peticion_cumplida();
notify pgrst, 'reload schema';
