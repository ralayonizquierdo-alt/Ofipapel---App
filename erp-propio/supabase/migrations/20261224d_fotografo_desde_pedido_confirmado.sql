-- El Fotógrafo busca la foto de un artículo nuevo desde que el pedido está CONFIRMADO al proveedor y la línea está marcada
-- para la web, sin esperar a que el artículo exista ni a que se liquide (Rober, 22/12/2026). Motivo (Luis): la foto tiene
-- que estar en la carpeta de Imágenes antes de liquidar en GeminisWin; si no, el producto sube a la web sin imagen.
-- Lo demás sigue igual: los artículos con ficha, solo si están en la web; los de alta manual, siempre.
create or replace function public.fn_fotografo_le_toca(f foto_articulo_nuevo)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select (f.tipo = 'nuevo' and f.origen = 'manual')
      or (nullif(f.articulo_codigo, '') is not null and exists (
            select 1 from articulo a
              left join web_articulo w on w.articulo_codigo = a.codigo_interno
             where a.codigo_interno = f.articulo_codigo and a.fecha_baja is null
               and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
               and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))))
      or (f.tipo = 'nuevo' and f.origen = 'compra' and nullif(f.articulo_codigo, '') is null and exists (
            select 1 from pedido_proveedor_linea_sin_alta s
              join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
             where p.proveedor_codigo = f.proveedor_codigo and fn_ref_normal(s.referencia) = f.ref_normal
               and s.subir_web and p.estado in ('confirmado', 'recepcionado', 'liquidado')))
$function$;

-- Si el EAN o la marca del artículo nuevo se corrigen en el pedido, la ficha del Fotógrafo que aún no tiene foto los recoge.
create or replace function public.fn_fotografo_datos_del_pedido() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  update foto_articulo_nuevo f
     set ean = coalesce(case when new.ean ~ '^\d{12,14}$' and new.ean !~ '^84000' then new.ean end, f.ean),
         marca = coalesce(nullif(new.marca_codigo, ''), f.marca), actualizado_en = now()
    from pedido_proveedor p
   where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero
     and f.tipo = 'nuevo' and f.estado = 'sin_foto' and f.proveedor_codigo = p.proveedor_codigo
     and f.ref_normal = fn_ref_normal(new.referencia);
  return new;
end $$;
revoke all on function public.fn_fotografo_datos_del_pedido() from public, anon, authenticated;
drop trigger if exists trg_fotografo_datos_del_pedido on public.pedido_proveedor_linea_sin_alta;
create trigger trg_fotografo_datos_del_pedido after insert or update of ean, marca_codigo on public.pedido_proveedor_linea_sin_alta
  for each row execute function public.fn_fotografo_datos_del_pedido();
