-- Licitaciones ↔ presupuestos de GeminisWin (Rober, 11/12/2026): el Excel de Vortal no trae nuestros códigos de
-- artículo, pero cada licitación se presupuesta antes en GeminisWin a uno de los clientes de Titsa (04152 material de
-- oficina, 04151 consumibles, 04132 mobiliario) y la primera línea del presupuesto (artículo 00001) lleva el nº de
-- expediente («OFCSDACM 08/1126»). De ahí sale el código de cada artículo:
--   1. misma cantidad y mismo precio que nuestra oferta → ese artículo («precio»);
--   2. si no (p. ej. ofertamos el pack de 4 colores aunque piden los colores sueltos), el artículo del presupuesto con
--      más palabras en común con la descripción, si comparten una referencia con números («texto»);
--   3. a mano desde la pantalla («manual»).

alter table public.licitacion add column if not exists presupuesto_oficina text;
alter table public.licitacion add column if not exists presupuesto_id bigint;
alter table public.licitacion_linea add column if not exists articulo_codigo text;
alter table public.licitacion_linea add column if not exists articulo_casado text check (articulo_casado in ('precio', 'texto', 'manual'));
create index if not exists licitacion_linea_articulo_idx on public.licitacion_linea (articulo_codigo) where articulo_codigo is not null;

-- El código de artículo se puede poner a mano.
drop policy if exists licitacion_linea_modificar on public.licitacion_linea;
create policy licitacion_linea_modificar on public.licitacion_linea for update to authenticated
  using ((select fn_puede('/licitaciones'))) with check ((select fn_puede('/licitaciones')));

-- «OFCSDACM 8 / 1126» → «OFCSDACM 08/1126» (como se guardan las licitaciones). Null si no parece un expediente.
create or replace function public.fn_licitacion_expediente_norm(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when m is null then null
              else m[1] || ' ' || case when m[2] ~ '^\d+$' then lpad(m[2], 2, '0') else lpad(m[2], 3, '0') end || '/' || lpad(m[3], 4, '0') end
    from (select regexp_match(upper(coalesce(p, '')), '^\s*((?:OFC|MOB)[A-Z]*)\s*(\d+R?)\s*/\s*(\d{3,4})\M') m) x
$$;

-- Palabras de una descripción para compararlas (sin guiones: «LC-422» = «LC422»).
create or replace function public.fn_licitacion_palabras(p text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct w), '{}')
    from regexp_split_to_table(translate(upper(coalesce(p, '')), 'ÁÉÍÓÚÜÑ-', 'AEIOUUN'), '[^A-Z0-9]+') w
   where (length(w) >= 3 or (w ~ '\d' and length(w) >= 2))
     and w not in ('PARA', 'CON', 'TIPO', 'UDS', 'UNIDADES', 'COLOR', 'COLORES')
$$;

create or replace function public.fn_licitacion_casar(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_exp text;
  v_ofi text;
  v_ped bigint;
  l record;
  v_art text;
  v_usadas text[] := '{}';
  v_precio int := 0;
  v_texto int := 0;
begin
  select fn_licitacion_expediente_norm(expediente) into v_exp from licitacion where id = p_id;
  if v_exp is null then return jsonb_build_object('presupuesto', null); end if;
  -- El presupuesto con ese expediente en una línea sin precio (la cabecera); si hay varios, el último.
  select p.oficina, p.id_pedido into v_ofi, v_ped
    from gw_pedido_cliente p
   where p.cliente_codigo in ('04152', '04151', '04132')
     and exists (select 1 from gw_pedido_cliente_linea x
                  where x.oficina = p.oficina and x.id_pedido = p.id_pedido and x.pvp is null
                    and fn_licitacion_expediente_norm(x.descripcion) = v_exp)
   order by p.presupuesto desc, p.fecha desc, p.id_pedido desc
   limit 1;
  update licitacion set presupuesto_oficina = v_ofi, presupuesto_id = v_ped where id = p_id;
  -- Los códigos puestos a mano no se tocan.
  update licitacion_linea set articulo_codigo = null, articulo_casado = null
   where licitacion_id = p_id and coalesce(articulo_casado, '') <> 'manual';
  if v_ped is null then return jsonb_build_object('presupuesto', null); end if;

  create temp table if not exists tmp_lic_pres (linea int, articulo text, cantidad numeric, precio numeric, palabras text[]) on commit drop;
  delete from tmp_lic_pres;
  insert into tmp_lic_pres
  select x.linea, x.articulo_codigo, x.cantidad, round(x.pvp * (1 - coalesce(x.descuento, 0) / 100), 2), fn_licitacion_palabras(x.descripcion)
    from gw_pedido_cliente_linea x
   where x.oficina = v_ofi and x.id_pedido = v_ped and x.pvp is not null and x.articulo_codigo is not null;

  -- 1. Misma cantidad y mismo precio (cada línea del presupuesto, una vez).
  for l in
    select ll.id, ll.cantidad, o.precio
      from licitacion_linea ll
      join licitacion_oferta o on o.linea_id = ll.id and fn_licitador_clave(o.licitador) like '%OFIPAPEL%'
     where ll.licitacion_id = p_id and ll.articulo_casado is null and o.precio is not null
     order by ll.orden
  loop
    select t.linea::text into v_art from tmp_lic_pres t
     where t.cantidad = l.cantidad and abs(t.precio - l.precio) < 0.006 and not (t.linea::text = any (v_usadas))
     order by t.linea limit 1;
    if v_art is not null then
      v_usadas := v_usadas || v_art;
      update licitacion_linea set articulo_codigo = (select articulo from tmp_lic_pres where linea = v_art::int), articulo_casado = 'precio' where id = l.id;
      v_precio := v_precio + 1;
    end if;
  end loop;

  -- 2. Por palabras (un pack puede servir para varias líneas): al menos una referencia con números en común.
  for l in select ll.id, fn_licitacion_palabras(ll.descripcion) w from licitacion_linea ll where ll.licitacion_id = p_id and ll.articulo_casado is null loop
    select t.articulo into v_art
      from tmp_lic_pres t
     cross join lateral (select count(*) filter (where c ~ '\d') nd, count(*) n from unnest(t.palabras) c where c = any (l.w)) k
     where k.nd >= 1 and k.n >= 2
     order by k.nd * 3 + k.n desc, t.linea
     limit 1;
    if v_art is not null then
      update licitacion_linea set articulo_codigo = v_art, articulo_casado = 'texto' where id = l.id;
      v_texto := v_texto + 1;
    end if;
  end loop;

  return jsonb_build_object('presupuesto', v_ofi || '/' || v_ped, 'por_precio', v_precio, 'por_texto', v_texto);
end $$;
revoke all on function public.fn_licitacion_casar(bigint) from public, anon;
grant execute on function public.fn_licitacion_casar(bigint) to authenticated;

-- Al importar, casar en el momento.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_licitacion_importar(jsonb)'::regprocedure);
  if position('fn_licitacion_casar' in d) = 0 then
    d := replace(d, 'return jsonb_build_object(''id'', v_id, ''expediente'', v_exp, ''sustituida'', v_habia, ''lineas'', v_n);',
      'return jsonb_build_object(''id'', v_id, ''expediente'', v_exp, ''sustituida'', v_habia, ''lineas'', v_n, ''casado'', fn_licitacion_casar(v_id));');
    if position('fn_licitacion_casar' in d) = 0 then raise exception 'fn_licitacion_importar: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;

-- Búsqueda por artículo: las líneas que contienen todas las palabras (en la descripción de Titsa, en nuestro código o
-- en la descripción de nuestro artículo) y, además, todas las de los mismos artículos aunque Titsa los escribiera de
-- otra forma.
create or replace function public.fn_licitacion_buscar(p_texto text, p_seccion text default null)
returns table (linea_id bigint, licitacion_id bigint, expediente text, fecha date, seccion text, descripcion text,
               unidad text, cantidad numeric, articulo_codigo text, articulo_descripcion text, articulo_coste numeric,
               articulo_casado text, ofertas jsonb)
language sql stable security invoker set search_path = public, pg_temp as $$
  with palabras as (
    select array_agg(w) w from regexp_split_to_table(upper(btrim(coalesce(p_texto, ''))), '\s+') w where length(w) >= 1
  ),
  directas as (
    select ll.id, ll.articulo_codigo
      from licitacion_linea ll
      join licitacion l on l.id = ll.licitacion_id
      left join articulo a on a.codigo_interno = ll.articulo_codigo
     cross join palabras p
     where p.w is not null and (p_seccion is null or l.seccion = p_seccion)
       and not exists (select 1 from unnest(p.w) x
                        where position(x in upper(ll.descripcion || ' ' || coalesce(ll.articulo_codigo, '') || ' ' || coalesce(a.descripcion, ''))) = 0)
  ),
  todas as (
    select id from directas
    union
    select ll.id from licitacion_linea ll join licitacion l on l.id = ll.licitacion_id
     where ll.articulo_codigo in (select articulo_codigo from directas where articulo_codigo is not null)
       and (p_seccion is null or l.seccion = p_seccion)
  )
  select ll.id, l.id, l.expediente, l.fecha, l.seccion, ll.descripcion, ll.unidad, ll.cantidad, ll.articulo_codigo,
         a.descripcion, a.coste_neto, ll.articulo_casado,
         coalesce((select jsonb_agg(jsonb_build_object('licitador', o.licitador, 'precio', o.precio, 'total', o.total, 'adjudicada', o.adjudicada))
                     from licitacion_oferta o where o.linea_id = ll.id), '[]'::jsonb)
    from todas t
    join licitacion_linea ll on ll.id = t.id
    join licitacion l on l.id = ll.licitacion_id
    left join articulo a on a.codigo_interno = ll.articulo_codigo
   order by l.fecha desc nulls last, l.expediente desc, ll.orden
   limit 500
$$;
grant execute on function public.fn_licitacion_buscar(text, text) to authenticated;

-- El resumen enseña el presupuesto casado.
create or replace view public.v_licitacion_resumen with (security_invoker = true) as
select l.id, l.cliente, l.expediente, l.fecha, l.seccion, l.departamento, l.fichero, l.origen, l.importado_en,
       (select count(*) from licitacion_linea ll where ll.licitacion_id = l.id) as lineas,
       (select coalesce(jsonb_agg(x order by x.total nulls last), '[]'::jsonb) from (
          select o.licitador, sum(o.total) as total, count(*) filter (where o.adjudicada) as ganadas, count(*) as ofertadas
            from licitacion_linea ll join licitacion_oferta o on o.linea_id = ll.id
           where ll.licitacion_id = l.id group by o.licitador) x) as licitadores,
       l.presupuesto_oficina, l.presupuesto_id,
       (select count(*) from licitacion_linea ll where ll.licitacion_id = l.id and ll.articulo_codigo is not null) as con_codigo
  from licitacion l;
grant select on public.v_licitacion_resumen to authenticated;
