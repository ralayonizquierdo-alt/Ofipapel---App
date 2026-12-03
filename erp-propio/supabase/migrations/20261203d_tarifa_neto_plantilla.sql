-- Neto de cada artículo de las tarifas y uso de la PLANTILLA (Rober, 3/12/2026: «comparar con las compras anteriores para
-- sacar el precio neto» y «se descargaron las plantillas para eso mismo»).
--
-- Hasta hoy una tarifa a precio BRUTO se guardaba sin neto (precio_neto vacío), así que no entraba en la comparativa de
-- precios. Ahora el neto de cada línea se calcula, por este orden:
--   1. el descuento que de verdad nos hace en ESE artículo (coste neto / coste bruto en articulo_proveedor);
--   2. si el artículo es nuevo, el descuento del proveedor: el de su ficha (Rober o plantilla), o el que sale de la
--      mediana de lo comprado;
--   (si la tarifa la confirma la plantilla, su descuento para todas las líneas: en esos proveedores el coste bruto de
--   GeminisWin ya viene rebajado y el descuento por artículo no es real).
-- La plantilla, además:
--   · confirma la tarifa cuando las compras solas no bastan (pocos artículos comprados o dispersos), si sus precios
--     cuadran con «tarifa menos el descuento de la plantilla» (veredicto «plantilla»);
--   · avisa si nos aplican MENOS descuento del que promete (aviso en el contraste).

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
  return jsonb_build_object(
    'comparados', greatest(coalesce(r.nb, 0), coalesce(r.nn, 0)),
    'mediana_bruto', round(r.med_b::numeric, 3), 'cuadran_bruto', round(r.pct_b::numeric, 2),
    'mediana_neto', round(r.med_n::numeric, 3), 'cuadran_neto', round(r.pct_n::numeric, 2),
    'concentracion', round(v_conc, 2), 'descuento_pct', v_dto, 'descuento_real', v_real,
    'plantilla_dto', v_pl.dto, 'plantilla_netos', v_pl.netos, 'aviso', v_aviso,
    'veredicto', v_ver);
end $$;

-- Neto de cada línea de una tarifa a precio BRUTO: descuento del artículo (lo que pagamos) o, si es nuevo, el del proveedor.
create or replace function public.fn_tarifa_calcular_neto(p_tarifa bigint, p_descuento numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_prov text;
  v_def numeric;
  v_origen text;
  n_art int;
  n_def int;
begin
  select proveedor_codigo into v_prov from compra_tarifa where id = p_tarifa;
  if v_prov is null then raise exception 'No existe la tarifa %.', p_tarifa; end if;
  if p_descuento is not null then v_def := p_descuento; v_origen := 'indicado';
  else
    select descuento_tarifa_pct, coalesce(descuento_origen, 'ficha') into v_def, v_origen from compra_proveedor_condicion where proveedor_codigo = v_prov;
    if v_def is null then
      select max(descuento_pct) into v_def from compra_proveedor_plantilla where proveedor_codigo = v_prov;
      v_origen := 'plantilla';
    end if;
    if v_def is null then
      select round(((1 - percentile_cont(0.5) within group (order by ap.coste_neto / ap.coste_bruto)) * 100)::numeric, 1) into v_def
        from articulo_proveedor ap
       where ap.proveedor_codigo = v_prov and ap.coste_bruto > 0 and ap.coste_neto > 0 and ap.coste_neto <= ap.coste_bruto;
      v_origen := 'compras';
    end if;
  end if;
  if v_def is not null and (v_def < 0 or v_def >= 100) then raise exception 'Descuento fuera de rango.'; end if;
  -- 1) Artículos ya comprados: su propio descuento (salvo si se indica uno: tarifa confirmada por la plantilla).
  update compra_tarifa_linea l
     set tipo_precio = 'bruto',
         descuento_pct = round((1 - ap.coste_neto / ap.coste_bruto) * 100, 2),
         precio_neto = round(l.precio * ap.coste_neto / ap.coste_bruto, 6)
    from articulo_proveedor ap
   where l.tarifa_id = p_tarifa and ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
     and ap.coste_bruto > 0 and ap.coste_neto > 0 and ap.coste_neto <= ap.coste_bruto
     and p_descuento is null;
  get diagnostics n_art = row_count;
  -- 2) El resto: el descuento del proveedor (si no hay ninguno, sin neto).
  update compra_tarifa_linea l
     set tipo_precio = 'bruto',
         descuento_pct = coalesce(v_def, 0),
         precio_neto = case when v_def is not null then round(l.precio * (1 - v_def / 100), 6) end
   where l.tarifa_id = p_tarifa
     and (p_descuento is not null or not exists (select 1 from articulo_proveedor ap where ap.articulo_codigo = l.articulo_codigo and ap.proveedor_codigo = v_prov
                        and ap.coste_bruto > 0 and ap.coste_neto > 0 and ap.coste_neto <= ap.coste_bruto));
  get diagnostics n_def = row_count;
  return jsonb_build_object('por_articulo', n_art, 'por_proveedor', n_def, 'descuento_proveedor', v_def, 'origen', v_origen);
end $$;

revoke all on function public.fn_tarifa_contrastar(bigint) from public, anon, authenticated;
grant execute on function public.fn_tarifa_contrastar(bigint) to service_role;
revoke all on function public.fn_tarifa_calcular_neto(bigint, numeric) from public, anon, authenticated;
grant execute on function public.fn_tarifa_calcular_neto(bigint, numeric) to service_role;
