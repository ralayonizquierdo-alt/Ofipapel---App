-- El Fotógrafo apuntaba «alta nueva para la web sin foto» y, si después alguien ponía la foto a mano en la carpeta de
-- Imágenes, la ficha seguía pidiendo foto para siempre (Rober, 23/12/2026: cartuchos LC-426XL). Ahora, en cuanto el artículo
-- tiene foto, las fichas que estaban esperando una se cierran solas como «ya tenía».
create or replace function public.fn_fotografo_articulo_ya_con_foto() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if nullif(trim(new.imagen_url), '') is not null then
    update foto_articulo_nuevo f
       set estado = 'ya_tenia', aviso = 'El artículo ya tiene foto (puesta a mano en la carpeta de Imágenes).', actualizado_en = now()
     where f.articulo_codigo = new.codigo_interno and f.tipo = 'sustituir' and f.foto_actual_url is null
       and f.foto_ruta is null and f.estado in ('sin_foto', 'revisar');
  end if;
  return new;
end $$;
revoke all on function public.fn_fotografo_articulo_ya_con_foto() from public, anon, authenticated;
drop trigger if exists trg_fotografo_articulo_ya_con_foto on public.articulo;
create trigger trg_fotografo_articulo_ya_con_foto after update of imagen_url on public.articulo
  for each row when (new.imagen_url is distinct from old.imagen_url) execute function public.fn_fotografo_articulo_ya_con_foto();

-- Las que ya estaban en ese caso.
update foto_articulo_nuevo f
   set estado = 'ya_tenia', aviso = 'El artículo ya tiene foto (puesta a mano en la carpeta de Imágenes).', actualizado_en = now()
  from articulo a
 where a.codigo_interno = f.articulo_codigo and f.tipo = 'sustituir' and f.foto_actual_url is null and f.foto_ruta is null
   and f.estado in ('sin_foto', 'revisar') and nullif(trim(a.imagen_url), '') is not null;
