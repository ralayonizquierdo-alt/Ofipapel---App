-- Contraste de una tarifa con lo que ya le hemos comprado al proveedor (Rober, 3/12/2026: «en vez de confirmar las tarifas
-- en el gestor, ¿no se podría comparar con las compras anteriores?»).
-- Compara el precio de cada artículo emparejado con su coste bruto (tarifa) y su coste neto de compra en articulo_proveedor.
-- Si la mayoría cuadra con uno de los dos, el formato de la tarifa es bueno y se sabe si el precio es bruto o neto: E-milio lo
-- confirma solo. Si no cuadra (columna equivocada, PVP, precio por 100…), queda para que Compras lo confirme a mano.
-- Calibrado con APLI (mediana 0,99 contra el bruto, 73 % a menos del 25 %; contra el neto 1,67) y FAIBO (1,09 y 58 %).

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
  -- Bruto si la mediana está entre -15 % y +20 % del coste bruto (las tarifas nuevas suben) y al menos la mitad cuadra a ±25 %.
  if r.nb >= 20 and r.med_b between 0.85 and 1.20 and r.pct_b >= 0.5 then v_ver := 'bruto';
  elsif r.nn >= 20 and r.med_n between 0.85 and 1.20 and r.pct_n >= 0.5 then v_ver := 'neto';
  end if;
  return jsonb_build_object(
    'comparados', greatest(coalesce(r.nb, 0), coalesce(r.nn, 0)),
    'mediana_bruto', round(r.med_b::numeric, 3), 'cuadran_bruto', round(r.pct_b::numeric, 2),
    'mediana_neto', round(r.med_n::numeric, 3), 'cuadran_neto', round(r.pct_n::numeric, 2),
    'veredicto', v_ver);
end $$;

revoke all on function public.fn_tarifa_contrastar(bigint) from public, anon, authenticated;
grant execute on function public.fn_tarifa_contrastar(bigint) to service_role;

-- Fija el tipo de precio de una tarifa ya cargada (lo decide el contraste): neto = el precio ya es el neto.
create or replace function public.fn_tarifa_fijar_tipo(p_tarifa bigint, p_tipo text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_tipo not in ('bruto', 'neto') then raise exception 'tipo debe ser bruto o neto.'; end if;
  update compra_tarifa_linea set tipo_precio = p_tipo, precio_neto = case when p_tipo = 'neto' then precio end
   where tarifa_id = p_tarifa and tipo_precio is distinct from p_tipo;
end $$;

revoke all on function public.fn_tarifa_fijar_tipo(bigint, text) from public, anon, authenticated;
grant execute on function public.fn_tarifa_fijar_tipo(bigint, text) to service_role;

-- 2.ª parte (3/12/2026): tarifas de PRECIO DE VENTA RECOMENDADO (PVR/PVP), como la de Pilot. No cuadran con el coste bruto ni
-- con el neto, pero la proporción con lo que pagamos es casi la misma en todos los artículos (Pilot: el 83 % paga el PVR entre
-- 2,22, a ±10 %). Entonces el descuento sale de las compras: 1 - 1/mediana (Pilot, 55 %) y el neto de cada línea se calcula.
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
  if r.nb >= 20 and r.med_b between 0.85 and 1.20 and r.pct_b >= 0.5 then v_ver := 'bruto';
  elsif r.nn >= 20 and r.med_n between 0.85 and 1.20 and r.pct_n >= 0.5 then v_ver := 'neto';
  elsif r.nn >= 20 and r.med_n between 1.25 and 5 then
    -- ¿Proporción estable? Al menos el 60 % de los artículos a ±10 % de la mediana.
    select avg((abs(l.precio / ap.coste_neto / r.med_n - 1) <= 0.10)::int) into v_conc
      from compra_tarifa_linea l
      join articulo_proveedor ap on ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
     where l.tarifa_id = p_tarifa and l.precio > 0 and ap.coste_neto > 0;
    if v_conc >= 0.6 then
      v_ver := 'pvp';
      v_dto := round((1 - 1 / r.med_n::numeric) * 100, 1);
    end if;
  end if;
  return jsonb_build_object(
    'comparados', greatest(coalesce(r.nb, 0), coalesce(r.nn, 0)),
    'mediana_bruto', round(r.med_b::numeric, 3), 'cuadran_bruto', round(r.pct_b::numeric, 2),
    'mediana_neto', round(r.med_n::numeric, 3), 'cuadran_neto', round(r.pct_n::numeric, 2),
    'concentracion', round(v_conc, 2), 'descuento_pct', v_dto,
    'veredicto', v_ver);
end $$;

drop function if exists public.fn_tarifa_fijar_tipo(bigint, text);
-- Fija el tipo de precio de una tarifa ya cargada (lo decide el contraste). Con descuento (tarifa PVR), el neto de cada
-- línea es precio × (1 - descuento).
create or replace function public.fn_tarifa_fijar_tipo(p_tarifa bigint, p_tipo text, p_descuento numeric default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if p_tipo not in ('bruto', 'neto') then raise exception 'tipo debe ser bruto o neto.'; end if;
  if p_descuento is not null and (p_descuento < 0 or p_descuento >= 100) then raise exception 'Descuento fuera de rango.'; end if;
  update compra_tarifa_linea
     set tipo_precio = p_tipo,
         descuento_pct = coalesce(p_descuento, 0),
         precio_neto = case when p_tipo = 'neto' then precio
                            when p_descuento is not null then round(precio * (1 - p_descuento / 100), 6) end
   where tarifa_id = p_tarifa;
end $$;

revoke all on function public.fn_tarifa_contrastar(bigint) from public, anon, authenticated;
grant execute on function public.fn_tarifa_contrastar(bigint) to service_role;
revoke all on function public.fn_tarifa_fijar_tipo(bigint, text, numeric) from public, anon, authenticated;
grant execute on function public.fn_tarifa_fijar_tipo(bigint, text, numeric) to service_role;
