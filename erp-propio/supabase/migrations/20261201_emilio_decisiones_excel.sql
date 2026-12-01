-- E-milio (1/12/2026): textos de la ficha, decisión por línea y Excel de GeminisWin con esas decisiones.
--
-- · correo_proveedor_documento.decisiones: {"<tipo>:<n>": "reclamar" | "aceptar" | "excluir"} — lo que Rober elige
--   en cada diferencia (tipo = faltan | menos | mas | precio; n = línea del pedido, como la numera la comprobación).
-- · fn_correo_pedido_excel_gw: las líneas del pedido (ERP o GeminisWin) con su número «n», en el formato del Excel
--   de importación de GeminisWin. El navegador aplica las decisiones y monta el .xls.

alter table public.correo_proveedor_documento
  add column if not exists decisiones jsonb not null default '{}'::jsonb;
comment on column public.correo_proveedor_documento.decisiones is
  'Decisión por diferencia: {"precio:3":"aceptar"}. reclamar = la línea queda como se pidió; aceptar = vale lo del documento; excluir = fuera del pedido.';

create or replace function public.fn_correo_pedido_excel_gw(p_origen text, p_tienda text, p_numero bigint)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select case when p_origen = 'GW' then (
    select jsonb_build_object(
      'tienda', p.oficina, 'numero', p.numero,
      'fecha', to_char(p.fecha_hora at time zone 'Atlantic/Canary', 'YYYY-MM-DD'),
      'proveedor', p.proveedor_codigo, 'proveedor_nombre', pr.nombre, 'almacen', p.almacen_codigo,
      'lineas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'n', x.n,
                 'ean', coalesce(nullif(a.codigo_barras_principal, ''), ''),
                 'marca', coalesce(a.marca_codigo, ''),
                 'ref', coalesce(x.codigo_compra, ''),
                 'descripcion', coalesce(x.descripcion, a.descripcion, ''),
                 'cajas', null, 'uds_caja', null,
                 'unidades', coalesce(x.total_unidades, x.cantidad),
                 'precio', x.precio_compra, 'descuento', 0, 'igic', 0,
                 'importe', round(coalesce(x.total_unidades, x.cantidad) * coalesce(x.precio_compra, 0), 2),
                 'familia', coalesce(a.familia_codigo, ''),
                 'articulo', x.articulo_codigo
               ) order by x.n)
          from (select l.*, row_number() over (order by l.linea) as n
                  from gw_pedido_proveedor_linea l
                 where l.oficina = p.oficina and l.numero = p.numero) x
          left join articulo a on a.codigo_interno = x.articulo_codigo), '[]'::jsonb))
    from gw_pedido_proveedor p
    left join proveedor pr on pr.codigo = p.proveedor_codigo
    where p.oficina = p_tienda and p.numero = p_numero
  ) else (
    select jsonb_set(e, '{lineas}', coalesce((
      select jsonb_agg(l || jsonb_build_object('n', i) order by i)
        from jsonb_array_elements(e->'lineas') with ordinality as t(l, i)), '[]'::jsonb))
    from (select public.fn_compras_pedido_excel_gw(p_tienda, p_numero) as e) q
  ) end
$$;
revoke all on function public.fn_correo_pedido_excel_gw(text, text, bigint) from public, anon;
grant execute on function public.fn_correo_pedido_excel_gw(text, text, bigint) to authenticated;

-- Textos de la ficha de E-milio en el hub.
update public.agente_funcion set actualizado_en = now(), texto =
  'Cojo los PDF, Excel y CSV de los proveedores y digo qué son: propuesta o confirmación de pedido, factura, albarán, tarifa de precios o plantilla de condiciones del proveedor.'
 where agente = 'correo_proveedores' and orden = 2;
update public.agente_funcion set actualizado_en = now(), texto =
  'Cruzo cada documento con su pedido, línea a línea, con IA, teniendo en cuenta también lo que dice el texto del correo (artículos que no van, sin stock, agotados o sustituidos y por qué): aviso de lo que falta, viene de menos o de más, o cambia de precio, por encima o por debajo, pasado el margen. En cada diferencia eliges: reclamar al proveedor, aceptar su propuesta o excluir la línea; y con tus decisiones exportas el pedido en la plantilla de Excel para subirlo a GeminisWin.'
 where agente = 'correo_proveedores' and orden = 4;
update public.agente_funcion set actualizado_en = now(), texto =
  'Preparo las facturas de los proveedores con su nombre ordenado («NOMBRE DEL PROVEEDOR FACTURA Nº PEDIDO Nº») y las copio a la carpeta de red «FACTURAS ORIGINALES del PROVEEDOR». De cada factura guardo sus líneas (precio de tarifa, descuentos y neto) para que el ERP aprenda el descuento real de cada proveedor y familia: con 3 facturas o más que coinciden, lo doy por bueno. Aparto las del Black Friday y la campaña escolar.'
 where agente = 'correo_proveedores' and orden = 6;
