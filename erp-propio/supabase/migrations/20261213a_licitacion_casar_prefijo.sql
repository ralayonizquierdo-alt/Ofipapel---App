-- Licitaciones: el prefijo del expediente (iniciales de quien lo pide en Titsa) no siempre coincide entre el Excel y el
-- presupuesto de GeminisWin («OFCSDAFJ 07/0126» en la comparativa, «OFCSDAER 07/0126» en el presupuesto). Se casa por
-- tipo (OF/MOB) + número/mes; si hay varios candidatos manda el prefijo exacto y luego el que más cantidades comparte.
create or replace function public.fn_licitacion_expediente_clave(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select left(n, 2) || substring(n from ' (.*)$') from (select fn_licitacion_expediente_norm(p) n) x
$$;
create index if not exists gw_pedido_cliente_linea_lic_clave on public.gw_pedido_cliente_linea (fn_licitacion_expediente_clave(descripcion))
  where pvp is null and articulo_codigo in ('00001', '00003');

create or replace function public.fn_licitacion_presupuesto(p_id bigint, out oficina text, out id_pedido bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with lic as (select fn_licitacion_expediente_norm(expediente) exp, fn_licitacion_expediente_clave(expediente) clave
                 from licitacion where id = p_id),
  cand as (
    select p.oficina, p.id_pedido, p.presupuesto, p.fecha,
           bool_or(fn_licitacion_expediente_norm(x.descripcion) = lic.exp) exacto
      from lic
      join gw_pedido_cliente_linea x on x.pvp is null and x.articulo_codigo in ('00001', '00003') and fn_licitacion_expediente_clave(x.descripcion) = lic.clave
      join gw_pedido_cliente p on p.oficina = x.oficina and p.id_pedido = x.id_pedido
     where p.cliente_codigo in ('04152', '04151', '04132')
     group by 1, 2, 3, 4
  )
  select c.oficina, c.id_pedido
    from cand c
   order by c.exacto desc,
            (select count(*) from licitacion_linea ll
              where ll.licitacion_id = p_id
                and exists (select 1 from gw_pedido_cliente_linea y
                             where y.oficina = c.oficina and y.id_pedido = c.id_pedido and y.cantidad = ll.cantidad)) desc,
            c.presupuesto desc, c.fecha desc, c.id_pedido desc
   limit 1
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
  -- El presupuesto del expediente (aunque cambien las iniciales del prefijo): fn_licitacion_presupuesto.
  select x.oficina, x.id_pedido into v_ofi, v_ped from fn_licitacion_presupuesto(p_id) x;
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

-- Volver a casar lo ya importado.
do $$ declare r record; begin
  perform set_config('erp.sin_auditoria', 'on', true);
  for r in select id from licitacion loop perform fn_licitacion_casar(r.id); end loop;
end $$;
