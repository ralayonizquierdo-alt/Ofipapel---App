-- El Fotógrafo no trabaja códigos padre (la foto va en cada hijo, por color) ni artículos sobre pedido (Rober, 20/12/2026).
-- Padre = hay otro artículo cuyo código empieza por el suyo + 3 cifras o más y cuya descripción es la suya + « (color)».
-- (pvp_es_padre_de_variantes NO sirve: también está marcado en los hijos.)
create or replace function fn_fotografo_no_lleva_foto(p_articulo text) returns boolean
language sql stable set search_path to 'public', 'pg_temp' as $$
  select exists (
    select 1 from articulo a where a.codigo_interno = p_articulo
       and (a.marca_codigo = 'SOBREPEDIDO'
         or exists (select 1 from articulo h
                     where h.codigo_interno like a.codigo_interno || '___%'
                       and h.descripcion like a.descripcion || ' (%')))
$$;

-- 1) Fuera de la cola los que estaban pendientes.
delete from foto_articulo_nuevo f
 where f.estado in ('sin_foto', 'revisar', 'descartada') and fn_fotografo_no_lleva_foto(f.articulo_codigo);

-- 2) Que no vuelvan a entrar, vengan de donde vengan.
create or replace function fn_fotografo_no_admite() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if new.articulo_codigo is not null and fn_fotografo_no_lleva_foto(new.articulo_codigo) then
    if tg_op = 'INSERT' then return null; end if;          -- no entra en la cola
    if new.estado in ('sin_foto', 'revisar') and old.articulo_codigo is distinct from new.articulo_codigo then
      new.estado := 'ya_tenia';                            -- se emparejó con un padre o sobrepedido: fuera de pendientes
      new.aviso := 'Código padre o artículo sobre pedido: no lleva foto.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists tr_fotografo_no_admite on foto_articulo_nuevo;
create trigger tr_fotografo_no_admite before insert or update of articulo_codigo on foto_articulo_nuevo
  for each row execute function fn_fotografo_no_admite();
