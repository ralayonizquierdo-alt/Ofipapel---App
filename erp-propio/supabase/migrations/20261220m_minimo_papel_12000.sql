-- Papel 79537: plazo de un contenedor ~3 semanas (Rober, 09/12/2026). Mínimo 12.000 (3 semanas de venta + margen),
-- máximo 21.600 (mínimo + un contenedor completo de 9.600).
update compra_articulo_minimo_fijo set minimo = 12000, maximo = 21600,
  motivo = 'Contenedor completo 9600 paq; ~10000/mes; plazo ~3 semanas + margen (Rober 09/12/2026)'
where articulo_codigo = '79537';
select fn_compras_politica_aplicar('79537', null);
