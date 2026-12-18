-- El código de barras (EAN) de un artículo nuevo sale, lo primero, de la tarifa del proveedor (Rober, 18/12/2026).
-- Hasta ahora, si el pedido venía de un PDF sin EAN, la línea se quedaba sin él aunque la tarifa lo tuviera
-- (pedido 43 de Apli: sus 8 artículos nuevos sin EAN, y los 8 estaban en la tarifa).
-- Si no hay tarifa o no lo trae, se queda vacío y sigue el circuito habitual del Fotógrafo.

create or replace function public.fn_ean_de_tarifa(p_proveedor text, p_referencia text)
returns text
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $fn$
  select l.ean
    from compra_tarifa_linea l
    join compra_tarifa c on c.id = l.tarifa_id
   where c.proveedor_codigo = p_proveedor
     and coalesce(p_referencia, '') <> ''
     and upper(regexp_replace(l.referencia, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p_referencia, '[^A-Za-z0-9]', '', 'g'))
     and l.ean ~ '^\d{8}$|^\d{12,14}$'
   order by c.activa desc nulls last, c.id desc
   limit 1
$fn$;
revoke all on function public.fn_ean_de_tarifa(text, text) from public, anon;

-- Líneas sin alta de un pedido a proveedor.
create or replace function public.fn_linea_sin_alta_ean_tarifa()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
begin
  if coalesce(new.ean, '') = '' then
    new.ean := coalesce(fn_ean_de_tarifa(
      (select p.proveedor_codigo from pedido_proveedor p where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero),
      new.referencia), new.ean);
  end if;
  return new;
end $fn$;
drop trigger if exists trg_linea_sin_alta_ean_tarifa on pedido_proveedor_linea_sin_alta;
create trigger trg_linea_sin_alta_ean_tarifa before insert or update of referencia, ean on pedido_proveedor_linea_sin_alta
  for each row execute function fn_linea_sin_alta_ean_tarifa();

-- Artículos nuevos del Fotógrafo.
create or replace function public.fn_foto_nuevo_ean_tarifa()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $fn$
begin
  if new.tipo = 'nuevo' and coalesce(new.ean, '') = '' then
    new.ean := coalesce(fn_ean_de_tarifa(new.proveedor_codigo, new.referencia), new.ean);
  end if;
  return new;
end $fn$;
drop trigger if exists trg_foto_nuevo_ean_tarifa on foto_articulo_nuevo;
create trigger trg_foto_nuevo_ean_tarifa before insert or update of referencia, ean on foto_articulo_nuevo
  for each row execute function fn_foto_nuevo_ean_tarifa();

-- Lo que ya había sin EAN y sí está en la tarifa.
update pedido_proveedor_linea_sin_alta set ean = ean where coalesce(ean, '') = '';
update foto_articulo_nuevo set ean = ean where tipo = 'nuevo' and coalesce(ean, '') = '';
