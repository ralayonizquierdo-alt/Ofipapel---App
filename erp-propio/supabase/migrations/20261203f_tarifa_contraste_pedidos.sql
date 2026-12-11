-- Contraste de tarifas con los ÚLTIMOS PEDIDOS de GeminisWin y detección de tarifa de otro proveedor (3/12/2026).
-- Rober: «de todos estos proveedores tiene que haber compras anteriores». Las había: el contraste con el coste de la ficha
-- fallaba porque ese coste es antiguo o de otra unidad. Ver los comentarios dentro de la función.

create or replace function public.fn_tarifa_contrastar(p_tarifa bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_prov text;
  r record;
  v_ver text;
  v_conc numeric;
  v_dto numeric;
  v_real numeric;
  v_pl record;
  v_aviso text;
  v_np int;
  v_pp numeric;
  v_otro record;
  v_propios int;
begin
  select proveedor_codigo into v_prov from compra_tarifa where id = p_tarifa;
  if v_prov is null then raise exception 'No existe la tarifa %.', p_tarifa; end if;
  select count(*) filter (where ap.coste_bruto > 0) nb,
         count(*) filter (where ap.coste_neto > 0) nn,
         percentile_cont(0.5) within group (order by l.precio / nullif(ap.coste_bruto, 0)) med_b,
         avg(case when ap.coste_bruto > 0 then (abs(l.precio / ap.coste_bruto - 1) <= 0.25)::int end) pct_b,
         percentile_cont(0.5) within group (order by l.precio / nullif(ap.coste_neto, 0)) med_n,
         avg(case when ap.coste_neto > 0 then (abs(l.precio / ap.coste_neto - 1) <= 0.25)::int end) pct_n
    into r
    from compra_tarifa_linea l
    join articulo_proveedor ap on ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
   where l.tarifa_id = p_tarifa and l.precio > 0;
  -- Descuento real que nos hace (mediana de coste neto / coste bruto de lo comprado).
  select round(((1 - percentile_cont(0.5) within group (order by ap.coste_neto / ap.coste_bruto)) * 100)::numeric, 1) into v_real
    from articulo_proveedor ap
   where ap.proveedor_codigo = v_prov and ap.coste_bruto > 0 and ap.coste_neto > 0 and ap.coste_neto <= ap.coste_bruto;
  select max(descuento_pct) dto, bool_or(precios_netos) netos, string_agg(distinct plantilla, ', ') nombre into v_pl
    from compra_proveedor_plantilla where proveedor_codigo = v_prov;

  if r.nb >= 20 and r.med_b between 0.85 and 1.20 and r.pct_b >= 0.5 then v_ver := 'bruto';
  elsif r.nn >= 20 and r.med_n between 0.85 and 1.20 and r.pct_n >= 0.5 then v_ver := 'neto';
  elsif r.nn >= 20 and r.med_n between 1.25 and 5 then
    select avg((abs(l.precio / ap.coste_neto / r.med_n - 1) <= 0.10)::int) into v_conc
      from compra_tarifa_linea l
      join articulo_proveedor ap on ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
     where l.tarifa_id = p_tarifa and l.precio > 0 and ap.coste_neto > 0;
    if v_conc >= 0.6 then
      v_ver := 'pvp';
      v_dto := round((1 - 1 / r.med_n::numeric) * 100, 1);
    end if;
  end if;
  -- Sin veredicto por la ficha del artículo: los ÚLTIMOS PEDIDOS de GeminisWin (3/12/2026). El coste de la ficha puede ser de
  -- hace años o de otra unidad (caja/unidad), y entonces los ratios se dispersan aunque la columna sea la buena (Esselte,
  -- Jovi, Factis, Pryse). El precio de compra de cada línea de pedido es el de tarifa: si al menos el 40 % de los artículos
  -- pedidos en los últimos 3 años cuadran a ±10 %, la columna es la buena y el precio es bruto (o neto, si la plantilla lo dice).
  -- Comprobado con las 24 tarifas cargadas: las de venta recomendada (Arge, Talens) no pasan del 29 %.
  if v_ver is null then
    with ult as (
      select distinct on (gl.articulo_codigo) gl.articulo_codigo, gl.precio_compra
        from gw_pedido_proveedor_linea gl
        join gw_pedido_proveedor g on g.oficina = gl.oficina and g.numero = gl.numero
       where g.proveedor_codigo = v_prov and gl.precio_compra > 0 and g.fecha_hora > now() - interval '36 months'
       order by gl.articulo_codigo, g.fecha_hora desc)
    select count(*), avg((abs(l.precio / u.precio_compra - 1) <= 0.10)::int) into v_np, v_pp
      from compra_tarifa_linea l join ult u on u.articulo_codigo = l.articulo_codigo
     where l.tarifa_id = p_tarifa and l.precio > 0;
    -- Con pocos artículos pedidos (10-19), se pide que cuadre la mitad (Iberplas: 15, el 53 %; Plico, Dohe, Carchivo: >90 %).
    if (v_np >= 20 and v_pp >= 0.40) or (v_np >= 10 and v_pp >= 0.50) then
      v_ver := case when v_pl.netos and coalesce(v_pl.dto, 0) = 0 then 'neto' else 'bruto' end;
    end if;
  end if;
  -- Sin veredicto por las compras: la plantilla, si cuadra con lo poco comprado (al menos 5 artículos, a ±15 %).
  if v_ver is null and r.nn >= 5 then
    if v_pl.dto > 0 and r.med_n between 0.85 / (1 - v_pl.dto / 100) and 1.15 / (1 - v_pl.dto / 100) then
      v_ver := 'plantilla';
      v_dto := v_pl.dto;
    elsif v_pl.netos and v_pl.dto is null and r.med_n between 0.85 and 1.25 then
      v_ver := 'neto';
    end if;
  end if;
  -- ¿Nos aplican menos descuento del que promete la plantilla? (2 puntos de margen). Solo cuando el descuento real se sabe:
  -- tarifa bruta (coste neto / bruto de lo comprado) o de venta recomendada (sale de la proporción). En otros proveedores
  -- GeminisWin guarda el bruto ya rebajado y ese cálculo no vale.
  if v_pl.dto > 0 and v_ver in ('bruto', 'pvp') and (case when v_ver = 'pvp' then v_dto else v_real end) < v_pl.dto - 2 then
    v_aviso := format('La plantilla (%s) dice un %s %% de descuento y en lo que compramos sale un %s %%.', v_pl.nombre, v_pl.dto,
                      coalesce(case when v_ver = 'pvp' then v_dto end, v_real));
  end if;
  -- ¿Es de OTRO proveedor? (3/12/2026: la tarifa de Uni, que manda su agente, se subió a mano como de Rocada.) Si casi todos los
  -- artículos que se reconocen son de otro proveedor, no se da por buena y se avisa.
  select ap.proveedor_codigo, p.nombre, count(*) n into v_otro
    from compra_tarifa_linea l join articulo_proveedor ap on ap.articulo_codigo = l.articulo_codigo
    join proveedor p on p.codigo = ap.proveedor_codigo
   where l.tarifa_id = p_tarifa and ap.proveedor_codigo <> v_prov
     -- otra ficha de la MISMA empresa (Talens Ofipapel / Talens Aliz, Uni / Uni librerías) no cuenta como otro proveedor
     and not exists (select 1 from proveedor yo where yo.codigo = v_prov
                      and (coalesce(nullif(yo.nif, ''), '-') = coalesce(nullif(p.nif, ''), '+') or left(upper(yo.nombre), 5) = left(upper(p.nombre), 5)))
   group by 1, 2 order by 3 desc limit 1;
  select count(*) into v_propios from compra_tarifa_linea l join articulo_proveedor ap on ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
   where l.tarifa_id = p_tarifa;
  if v_otro.n >= 20 and v_otro.n > 3 * v_propios then
    v_ver := null;
    v_aviso := format('Parece la tarifa de %s (%s de sus artículos frente a %s de este proveedor): revisa a qué proveedor corresponde.', v_otro.nombre, v_otro.n, v_propios);
  end if;
  return jsonb_build_object(
    'comparados', greatest(coalesce(r.nb, 0), coalesce(r.nn, 0), coalesce(v_np, 0)),
    'pedidos_comparados', v_np, 'pedidos_cuadran', round(v_pp, 2),
    -- veredicto sacado de los pedidos sin plantilla: el tipo (bruto/neto) lo dice el propio Excel si lo marca
    'por_pedidos', v_ver is not null and v_np is not null and coalesce(v_pl.netos, false) = false and v_pl.dto is null,
    'mediana_bruto', round(r.med_b::numeric, 3), 'cuadran_bruto', round(r.pct_b::numeric, 2),
    'mediana_neto', round(r.med_n::numeric, 3), 'cuadran_neto', round(r.pct_n::numeric, 2),
    'concentracion', round(v_conc, 2), 'descuento_pct', v_dto, 'descuento_real', v_real,
    'plantilla_dto', v_pl.dto, 'plantilla_netos', v_pl.netos, 'aviso', v_aviso,
    'veredicto', v_ver);
end $$;

