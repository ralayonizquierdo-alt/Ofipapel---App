-- Códigos de barras corregidos EN EL ERP (Rober, 19/12/2026: «En el ERP deberíamos de ir corrigiéndolos, en GeminisWin
-- no»). El espejo pisa cada noche articulo.codigo_barras_principal con lo que hay en GeminisWin (fn_carga_gw_articulo),
-- así que la corrección no puede vivir en esa columna: va en esta tabla, que el espejo no toca y que manda sobre el
-- código de GeminisWin. Se rellena sola desde las tarifas de proveedores (origen «tarifa») y a mano (origen «manual»).
create table if not exists public.articulo_ean_erp (
  articulo_codigo text primary key references public.articulo (codigo_interno) on delete cascade,
  ean text not null check (ean ~ '^(\d{8}|\d{12,13})$'),
  origen text not null check (origen in ('tarifa', 'manual')),
  ean_gw text,                                   -- lo que tenía GeminisWin cuando se corrigió
  anotado_por text default public.fn_empleado_actual(),
  anotado_en timestamptz not null default now()
);
alter table public.articulo_ean_erp enable row level security;
revoke all on public.articulo_ean_erp from anon;
revoke insert, update, delete on public.articulo_ean_erp from authenticated;
grant select on public.articulo_ean_erp to authenticated;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'articulo_ean_erp_lee') then
    create policy articulo_ean_erp_lee on public.articulo_ean_erp for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_articulo_ean_erp') then
    create trigger trg_auditoria_articulo_ean_erp after insert or update or delete on public.articulo_ean_erp
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- El EAN bueno de un artículo: corrección del ERP → el de GeminisWin si es un código válido → nada.
create or replace function public.fn_articulo_ean(p_articulo text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select e.ean from articulo_ean_erp e where e.articulo_codigo = p_articulo),
    (select btrim(a.codigo_barras_principal) from articulo a where a.codigo_interno = p_articulo and btrim(a.codigo_barras_principal) ~ '^(\d{8}|\d{12,13})$'))
$$;
revoke all on function public.fn_articulo_ean(text) from public, anon;
grant execute on function public.fn_articulo_ean(text) to authenticated, service_role;

-- Corrección a mano. Comprueba el dígito de control de los EAN-13 y que no sea el código de otro artículo.
create or replace function public.fn_articulo_ean_poner(p_articulo text, p_ean text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v text := regexp_replace(coalesce(p_ean, ''), '\s', '', 'g'); s int := 0; i int; v_gw text;
begin
  if not (fn_puede('/articulos') or fn_puede('/gestor-pedidos-proveedor')) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  select codigo_barras_principal into v_gw from articulo where codigo_interno = p_articulo;
  if not found then raise exception 'No existe el artículo %.', p_articulo; end if;
  if v = '' then delete from articulo_ean_erp where articulo_codigo = p_articulo; return jsonb_build_object('ok', true, 'quitado', true); end if;
  if v !~ '^(\d{8}|\d{12,13})$' then raise exception 'Un código de barras tiene 8, 12 o 13 cifras.' using errcode = '22023'; end if;
  if length(v) = 13 then
    for i in 1..12 loop s := s + substr(v, i, 1)::int * (case when i % 2 = 0 then 3 else 1 end); end loop;
    if (10 - s % 10) % 10 <> substr(v, 13, 1)::int then raise exception 'El código de barras tiene mal el dígito de control: revisa las cifras.' using errcode = '22023'; end if;
  end if;
  if exists (select 1 from articulo a where a.codigo_barras_principal = v and a.codigo_interno <> p_articulo)
     or exists (select 1 from articulo_ean_erp e where e.ean = v and e.articulo_codigo <> p_articulo) then
    raise exception 'Ese código de barras ya es de otro artículo.' using errcode = '22023';
  end if;
  insert into articulo_ean_erp (articulo_codigo, ean, origen, ean_gw) values (p_articulo, v, 'manual', v_gw)
  on conflict (articulo_codigo) do update set ean = excluded.ean, origen = 'manual', ean_gw = excluded.ean_gw, anotado_por = fn_empleado_actual(), anotado_en = now();
  return jsonb_build_object('ok', true, 'ean', v);
end $$;
revoke all on function public.fn_articulo_ean_poner(text, text) from public, anon;
grant execute on function public.fn_articulo_ean_poner(text, text) to authenticated;

-- Relleno automático desde las tarifas: artículos de proveedores con tarifa cuyo código de GeminisWin falta o no es
-- un código. No pisa lo corregido a mano. Se lanza cada noche, después del espejo.
create or replace function public.fn_articulo_ean_de_tarifas() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  with cand as (
    select a.codigo_interno, a.codigo_barras_principal gw, fn_ean_de_tarifa(a.proveedor_habitual_codigo, a.codigo_compra_habitual) e
      from articulo a
     where a.fecha_baja is null and coalesce(a.codigo_compra_habitual, '') <> ''
       and coalesce(btrim(a.codigo_barras_principal), '') !~ '^(\d{8}|\d{12,13})$'
       and a.proveedor_habitual_codigo in (select proveedor_codigo from compra_tarifa)
  ), buenos as (
    select distinct on (e) codigo_interno, gw, e from cand c
     where e ~ '^(\d{8}|\d{12,13})$'
       and not exists (select 1 from articulo x where x.codigo_barras_principal = c.e and x.codigo_interno <> c.codigo_interno)
       and (select count(*) from cand c2 where c2.e = c.e) = 1
     order by e
  )
  insert into articulo_ean_erp (articulo_codigo, ean, origen, ean_gw, anotado_por)
  select codigo_interno, e, 'tarifa', gw, 'ERP (tarifa)' from buenos
  on conflict (articulo_codigo) do update set ean = excluded.ean, ean_gw = excluded.ean_gw, anotado_en = now()
    where articulo_ean_erp.origen = 'tarifa' and articulo_ean_erp.ean <> excluded.ean;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fn_articulo_ean_de_tarifas() from public, anon, authenticated;

-- El Excel para GeminisWin usa primero la corrección del ERP.
do $$ declare d text; n text; begin
  select pg_get_functiondef('public.fn_compras_pedido_excel_gw'::regproc) into d;
  if d like '%articulo_ean_erp%' then return; end if;
  n := replace(d, $q$'ean', (select case when g.e ~$q$, $q$'ean', (select case when ee.ean is not null then ee.ean when g.e ~$q$);
  n := replace(n, $q$'') as e) g),$q$, $q$'') as e) g left join articulo_ean_erp ee on ee.articulo_codigo = l.articulo_codigo),$q$);
  if n = d or n not like '%left join articulo_ean_erp ee%' or n not like '%when ee.ean is not null%' then raise exception 'fn_compras_pedido_excel_gw ha cambiado: revisar a mano'; end if;
  execute n;
end $$;

select cron.schedule('erp_articulo_ean_de_tarifas', '40 7 * * *', $$select public.fn_articulo_ean_de_tarifas()$$);
