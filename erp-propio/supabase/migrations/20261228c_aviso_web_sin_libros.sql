-- Aviso «Artículos nuevos liquidados sin marcar para la web» (Rober, 28/12/2026): los libros no suben a la web.
-- Fuera las compras de AZETA (50587), DISMALIBRO (50581) y SANOMA (50582) y la familia de libros (1002…).
do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_web(bigint, text)'::regprocedure);
begin
  if v_def like '%50587%' then return; end if;
  execute replace(v_def, $a$when 'web_sin_marcar' then not coalesce(ar.web_publicado, false) and liq.art is not null$a$,
    $a$when 'web_sin_marcar' then not coalesce(ar.web_publicado, false) and liq.art is not null
                  and liq.prov not in ('50587', '50581', '50582') and coalesce(ar.familia_codigo, '') not like '1002%'$a$);
end $$;
