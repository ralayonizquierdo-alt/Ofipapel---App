-- Descripción de los artículos NUEVOS de un expositor al estilo de GeminisWin (Rober, 4/12/2026: «hay que ponerle una descripción
-- acorde a las que ya tenemos dadas de alta en Géminis… una especie de autocompletar»).
--  · fn_expositor_ejemplos: los artículos nuestros más parecidos (mismo proveedor o mismo NIF), por parecido de texto y de
--    referencia. Son los ejemplos que mira la IA (función expositor-imagen-ia, modo «descripciones») y la lista del autocompletar.
--  · descripcion_propuesta / familia_propuesta / marca_propuesta en cada componente: lo propone la IA y lo corrige Compras.
--  · fn_compras_desglosar_lineas: el Excel de GeminisWin usa la descripción propuesta (y su familia y marca) en los nuevos.

create extension if not exists pg_trgm with schema extensions;

alter table public.compra_expositor_linea
  add column if not exists descripcion_propuesta text check (length(descripcion_propuesta) <= 60),
  add column if not exists familia_propuesta text,
  add column if not exists marca_propuesta text,
  add column if not exists propuesta_por text check (propuesta_por in ('ia', 'manual'));

create or replace function public.fn_expositor_ejemplos(p_proveedor text, p_texto text, p_ref text default null, p_limite int default 12)
returns table (articulo_codigo text, descripcion text, referencia text, familia_codigo text, marca_codigo text, parecido real)
language sql stable security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $$
  with provs as (
    select p2.codigo from proveedor p1 join proveedor p2 on p2.codigo = p1.codigo or (nullif(p1.nif, '') is not null and p2.nif = p1.nif)
     where p1.codigo = p_proveedor),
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
revoke all on function public.fn_expositor_ejemplos(text, text, text, int) from public, anon;
grant execute on function public.fn_expositor_ejemplos(text, text, text, int) to authenticated;

-- Guarda la descripción (y familia/marca) de un componente nuevo. Desde el ERP exige permiso del gestor.
create or replace function public.fn_expositor_propuesta_guardar(p_expositor bigint, p_linea int, p_descripcion text,
                                                                 p_familia text default null, p_marca text default null, p_por text default 'manual')
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.';
  end if;
  update compra_expositor_linea
     set descripcion_propuesta = nullif(left(upper(btrim(p_descripcion)), 60), ''),
         familia_propuesta = nullif(btrim(p_familia), ''), marca_propuesta = nullif(btrim(p_marca), ''),
         propuesta_por = case when p_por = 'ia' then 'ia' else 'manual' end
   where expositor_id = p_expositor and linea = p_linea and articulo_codigo is null;
end $$;
revoke all on function public.fn_expositor_propuesta_guardar(bigint, int, text, text, text, text) from public, anon;
grant execute on function public.fn_expositor_propuesta_guardar(bigint, int, text, text, text, text) to authenticated;

-- Igual que en 20261204b, pero los componentes nuevos salen con la descripción, familia y marca propuestas.
create or replace function public.fn_compras_desglosar_lineas(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with provs as (
    select p2.codigo from proveedor p1 join proveedor p2 on p2.codigo = p1.codigo
        or (nullif(p1.nif, '') is not null and p2.nif = p1.nif)
     where p1.codigo = p_proveedor),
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
