-- Coste Líquido y Precio Liq. Medio venían cruzados del espejo de GeminisWin.
--
-- Los nombres de las columnas del DBF de GW engañan:
--   · PM_COMPRA  = «Coste Líquido» de la ficha GW: líquido de la ÚLTIMA compra (neto + portes/gastos repartidos).
--   · PRECIO_LIQ = «Precio Liq. Medio» de la ficha GW: el líquido MEDIO de las compras.
-- Comprobado el 14/12/2026 contra las compras del espejo (gw_pedido_proveedor_linea + último dto. de articulo_proveedor):
--   · 141325: última compra 400 ud a 1,57 con 10 % → neto 1,413; PM_COMPRA = 1,418 (líquido), PRECIO_LIQ = 1,452
--     (arrastra las 600 ud anteriores a 1,46). En GW: Coste Líquido 1,418, Precio Liq. Medio 1,452.
--   · 5.576 artículos con compras a precios distintos (media vs última > 3 %): PM_COMPRA está a una mediana del
--     0,75 % del neto de la última compra; PRECIO_LIQ queda más cerca de la media ponderada en el 73 % de los casos.
-- El ERP (compras.ts al recepcionar) ya usaba la semántica buena: precio_liquidado = líquido de la última compra,
-- precio_medio_compra = media. Lo que estaba mal era la carga del espejo, que metía PM_COMPRA en precio_medio_compra.
--
-- articulo_proveedor.precio_medio_compra sigue recibiendo PM_COMPRA: ahí es el líquido de la última compra a ese
-- proveedor (la pestaña de precios por proveedor lo enseña como «Líquido» y compras.ts escribe ahí c.liquido).
--
-- Se parchea la definición VIVA de las funciones (no se reescriben enteras) para no pisar cambios posteriores a la
-- migración original 20261027_fn_carga_geminiswin.sql.

do $$
declare
  v_def text;
  v_mal constant text := 'gw_n(d,''PM_COMPRA''), gw_n(d,''PRECIO_LIQ'')';
  v_bien constant text := 'gw_n(d,''PRECIO_LIQ''), gw_n(d,''PM_COMPRA'')';
begin
  -- 1. Carga del espejo: precio_medio_compra ← PRECIO_LIQ, precio_liquidado ← PM_COMPRA.
  v_def := pg_get_functiondef('public.fn_carga_gw_articulo()'::regprocedure);
  if position(v_mal in v_def) > 0 then
    execute replace(v_def, v_mal, v_bien);
  elsif position(v_bien in v_def) = 0 then
    raise exception 'fn_carga_gw_articulo: no encuentro el mapeo de PM_COMPRA / PRECIO_LIQ que hay que corregir';
  end if;

  -- 2. Licitaciones: el apaño temporal (20261213f) leía el líquido de precio_medio_compra. Vuelve a precio_liquidado.
  foreach v_def in array array[
      pg_get_functiondef('public.fn_licitacion_preparar(jsonb)'::regprocedure),
      pg_get_functiondef('public.fn_licitacion_buscar(text, text)'::regprocedure)] loop
    if position('nullif(a.precio_medio_compra, 0)' in v_def) > 0 then
      execute replace(v_def, 'nullif(a.precio_medio_compra, 0)', 'nullif(a.precio_liquidado, 0)');
    elsif position('nullif(a.precio_liquidado, 0)' in v_def) = 0 then
      raise exception 'Licitaciones: no encuentro el coste a corregir en %', left(v_def, 80);
    end if;
  end loop;

  -- 3. Datos ya cargados: se intercambian solo los artículos que siguen con el valor cruzado del crudo de GW
  --    (lo que haya escrito el propio ERP al recepcionar no se toca). Sin auditoría: es una corrección de carga.
  perform set_config('erp.sin_auditoria', 'on', true);
  update public.articulo a
     set precio_liquidado = gw_n(c.datos, 'PM_COMPRA'),
         precio_medio_compra = gw_n(c.datos, 'PRECIO_LIQ')
    from public.carga_dbf c
   where c.tabla = 'ARTICULO' and c.clave = a.codigo_interno
     and a.precio_medio_compra is distinct from a.precio_liquidado
     and a.precio_medio_compra is not distinct from gw_n(c.datos, 'PM_COMPRA')
     and a.precio_liquidado is not distinct from gw_n(c.datos, 'PRECIO_LIQ');
  perform set_config('erp.sin_auditoria', 'off', true);
end $$;

comment on column public.articulo.precio_liquidado is
  'Coste Líquido (GW PM_COMPRA): líquido de la última compra, con descuentos y portes/gastos repartidos.';
comment on column public.articulo.precio_medio_compra is
  'Precio Liq. Medio (GW PRECIO_LIQ): líquido medio de las compras.';
comment on column public.articulo_proveedor.precio_medio_compra is
  'Líquido de la última compra a este proveedor (GW PM_COMPRA de ARTPROV). El nombre de la columna es heredado.';
