-- 1) Las facturas de >120 líneas daban «statement timeout» (8 s): el emparejado de cada línea recorría articulo_proveedor
--    entero (ltrim(btrim(codigo_compra),'0') sin índice). Índice de expresión + más tiempo para fn_factura_ingesta.
-- 2) Cabero/Finocam (0561x) factura el código de 9 cifras con el año al final (780260027) y GeminisWin guarda el de 7
--    (7802600) o el del año (780260026). Si no hay coincidencia exacta, se prueba el modelo (7 primeras cifras): el artículo
--    comprado más recientemente con ese código o con otro año.
create index if not exists articulo_proveedor_codigo_compra_sin_ceros_idx
  on public.articulo_proveedor ((ltrim(btrim(codigo_compra), '0')));
alter function public.fn_factura_ingesta(text, text, date, numeric, jsonb) set statement_timeout to '120s';

create or replace function public.fn_compra_factura_linea_articulo()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_ref text := nullif(ltrim(btrim(coalesce(new.referencia, '')), '0'), '');
begin
  if new.articulo_codigo is not null or v_ref is null then
    return new;
  end if;
  select ap.articulo_codigo into new.articulo_codigo
    from articulo_proveedor ap
   where ltrim(btrim(ap.codigo_compra), '0') = v_ref
     and (ap.proveedor_codigo = new.proveedor_codigo
          or left(ap.proveedor_codigo, 4) = left(new.proveedor_codigo, 4))
   order by (ap.proveedor_codigo = new.proveedor_codigo) desc, ap.ultima_compra_fecha desc nulls last
   limit 1;
  if new.articulo_codigo is null and left(new.proveedor_codigo, 4) = '0561' and v_ref ~ '^\d{9}$' then
    select ap.articulo_codigo into new.articulo_codigo
      from articulo_proveedor ap
     where ap.proveedor_codigo in ('05610', '05612')
       and (ltrim(btrim(ap.codigo_compra), '0') = left(v_ref, 7)
            or (ltrim(btrim(ap.codigo_compra), '0') ~ '^\d{9}$' and left(ltrim(btrim(ap.codigo_compra), '0'), 7) = left(v_ref, 7)))
     order by ap.ultima_compra_fecha desc nulls last
     limit 1;
  end if;
  return new;
end $function$;

-- El trigger es solo BEFORE INSERT: las facturas de Cabero ya cargadas se reemparejan reenviándolas (fn_factura_ingesta borra y reinserta).
