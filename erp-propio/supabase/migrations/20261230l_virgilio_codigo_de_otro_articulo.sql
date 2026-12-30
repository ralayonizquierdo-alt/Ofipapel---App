-- Virgilio avisa cuando un artículo NUEVO de un pedido lleva la referencia de otro que ya existe y no se le parece
-- (Rober, 30/12/2026: las pegatinas 20221 de Apli entraron en GeminisWin como 92609 «Ringbook A4» y nadie avisó).

-- ¿Comparten alguna palabra? (CAL = CALENDARIO, LÁPICES = LÁPIZ). Las medidas y las palabras de relleno no cuentan.
create or replace function public.fn_descripciones_se_parecen(p_a text, p_b text)
returns boolean language sql immutable set search_path to 'public', 'pg_temp' as $$
  with t as (
    select l.lado, w from (values (1, p_a), (2, p_b)) l(lado, txt),
      regexp_split_to_table(translate(upper(coalesce(l.txt, '')), 'ÁÉÍÓÚÜÑÀÈÌÒÙ', 'AEIOUUNAEIOU'), '[^A-Z0-9]+') w
     where length(w) >= 2 and w ~ '[A-Z]' and w !~ '^\d+[A-Z]{1,2}$'
       and w not in ('A3','A4','A5','A6','DE','DEL','LA','EL','LOS','LAS','EN','CON','SIN','PARA','POR','UN','UD','UDS','UNI','PACK','CAJA','MM','CM','ML','KG','GR','COLOR','COLORES','SURTIDO','SURTIDOS'))
  select exists (select 1 from t a join t b on a.lado = 1 and b.lado = 2
     and (a.w = b.w or (least(length(a.w), length(b.w)) >= 3
          and left(a.w, least(4, length(a.w), length(b.w))) = left(b.w, least(4, length(a.w), length(b.w))))))
$$;

create or replace function public.fn_virgilio_codigo_ajeno()
returns table(clave text, pedido text, proveedor text, referencia text, nuevo text, codigo text, articulo text, compra text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with s as (
    select l.tienda_terminal_codigo t, l.numero n, l.linea, l.referencia, l.cantidad, p.proveedor_codigo prov, p.fecha_hora::date f,
           concat_ws(' ', l.descripcion, l.descripcion_proveedor) des, coalesce(l.descripcion, l.descripcion_proveedor) corta, l.ean
      from pedido_proveedor_linea_sin_alta l
      join pedido_proveedor p on p.tienda_terminal_codigo = l.tienda_terminal_codigo and p.numero = l.numero
     where nullif(btrim(l.referencia), '') is not null and p.fecha_hora > now() - interval '60 days' and not coalesce(p.es_abono, false)
  ), c as (
    -- Antes de subirlo: la referencia ya es de otro artículo
    select s.*, fn_fotografo_buscar_articulo(s.prov, s.referencia, s.ean) ->> 'codigo' cod, null::text compra from s
    union all
    -- Ya en GeminisWin: el código con el que ha entrado
    select s.*, g.articulo_codigo, g.oficina || '-' || g.numero
      from s join lateral (select e.compra_gw from compra_pedido_gw_envio e where e.tienda_terminal_codigo = s.t and e.numero = s.n
                             and e.estado = 'subido' and e.compra_gw ~ '^\d+$' order by e.id desc limit 1) e on true
      join gw_pedido_proveedor o on o.numero = e.compra_gw::bigint and o.proveedor_codigo = s.prov
      join gw_pedido_proveedor_linea g on g.oficina = o.oficina and g.numero = o.numero and upper(btrim(g.codigo_compra)) = upper(btrim(s.referencia))
  )
  select distinct on (c.t, c.n, c.linea) c.t || '-' || c.n || '-' || c.linea, c.t || '/' || c.n, coalesce(v.nombre, c.prov), c.referencia,
         c.corta, a.codigo_interno, a.descripcion, c.compra
    from c join articulo a on a.codigo_interno = c.cod left join proveedor v on v.codigo = c.prov
   where (c.compra is not null or a.fecha_baja is null or a.fecha_baja > current_date) and (a.fecha_alta is null or a.fecha_alta < c.f) and nullif(btrim(c.des), '') is not null
     and not fn_descripciones_se_parecen(c.des, a.descripcion)
   order by c.t, c.n, c.linea, c.compra nulls last
$$;
revoke all on function public.fn_virgilio_codigo_ajeno() from public, anon, authenticated;

do $do$
declare v text;
begin
  -- Mientras el código no sea el bueno, el pedido del ERP no lo copia de GeminisWin.
  v := pg_get_functiondef('public.fn_compras_nuevos_ya_de_alta()'::regprocedure);
  if v not like '%fn_descripciones_se_parecen%' then
    v := replace(v, E'     where nullif(btrim(s.referencia), \'\') is not null\n',
      E'     where nullif(btrim(s.referencia), \'\') is not null\n'
      || E'       and (a.fecha_alta >= p.fecha_hora::date or nullif(btrim(concat_ws(\' \', s.descripcion, s.descripcion_proveedor)), \'\') is null\n'
      || E'            or fn_descripciones_se_parecen(concat_ws(\' \', s.descripcion, s.descripcion_proveedor), a.descripcion))\n');
    if v not like '%fn_descripciones_se_parecen%' then raise exception 'ya_de_alta no ha cambiado'; end if;
    execute v;
  end if;
  v := pg_get_functiondef('public.fn_virgilio_pasada_extra()'::regprocedure);
  if v not like '%codigo_ajeno%' then
    v := replace(v, E'  return array_to_string(v_out, \' · \');',
$x$  para := coalesce((select valor #>> '{}' from parametro where clave = 'vigilante.codigo_ajeno_para'), 'Rober');
  select count(*), string_agg('Pedido ' || pedido || ' · ' || proveedor || ' · ref. ' || referencia || ' «' || coalesce(nuevo, '') || '» '
           || case when compra is null then 'tiene la referencia del ' else 'ha entrado en la compra ' || compra || ' como ' end
           || codigo || ' «' || coalesce(articulo, '') || '»', E'\n' order by clave)
    into v_n, v_txt from fn_virgilio_codigo_ajeno() where fn_virgilio_activa('codigo_ajeno');
  -- Correo solo si hay alguna línea que no estaba ya en el aviso abierto
  if v_n > 0 and exists (select 1 from unnest(string_to_array(v_txt, E'\n')) l
       where position(l in coalesce((select i.descripcion from vigilancia_aviso a join incidencia i on i.id = a.incidencia_id
                                      where a.clave = 'codigo_ajeno' and i.estado in ('abierta', 'en_curso')), '')) = 0) then
    perform fn_virgilio_correo_aviso(para, format('No liquidar todavía: %s con el código de otro', case when v_n = 1 then '1 artículo nuevo' else v_n || ' artículos nuevos' end), v_txt);
  end if;
  perform fn_virgilio_aviso('codigo_ajeno', para, v_n, format('Artículos nuevos con el código de otro: %s', v_n),
    'No liquidar la compra hasta darlos de alta con su propio código en GeminisWin. Se cierra sola.' || E'\n' || coalesce(v_txt, ''),
    '/gestor-pedidos-proveedor/semanal', 'alta');
  v_out := v_out || format('código de otro %s', v_n);

  return array_to_string(v_out, ' · ');$x$);
    if v not like '%codigo_ajeno%' then raise exception 'pasada_extra no ha cambiado'; end if;
    execute v;
  end if;
end $do$;

update agente_funcion set orden = 11 where agente = 'vigilante' and orden = 10 and clave is null;
insert into agente_funcion (agente, clave, orden, texto, activa)
select 'vigilante', 'codigo_ajeno', 10, '10. Artículos nuevos de un pedido que llevan la referencia de otro artículo que no se le parece: aviso antes de liquidar, en la pantalla y por correo al momento.', true
 where not exists (select 1 from agente_funcion where agente = 'vigilante' and clave = 'codigo_ajeno');

-- El Fotógrafo no une con artículos de baja y prefiere los del propio proveedor antes que los de sus hermanos
do $do$
declare v text := pg_get_functiondef('public.fn_fotografo_buscar_articulo(text,text,text)'::regprocedure);
begin
  if v like '%vivos as%' then return; end if;
  v := replace(v, 'r as (select array_agg(distinct c) cs from por_ref)', $x$vivos as (
    select a.codigo_interno c, (a.proveedor_habitual_codigo = p_proveedor
             or exists (select 1 from articulo_proveedor ap where ap.articulo_codigo = a.codigo_interno and ap.proveedor_codigo = p_proveedor)) propio
      from articulo a where a.codigo_interno in (select c from por_ref union select c from por_ref0 union select c from por_ean)
       and (a.fecha_baja is null or a.fecha_baja > current_date)),
  r as (select coalesce(array_agg(distinct c) filter (where propio), array_agg(distinct c)) cs from por_ref join vivos using (c))$x$);
  v := replace(v, 'cs from por_ref0)', 'cs from por_ref0 join vivos using (c))');
  v := replace(v, 'cs from por_ean)', 'cs from por_ean join vivos using (c))');
  if v not like '%por_ean join vivos%' or v not like '%por_ref0 join vivos%' then raise exception 'buscar_articulo no ha cambiado'; end if;
  execute v;
end $do$;
