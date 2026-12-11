-- Rober (09/12/2026): los artículos ya dados de alta NO se marcan/desmarcan desde el pedido (se cambia a mano en
-- GeminisWin); en el pedido solo se indica si están en la web. Se quita lo de 20261220r, que no llegó a usarse.
drop trigger if exists trg_articulo_web_peticion_cumplida on public.articulo;
drop function if exists public.fn_articulo_web_peticion_cumplida();
drop function if exists public.fn_articulo_web_pedir(text, boolean, text, bigint);
drop table if exists public.articulo_web_peticion;
notify pgrst, 'reload schema';
