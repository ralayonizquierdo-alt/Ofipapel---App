-- Aviso diario (Rober, 28/12/2026): «Listo para marcar» resaltado en amarillo, los avisos salen de lunes a viernes
-- (antes también el sábado) y el aviso de Luis lleva ya los dos apartados de la web, contando como nuevos desde el lunes 21/12 (Rober: «añade también la semana pasada»).
do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_web(bigint, text)'::regprocedure);
begin
  if v_def like '%#fff59d%' then return; end if;
  execute replace(v_def, $a$'<td style="color:#1b5e20">Listo para marcar</td>'$a$,
                         $a$'<td style="background:#fff59d;color:#1b5e20"><b>Listo para marcar</b></td>'$a$);
end $$;

do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_pasada()'::regprocedure);
begin
  if v_def like '%isodow from v_local) >= 6%' then return; end if;
  execute replace(v_def, 'if extract(isodow from v_local) = 7 then return 0; end if;', 'if extract(isodow from v_local) >= 6 then return 0; end if;');
end $$;

do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_poner(text, text, text[], text)'::regprocedure);
begin
  execute replace(v_def, '(de lunes a sábado)', '(de lunes a viernes)');
end $$;

update public.aviso_diario
   set secciones = secciones || array['web_sin_marcar', 'web_sin_compra'],
       web_desde = date '2026-12-21', actualizado_en = now()
 where id = 1 and not secciones && array['web_sin_marcar', 'web_sin_compra'];
