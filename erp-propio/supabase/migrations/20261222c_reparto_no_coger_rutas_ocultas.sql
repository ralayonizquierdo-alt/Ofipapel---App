-- Auditoría del 19/12/2026: una ruta sin repartidor se la quedaba quien la abriera con su tienda y número, aunque fuera
-- de dentro de un mes y la app no la enseñara. Ahora solo se puede coger lo que la app enseña, con la MISMA condición que
-- fn_app_rep_repartos: hasta mañana, o las que vienen de GeminisWin. Al repartidor no le cambia nada.
-- Se edita el texto de las funciones que están en marcha para no pisar ningún cambio posterior.
do $mig$
declare v_def text; v_nueva text;
  v_regla constant text := E'if r.fecha > fn_app_rep_hoy() + 1 and r.origen is distinct from ''geminiswin'' then\n      raise exception ''Esa ruta todavía no se puede coger.'';\n    end if;\n';
begin
  -- 1) Abrir una ruta sin repartidor.
  v_def := pg_get_functiondef('reparto_privado.reparto(text, text, integer)'::regprocedure);
  if v_def not like '%todavía no se puede coger%' then
    v_nueva := regexp_replace(v_def, '(if r\.repartidor_codigo is null then\s*\n)', E'\\1    ' || v_regla);
    if v_nueva = v_def then raise exception 'reparto_privado.reparto ha cambiado: revisar esta migración.'; end if;
    execute v_nueva;
  end if;

  -- 2) Cogerla por «compartir».
  v_def := pg_get_functiondef('public.fn_app_rep_compartir(uuid, text, bigint)'::regprocedure);
  if v_def not like '%todavía no se puede coger%' then
    v_nueva := regexp_replace(v_def, '(\n  if r\.repartidor_codigo is null or )',
                              E'\n  if r.repartidor_codigo is null then\n    ' || v_regla || E'  end if;\\1');
    if v_nueva = v_def then raise exception 'fn_app_rep_compartir ha cambiado: revisar esta migración.'; end if;
    execute v_nueva;
  end if;
end $mig$;
