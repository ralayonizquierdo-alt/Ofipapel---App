-- Licitaciones → Preparar oferta (Rober, 13/12/2026): para cada artículo de la lista de precios de una licitación nueva,
-- lo mismo pedido antes por Titsa (misma descripción, o muy parecida), con el código de Ofipapel, el coste actual y el
-- último precio de cada licitador. Sin parecido suficiente, la fila sale en blanco.
-- p: [{orden, descripcion}]
create or replace function public.fn_licitacion_preparar(p jsonb)
returns table (orden int, parecido text, descripcion_historico text, veces int, ultima_fecha date,
               articulo_codigo text, articulo_descripcion text, coste numeric, ofertas jsonb)
language sql stable security invoker set search_path = public, pg_temp as $$
  with entrada as (
    select (e ->> 'orden')::int orden, upper(regexp_replace(btrim(e ->> 'descripcion'), '\s+', ' ', 'g')) dn,
           fn_licitacion_palabras(e ->> 'descripcion') w
      from jsonb_array_elements(p) e
  ),
  hist as (
    select ll.id, ll.descripcion, ll.articulo_codigo, l.fecha,
           upper(regexp_replace(btrim(ll.descripcion), '\s+', ' ', 'g')) dn
      from licitacion_linea ll join licitacion l on l.id = ll.licitacion_id
  ),
  grupos as (
    select dn, min(descripcion) descripcion, count(*) n, fn_licitacion_palabras(min(descripcion)) w from hist group by dn
  ),
  elegido as (
    select e.orden, g.dn, g.descripcion, case when g.dn = e.dn then 'igual' else 'parecido' end parecido
      from entrada e
      cross join lateral (
        select g.*, k.comun
          from grupos g
         cross join lateral (
           select count(*) comun, count(*) filter (where x ~ '\d') comun_dig
             from unnest(e.w) x where x = any (g.w)) k
         where g.dn = e.dn
            or (k.comun >= 2 and k.comun * 2 >= greatest(cardinality(e.w), cardinality(g.w))
                and (k.comun_dig >= 1 or k.comun = (select count(*) from unnest(e.w) x where x !~ '\d')))
         order by (g.dn = e.dn) desc, k.comun desc, g.n desc
         limit 1) g
  )
  , con_codigo as (
    select el.orden, el.dn, el.descripcion, el.parecido,
           (select h.articulo_codigo from hist h where h.dn = el.dn and h.articulo_codigo is not null
             order by h.fecha desc nulls last, h.id desc limit 1) articulo_codigo
      from elegido el
  ),
  -- Lo mismo escrito de otra forma por Titsa: cuenta si lleva el mismo código de Ofipapel.
  conjunto as (
    select cc.orden, h.id, h.fecha from con_codigo cc join hist h on h.dn = cc.dn or h.articulo_codigo = cc.articulo_codigo
  )
  select e.orden, el.parecido, el.descripcion,
         (select count(*)::int from conjunto s where s.orden = e.orden),
         (select max(s.fecha) from conjunto s where s.orden = e.orden),
         el.articulo_codigo, a.descripcion, a.coste_neto,
         (select coalesce(jsonb_agg(jsonb_build_object('licitador', u.licitador, 'precio', u.precio, 'fecha', u.fecha,
                                                       'expediente', u.expediente, 'adjudicada', u.adjudicada)
                                    order by u.precio), '[]'::jsonb)
            from (select distinct on (o.licitador) o.licitador, o.precio, o.adjudicada, l.fecha, l.expediente
                    from conjunto s join licitacion_linea ll on ll.id = s.id join licitacion l on l.id = ll.licitacion_id
                    join licitacion_oferta o on o.linea_id = s.id
                   where s.orden = e.orden and o.precio is not null
                   order by o.licitador, l.fecha desc nulls last, s.id desc) u)
    from entrada e
    left join con_codigo el on el.orden = e.orden
    left join articulo a on a.codigo_interno = el.articulo_codigo
   order by e.orden
$$;
grant execute on function public.fn_licitacion_preparar(jsonb) to authenticated;
