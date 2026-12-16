-- 15/12/2026 (Rober): desde la propuesta del Gestor 2.0 se cambia el proveedor habitual de un artículo, SOLO en el ERP
-- (GeminisWin no se toca). La carga de GeminisWin reescribe articulo.proveedor_habitual_codigo, así que el cambio se
-- guarda aparte (compra_articulo_proveedor_erp) y un disparador lo mantiene aunque la carga traiga otro.

create table if not exists public.compra_articulo_proveedor_erp (
  articulo_codigo text primary key references public.articulo (codigo_interno) on delete cascade,
  proveedor_codigo text not null references public.proveedor (codigo),
  proveedor_anterior text,
  cambiado_por text default public.fn_empleado_actual(),
  cambiado_en timestamptz not null default now()
);
alter table public.compra_articulo_proveedor_erp enable row level security;
drop policy if exists compra_articulo_proveedor_erp_leer on public.compra_articulo_proveedor_erp;
create policy compra_articulo_proveedor_erp_leer on public.compra_articulo_proveedor_erp for select to authenticated using (true);
-- Se escribe solo por la función de abajo (security definer).

drop trigger if exists trg_auditoria_compra_articulo_proveedor_erp on public.compra_articulo_proveedor_erp;
create trigger trg_auditoria_compra_articulo_proveedor_erp after insert or update or delete on public.compra_articulo_proveedor_erp
  for each row execute function public.fn_auditoria_trigger();

-- Mantiene el proveedor elegido en el ERP aunque la carga de GeminisWin traiga otro.
create or replace function public.fn_articulo_proveedor_erp_mantener() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v text;
begin
  select proveedor_codigo into v from compra_articulo_proveedor_erp where articulo_codigo = new.codigo_interno;
  if v is not null and new.proveedor_habitual_codigo is distinct from v then
    new.proveedor_habitual_codigo := v;
    new.codigo_compra_habitual := coalesce((select codigo_compra from articulo_proveedor where articulo_codigo = new.codigo_interno and proveedor_codigo = v), new.codigo_compra_habitual);
  end if;
  return new;
end $$;
drop trigger if exists trg_articulo_proveedor_erp on public.articulo;
create trigger trg_articulo_proveedor_erp before insert or update of proveedor_habitual_codigo on public.articulo
  for each row execute function public.fn_articulo_proveedor_erp_mantener();

-- Proveedores a elegir: primero los que ya tienen el artículo (con su coste y última compra), luego el resto si se busca.
create or replace function public.fn_compras_articulo_proveedores(p_articulo text, p_buscar text default null)
returns table (proveedor_codigo text, nombre text, codigo_compra text, coste numeric, ultima_compra date, habitual boolean, lo_tiene boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select pr.codigo, pr.nombre, ap.codigo_compra, coalesce(ap.coste_neto, ap.coste_puro), ap.ultima_compra_fecha::date,
         pr.codigo = (select proveedor_habitual_codigo from articulo where codigo_interno = p_articulo), ap.articulo_codigo is not null
    from proveedor pr
    left join articulo_proveedor ap on ap.proveedor_codigo = pr.codigo and ap.articulo_codigo = p_articulo
   where fn_puede('/gestor-pedidos-proveedor')
     and (ap.articulo_codigo is not null
          or (length(btrim(coalesce(p_buscar, ''))) >= 2 and coalesce(pr.activo, true)
              and (pr.nombre ilike '%' || btrim(p_buscar) || '%' or pr.codigo = btrim(p_buscar))))
   order by (ap.articulo_codigo is null), ap.ultima_compra_fecha desc nulls last, pr.nombre
   limit 30
$$;
revoke all on function public.fn_compras_articulo_proveedores(text, text) from public, anon;
grant execute on function public.fn_compras_articulo_proveedores(text, text) to authenticated;

create or replace function public.fn_compras_articulo_cambiar_proveedor(p_articulo text, p_proveedor text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_ant text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  select proveedor_habitual_codigo into v_ant from articulo where codigo_interno = p_articulo;
  if not found then raise exception 'No existe el artículo %.', p_articulo; end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  insert into compra_articulo_proveedor_erp (articulo_codigo, proveedor_codigo, proveedor_anterior)
  values (p_articulo, p_proveedor, v_ant)
  on conflict (articulo_codigo) do update set proveedor_codigo = excluded.proveedor_codigo,
         proveedor_anterior = coalesce(compra_articulo_proveedor_erp.proveedor_anterior, excluded.proveedor_anterior),
         cambiado_por = public.fn_empleado_actual(), cambiado_en = now();
  update articulo set proveedor_habitual_codigo = p_proveedor where codigo_interno = p_articulo;  -- el disparador pone su código de compra
  return jsonb_build_object('ok', true, 'anterior', v_ant, 'nuevo', p_proveedor);
end $$;
revoke all on function public.fn_compras_articulo_cambiar_proveedor(text, text) from public, anon;
grant execute on function public.fn_compras_articulo_cambiar_proveedor(text, text) to authenticated;
