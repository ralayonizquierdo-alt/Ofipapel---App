-- Publicar en la WEB NUEVA un artículo que en GeminisWin no tiene marcado «publicar en web».
-- El campo articulo.web_publicado es espejo de GeminisWin y no se puede escribir desde el ERP (se pisa).
-- Se añade una marca propia del ERP en web_articulo (tabla de la web nueva, con RLS y auditoría ya puestas):
--   web_articulo.publicar = true  → sale en la web nueva aunque GeminisWin diga que no.
-- No toca ofipapel.net (WooCommerce se alimenta de GeminisWin) ni GeminisWin.
-- Quitar del todo uno que SÍ está en GeminisWin sigue siendo «oculto» (Web → Catálogo web) o GeminisWin.

alter table public.web_articulo add column if not exists publicar boolean not null default false;
comment on column public.web_articulo.publicar is
  'Publicar en la web nueva aunque GeminisWin no tenga marcado publicar en web. Se marca desde el pedido a proveedor.';

create or replace view public.v_web_articulo_publico with (security_invoker = true) as
 WITH aj AS (
         SELECT COALESCE((( SELECT (web_ajuste.valor #>> '{}'::text[])::smallint AS int2
                   FROM web_ajuste
                  WHERE web_ajuste.clave = 'nivel_tarifa'::text))::integer, 0) AS nivel,
            COALESCE(( SELECT (web_ajuste.valor #>> '{}'::text[])::boolean AS bool
                   FROM web_ajuste
                  WHERE web_ajuste.clave = 'precio_con_igic'::text), false) AS con_igic,
            COALESCE(( SELECT web_ajuste.valor #>> '{}'::text[]
                   FROM web_ajuste
                  WHERE web_ajuste.clave = 'almacen_stock'::text), '01'::text) AS almacen
        )
 SELECT a.codigo_interno AS codigo,
    COALESCE(NULLIF(w.nombre, ''::text), NULLIF(a.web_descripcion, ''::text), a.descripcion) AS nombre,
    COALESCE(NULLIF(w.descripcion_corta, ''::text), NULLIF(a.descripcion_corta, ''::text)) AS descripcion_corta,
    COALESCE(NULLIF(w.descripcion_larga, ''::text),
        CASE
            WHEN NOT COALESCE(a.web_sin_observaciones, false) THEN NULLIF(a.web_observaciones, ''::text)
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
            WHEN aj.con_igic THEN p.precio_sin_igic * (1::numeric + COALESCE(a.igic_pct, 0::numeric) / 100::numeric)
            ELSE p.precio_sin_igic
        END, 2) AS precio,
    round(
        CASE
            WHEN o.oferta_sin_igic IS NULL THEN NULL::numeric
            WHEN aj.con_igic THEN o.oferta_sin_igic * (1::numeric + COALESCE(a.igic_pct, 0::numeric) / 100::numeric)
            ELSE o.oferta_sin_igic
        END, 2) AS precio_oferta,
        CASE
            WHEN o.oferta_sin_igic IS NOT NULL THEN a.oferta_fecha_hasta
            ELSE NULL::date
        END AS oferta_hasta,
    COALESCE(a.sin_control_stock, false) OR COALESCE(s.cantidad_disponible, s.cantidad_actual, 0::numeric) > 0::numeric AS disponible,
        CASE
            WHEN COALESCE(a.web_sin_imagen, false) THEN NULL::text
            ELSE COALESCE(NULLIF(w.imagen_principal, ''::text),
            CASE
                WHEN a.imagen_url ~ '^https://'::text THEN a.imagen_url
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
   FROM articulo a
     CROSS JOIN aj
     LEFT JOIN web_articulo w ON w.articulo_codigo = a.codigo_interno
     LEFT JOIN familia f ON f.codigo = a.familia_codigo
     LEFT JOIN articulo_almacen_stock s ON s.articulo_codigo = a.codigo_interno AND s.almacen_codigo = aj.almacen
     LEFT JOIN LATERAL ( SELECT
                CASE
                    WHEN aj.nivel = 0 THEN a.pvp
                    ELSE COALESCE(( SELECT n.pvp
                       FROM articulo_precio_nivel n
                      WHERE n.articulo_codigo = a.codigo_interno AND n.nivel_tarifa = aj.nivel), a.pvp)
                END AS precio_sin_igic) p ON true
     LEFT JOIN LATERAL ( SELECT a.precio_oferta AS oferta_sin_igic
          WHERE NOT COALESCE(a.web_sin_oferta, false) AND COALESCE(a.precio_oferta, 0::numeric) > 0::numeric AND a.precio_oferta < p.precio_sin_igic AND (a.oferta_fecha_desde IS NULL OR a.oferta_fecha_desde <= CURRENT_DATE) AND a.oferta_fecha_hasta IS NOT NULL AND a.oferta_fecha_hasta >= CURRENT_DATE) o ON true
  WHERE (a.web_publicado OR COALESCE(w.publicar, false))
    AND COALESCE(a.activo, true) AND (a.web_fecha_baja IS NULL OR a.web_fecha_baja > CURRENT_DATE)
    AND COALESCE(p.precio_sin_igic, 0::numeric) > 0::numeric AND NOT COALESCE(w.oculto, false)
    AND (f.codigo IS NULL OR COALESCE(f.web_publicada, false) OR COALESCE(w.publicar, false));

-- Marcar / desmarcar desde la ficha del pedido a proveedor (quien puede hacer pedidos, puede publicarlo).
create or replace function public.fn_articulo_web_publicar(p_codigo text, p_si boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_gw boolean;
begin
  if not fn_puede('/pedidos-proveedor') and not fn_puede('/gestor-pedidos-proveedor') and not fn_puede('/web/contenidos') then
    raise exception 'No tienes permiso para publicar artículos en la web.' using errcode = '42501';
  end if;
  select coalesce(web_publicado, false) into v_gw from articulo where codigo_interno = p_codigo;
  if not found then raise exception 'No encuentro el artículo %.', p_codigo; end if;
  insert into web_articulo (articulo_codigo, publicar, oculto)
  values (p_codigo, p_si, false)
  on conflict (articulo_codigo) do update
    set publicar = excluded.publicar,
        oculto = case when p_si then false else web_articulo.oculto end;
  return jsonb_build_object('codigo', p_codigo, 'publicar', p_si, 'en_geminiswin', v_gw);
end $$;
revoke all on function public.fn_articulo_web_publicar(text, boolean) from public, anon;
grant execute on function public.fn_articulo_web_publicar(text, boolean) to authenticated;
