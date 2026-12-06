-- PROVEEDORES HERMANOS (Rober, 4/12/2026: «Apli es lo mismo que Miquelrius, debes saberlo»).
-- Hasta ahora las fichas de un mismo proveedor se juntaban solo por el NIF (Apli tiene dos: venta general y librerías). Apli y
-- Miquelrius son la misma casa con NIF distinto: Apli factura los expositores «MR…» de Miquelrius, y sus artículos pueden estar
-- dados de alta con cualquiera de las dos fichas. compra_proveedor_grupo junta fichas a mano; fn_proveedores_hermanos devuelve la
-- ficha, las de su mismo NIF y las de su mismo grupo, y la usan el desglose de expositores y la importación de pedidos.
-- Qué fichas van juntas es un DATO: se carga en la base de datos, no en este fichero (el repositorio es público).

create table if not exists public.compra_proveedor_grupo (
  proveedor_codigo text primary key references public.proveedor(codigo) on delete cascade,
  grupo text not null
);
comment on table public.compra_proveedor_grupo is 'Fichas de proveedor que son la misma casa aunque tengan NIF distinto (p. ej. una marca y su distribuidora).';
alter table public.compra_proveedor_grupo enable row level security;
revoke all on public.compra_proveedor_grupo from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_proveedor_grupo_lee') then
    create policy compra_proveedor_grupo_lee on public.compra_proveedor_grupo for select to authenticated using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'compra_proveedor_grupo_escribe') then
    create policy compra_proveedor_grupo_escribe on public.compra_proveedor_grupo for all to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor'))) with check ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_proveedor_grupo') then
    create trigger trg_auditoria_compra_proveedor_grupo after insert or update or delete on public.compra_proveedor_grupo
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

create or replace function public.fn_proveedores_hermanos(p_proveedor text)
returns setof text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select p_proveedor
  union
  select p2.codigo from proveedor p1 join proveedor p2 on nullif(p1.nif, '') is not null and p2.nif = p1.nif where p1.codigo = p_proveedor
  union
  select g2.proveedor_codigo from compra_proveedor_grupo g1 join compra_proveedor_grupo g2 on g2.grupo = g1.grupo where g1.proveedor_codigo = p_proveedor
  union -- el mismo NIF que cualquier ficha del grupo (Apli venta librerías)
  select p2.codigo from compra_proveedor_grupo g1 join compra_proveedor_grupo g2 on g2.grupo = g1.grupo
    join proveedor p1 on p1.codigo = g2.proveedor_codigo join proveedor p2 on nullif(p1.nif, '') is not null and p2.nif = p1.nif
   where g1.proveedor_codigo = p_proveedor
$$;
revoke all on function public.fn_proveedores_hermanos(text) from public, anon;
grant execute on function public.fn_proveedores_hermanos(text) to authenticated;

create or replace function public.fn_expositor_articulo(p_proveedor text, p_ref text, p_ean text)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo)
  select coalesce(
    (select ap.articulo_codigo from articulo_proveedor ap
      where ap.proveedor_codigo in (select codigo from provs) and fn_ref_normal(ap.codigo_compra) = fn_ref_normal(p_ref)
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select a.codigo_interno from articulo a
      where a.proveedor_habitual_codigo in (select codigo from provs) and fn_ref_normal(a.codigo_compra_habitual) = fn_ref_normal(p_ref)
      order by a.codigo_interno limit 1),
    (select b.articulo_codigo from articulo_codigo_barras b where nullif(p_ean, '') is not null and b.codigo_barras = p_ean limit 1),
    (select a.codigo_interno from articulo a where nullif(p_ean, '') is not null and a.codigo_barras_principal = p_ean limit 1))
$$;

create or replace function public.fn_expositor_ejemplos(p_proveedor text, p_texto text, p_ref text default null, p_limite int default 12)
returns table (articulo_codigo text, descripcion text, referencia text, familia_codigo text, marca_codigo text, parecido real)
language sql stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  c as (
    select distinct on (a.codigo_interno) a.codigo_interno, a.descripcion, ap.codigo_compra, a.familia_codigo, a.marca_codigo,
           greatest(similarity(upper(a.descripcion), upper(coalesce(p_texto, ''))),
                    -- referencias vecinas (MR22781 junto a MR22782): mismo prefijo y número cercano
                    case when p_ref is not null and left(ap.codigo_compra, 4) = left(upper(p_ref), 4) then 0.35 else 0 end) parecido
      from articulo_proveedor ap join articulo a on a.codigo_interno = ap.articulo_codigo
     where ap.proveedor_codigo in (select codigo from provs) and coalesce(a.activo, true) and a.descripcion is not null
     order by a.codigo_interno)
  select codigo_interno, descripcion, codigo_compra, familia_codigo, marca_codigo, parecido::real
    from c where parecido > 0.1 order by parecido desc limit greatest(1, least(p_limite, 40))
$$;

create or replace function public.fn_compras_desglosar_lineas(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  l as (select x.l, x.n from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) with ordinality x(l, n)),
  ex as (
    select l.n, (select e.id from compra_expositor e
                  where e.proveedor_codigo in (select codigo from provs)
                    and ((nullif(l.l->>'articulo', '') is not null and e.articulo_codigo = l.l->>'articulo')
                         or fn_ref_normal(e.referencia) = fn_ref_normal(l.l->>'ref'))
                    and exists (select 1 from compra_expositor_linea c where c.expositor_id = e.id)
                  order by (e.articulo_codigo = l.l->>'articulo') desc nulls last, e.actualizado_en desc limit 1) id
      from l),
  salida as (
    select l.n, 0 sub, l.l
      from l join ex on ex.n = l.n where ex.id is null
    union all
    select l.n, c.linea,
           jsonb_build_object(
             'ean', coalesce(nullif(a.codigo_barras_principal, ''), c.ean, ''),
             'marca', coalesce(a.marca_codigo, c.marca_propuesta, l.l->>'marca', ''),
             'ref', coalesce(c.referencia, ''),
             'descripcion', coalesce(a.descripcion, c.descripcion_propuesta, c.descripcion, ''),
             'cajas', null, 'uds_caja', null,
             'unidades', c.unidades * (l.l->>'unidades')::numeric,
             'precio', round(coalesce(c.tarifa, 0) * f.factor, 4),
             'descuento', coalesce((l.l->>'descuento')::numeric, 0),
             'igic', coalesce((l.l->>'igic')::numeric, 0),
             'importe', round(c.unidades * (l.l->>'unidades')::numeric * coalesce(c.tarifa, 0) * f.factor
                              * (1 - coalesce((l.l->>'descuento')::numeric, 0) / 100), 2),
             'familia', coalesce(a.familia_codigo, c.familia_propuesta, l.l->>'familia', ''),
             'articulo', c.articulo_codigo,
             'desglose', e.referencia,
             'nuevo', c.articulo_codigo is null)
      from l join ex on ex.n = l.n
      join compra_expositor e on e.id = ex.id
      join compra_expositor_linea c on c.expositor_id = e.id
      left join articulo a on a.codigo_interno = c.articulo_codigo
      cross join lateral (select case when coalesce(e.tarifa_total, 0) > 0 and coalesce((l.l->>'precio')::numeric, 0) > 0
                                      then (l.l->>'precio')::numeric / e.tarifa_total else 1 end factor) f)
  select coalesce(jsonb_agg(s.l order by s.n, s.sub), '[]'::jsonb) from salida s
$function$;
