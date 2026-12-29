-- El canon digital no es una línea: va en la casilla «Canon» de la línea de su artículo (Rober, 29/12/2026, factura
-- de un ordenador con «CANON DIGITAL - L.P.I.» en una línea aparte, que entró como artículo nuevo).
-- 1) El artículo nuevo del pedido (sin dar de alta) puede llevar canon, como una línea normal.
alter table public.pedido_proveedor_linea_sin_alta add column if not exists canon numeric not null default 0;
comment on column public.pedido_proveedor_linea_sin_alta.canon is 'Canon por unidad (canon digital, LPI…), como pedido_proveedor_linea.canon. Lleva IGIC.';

-- 2) Importar pedido: cada línea puede traer su canon y su IGIC (los pone la pantalla al leer el documento).
do $$
declare s text; v text; n text;
begin
  s := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'fn_compras_importar_pedido'));
  if position('l.canon' in s) > 0 then return; end if;
  v := 'nullif(btrim(l.descripcion), '''') descripcion, l.cantidad, l.precio, coalesce(l.descuento, 0) descuento, x.n';
  n := 'nullif(btrim(l.descripcion), '''') descripcion, l.cantidad, l.precio, coalesce(l.descuento, 0) descuento, l.canon, l.igic, x.n';
  if position(v in s) = 0 then raise exception 'importar: no encuentro (1)'; end if; s := replace(s, v, n);
  v := 'l(ref text, ean text, descripcion text, cantidad numeric, precio numeric, descuento numeric)';
  n := 'l(ref text, ean text, descripcion text, cantidad numeric, precio numeric, descuento numeric, canon numeric, igic numeric)';
  if position(v in s) = 0 then raise exception 'importar: no encuentro (2)'; end if; s := replace(s, v, n);
  v := E'cantidad, precio, descuento_pct)\n        values (p_tienda, v_numero, v_s, upper(r.ref), r.ean, left(upper(r.descripcion), 60), r.descripcion, r.cantidad, r.precio, r.descuento);';
  n := E'cantidad, precio, descuento_pct, canon, igic_pct)\n        values (p_tienda, v_numero, v_s, upper(r.ref), r.ean, left(upper(r.descripcion), 60), r.descripcion, r.cantidad, r.precio, r.descuento, coalesce(r.canon, 0), r.igic);';
  if position(v in s) = 0 then raise exception 'importar: no encuentro (3)'; end if; s := replace(s, v, n);
  v := 'v_canon_u := case when coalesce(v_prov.no_aplica_impuesto2, false) then 0 else coalesce(a.impuesto2_pct, 0) end;';
  n := 'v_canon_u := coalesce(nullif(r.canon, 0), case when coalesce(v_prov.no_aplica_impuesto2, false) then 0 else coalesce(a.impuesto2_pct, 0) end);';
  if position(v in s) = 0 then raise exception 'importar: no encuentro (4)'; end if; s := replace(s, v, n);
  execute s;
end $$;
