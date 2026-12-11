-- Web nueva: la referencia del proveedor se enseña junto al código interno (Rober, 6/12/2026: «dentro de la ficha
-- de cada artículo debe salir bien claro el código interno y la referencia del proveedor», también en las tarjetas
-- y en el listado de la subcategoría, en pequeño).
--
-- Solo la REFERENCIA (articulo.codigo_compra_habitual): ni el nombre del proveedor ni costes. El buscador de la web
-- también la encuentra (quien pide por la referencia del catálogo del fabricante/distribuidor).
-- La vista se recrea añadiendo la columna AL FINAL (create or replace view no deja otra cosa).

create or replace view public.v_web_articulo_publico with (security_invoker = true) as
 WITH aj AS (
         SELECT COALESCE((( SELECT ((web_ajuste.valor #>> '{}'::text[]))::smallint AS int2
                   FROM web_ajuste
                  WHERE (web_ajuste.clave = 'nivel_tarifa'::text)))::integer, 0) AS nivel,
            COALESCE(( SELECT ((web_ajuste.valor #>> '{}'::text[]))::boolean AS bool
                   FROM web_ajuste
                  WHERE (web_ajuste.clave = 'precio_con_igic'::text)), false) AS con_igic,
            COALESCE(( SELECT (web_ajuste.valor #>> '{}'::text[])
                   FROM web_ajuste
                  WHERE (web_ajuste.clave = 'almacen_stock'::text)), '01'::text) AS almacen
        )
 SELECT a.codigo_interno AS codigo,
    COALESCE(NULLIF(w.nombre, ''::text), NULLIF(a.web_descripcion, ''::text), a.descripcion) AS nombre,
    COALESCE(NULLIF(w.descripcion_corta, ''::text), NULLIF(a.descripcion_corta, ''::text)) AS descripcion_corta,
    COALESCE(NULLIF(w.descripcion_larga, ''::text),
        CASE
            WHEN (NOT COALESCE(a.web_sin_observaciones, false)) THEN NULLIF(a.web_observaciones, ''::text)
            ELSE NULL::text
        END) AS descripcion,
    a.familia_codigo AS familia,
    f.descripcion AS familia_nombre,
    a.marca_codigo AS marca,
    NULLIF(a.web_fabricante, ''::text) AS fabricante,
    NULLIF(a.codigo_barras_principal, ''::text) AS ean,
    a.igic_pct,
    p.precio_sin_igic,
    o.oferta_sin_igic,
    aj.con_igic,
    round(
        CASE
            WHEN aj.con_igic THEN (p.precio_sin_igic * ((1)::numeric + (COALESCE(a.igic_pct, (0)::numeric) / (100)::numeric)))
            ELSE p.precio_sin_igic
        END, 2) AS precio,
    round(
        CASE
            WHEN (o.oferta_sin_igic IS NULL) THEN NULL::numeric
            WHEN aj.con_igic THEN (o.oferta_sin_igic * ((1)::numeric + (COALESCE(a.igic_pct, (0)::numeric) / (100)::numeric)))
            ELSE o.oferta_sin_igic
        END, 2) AS precio_oferta,
        CASE
            WHEN (o.oferta_sin_igic IS NOT NULL) THEN a.oferta_fecha_hasta
            ELSE NULL::date
        END AS oferta_hasta,
    (COALESCE(a.sin_control_stock, false) OR (COALESCE(s.cantidad_disponible, s.cantidad_actual, (0)::numeric) > (0)::numeric)) AS disponible,
        CASE
            WHEN COALESCE(a.web_sin_imagen, false) THEN NULL::text
            ELSE COALESCE(NULLIF(w.imagen_principal, ''::text),
            CASE
                WHEN (a.imagen_url ~ '^https://'::text) THEN a.imagen_url
                ELSE NULL::text
            END)
        END AS imagen,
        CASE
            WHEN COALESCE(a.web_sin_imagen, false) THEN '[]'::jsonb
            ELSE COALESCE(NULLIF(w.imagenes, '[]'::jsonb), a.imagenes_gw, '[]'::jsonb)
        END AS imagenes,
    COALESCE(a.web_destacado, false) AS destacado,
    a.fecha_alta,
    w.seo_titulo,
    w.seo_descripcion,
    NULLIF(btrim(a.codigo_compra_habitual), ''::text) AS ref_proveedor
   FROM ((((((articulo a
     CROSS JOIN aj)
     LEFT JOIN web_articulo w ON ((w.articulo_codigo = a.codigo_interno)))
     LEFT JOIN familia f ON ((f.codigo = a.familia_codigo)))
     LEFT JOIN articulo_almacen_stock s ON (((s.articulo_codigo = a.codigo_interno) AND (s.almacen_codigo = aj.almacen))))
     LEFT JOIN LATERAL ( SELECT
                CASE
                    WHEN (aj.nivel = 0) THEN a.pvp
                    ELSE COALESCE(( SELECT n.pvp
                       FROM articulo_precio_nivel n
                      WHERE ((n.articulo_codigo = a.codigo_interno) AND (n.nivel_tarifa = aj.nivel))), a.pvp)
                END AS precio_sin_igic) p ON (true))
     LEFT JOIN LATERAL ( SELECT a.precio_oferta AS oferta_sin_igic
          WHERE ((NOT COALESCE(a.web_sin_oferta, false)) AND (COALESCE(a.precio_oferta, (0)::numeric) > (0)::numeric) AND (a.precio_oferta < p.precio_sin_igic) AND ((a.oferta_fecha_desde IS NULL) OR (a.oferta_fecha_desde <= CURRENT_DATE)) AND ((a.oferta_fecha_hasta IS NOT NULL) AND (a.oferta_fecha_hasta >= CURRENT_DATE)))) o ON (true))
  WHERE (a.web_publicado AND COALESCE(a.activo, true) AND ((a.web_fecha_baja IS NULL) OR (a.web_fecha_baja > CURRENT_DATE)) AND (COALESCE(p.precio_sin_igic, (0)::numeric) > (0)::numeric) AND (NOT COALESCE(w.oculto, false)) AND ((f.codigo IS NULL) OR COALESCE(f.web_publicada, false)));

create or replace function public.web_articulo_json(v v_web_articulo_publico)
 returns jsonb language sql stable set search_path to 'public' as $function$
  select jsonb_strip_nulls(jsonb_build_object(
    'codigo', v.codigo, 'nombre', v.nombre, 'corta', v.descripcion_corta, 'familia', v.familia,
    'familia_nombre', v.familia_nombre, 'marca', v.marca, 'fabricante', v.fabricante, 'ean', v.ean,
    'ref_proveedor', v.ref_proveedor,
    'precio', v.precio, 'oferta', v.precio_oferta, 'oferta_hasta', v.oferta_hasta, 'igic', v.igic_pct,
    'con_igic', v.con_igic, 'disponible', v.disponible, 'imagen', v.imagen, 'destacado', v.destacado))
$function$;

create or replace function public.web_publica_catalogo(p_buscar text default null, p_familia text default null, p_marca text default null,
  p_orden text default 'nombre', p_limite integer default 24, p_desde integer default 0, p_solo_ofertas boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_lim int := least(greatest(coalesce(p_limite, 24), 1), 60);
  v_desde int := least(greatest(coalesce(p_desde, 0), 0), 20000);
  v_pal text[];
  r jsonb;
begin
  v_pal := array(select x from unnest(regexp_split_to_array(web_norm(left(coalesce(p_buscar, ''), 80)), '\s+')) x where length(x) >= 2 limit 6);
  with base as (
    select v.* from v_web_articulo_publico v
    where (p_familia is null or exists (select 1 from unnest(string_to_array(left(p_familia, 400), ',')) pf where pf <> '' and starts_with(v.familia, btrim(pf))))
      and (p_marca is null or v.marca = p_marca)
      and (not coalesce(p_solo_ofertas, false) or v.precio_oferta is not null)
      and (cardinality(v_pal) = 0 or not exists (
        select 1 from unnest(v_pal) w
        where position(w in web_norm(v.nombre || ' ' || v.codigo || ' ' || coalesce(v.ean, '') || ' ' || coalesce(v.marca, '') || ' '
          || coalesce(v.fabricante, '') || ' ' || coalesce(v.ref_proveedor, ''))) = 0))
  ), pag as (
    select * from base
    order by case when p_orden = 'precio' then coalesce(precio_oferta, precio) end asc nulls last,
             case when p_orden = 'precio_desc' then coalesce(precio_oferta, precio) end desc nulls last,
             case when p_orden = 'novedad' then fecha_alta end desc nulls last,
             (imagen is null), nombre, codigo
    limit v_lim offset v_desde
  )
  select jsonb_build_object('total', (select count(*) from base), 'desde', v_desde, 'limite', v_lim,
    'articulos', coalesce((select jsonb_agg(web_articulo_json(pag::public.v_web_articulo_publico)) from pag), '[]'::jsonb)) into r;
  return r;
end $function$;
