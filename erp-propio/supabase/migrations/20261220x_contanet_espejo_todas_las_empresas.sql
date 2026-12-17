-- Espejo de ContaNet, segunda fase (17/12/2026): todos los años, no solo 2026.
--
-- En ContaNet cada año es una empresa (22 = 2026, 21 = 2025…). espejo_contanet.py ahora manda todas las que haya en la
-- carpeta, pero solo las que han cambiado desde su última carga buena: para saberlo pide { cn: { estado: true } } y
-- recibe empresa → fecha del fichero de esa carga. Las cargas ya iban por empresa (fn_cn_ingesta sustituye solo la de la
-- misma empresa, y el volcado al ERP y los controles leen solo la 22), así que no cambia nada más.
--
-- Como 2026 puede no cambiar un domingo, la pasada deja «comprobada_en» en la carga vigente de cada empresa, y el
-- estado del puente (fn_virgilio_estado_extra) mira la empresa 22 y esa marca, en vez de la última carga de cualquier
-- empresa (que ahora puede ser un año viejo). Un año viejo que falla y no se ha vuelto a cargar bien sale como error.
--
-- Las dos funciones se modifican sobre su definición actual (replace con comprobación), para no copiar 200 líneas.

alter table public.cn_carga add column if not exists comprobada_en timestamptz;

do $mig$
declare d text; nuevo text;
begin
  -- 1) fn_cn_ingesta: petición «estado».
  d := pg_get_functiondef('public.fn_cn_ingesta(jsonb, text)'::regprocedure);
  if position('''estado''' in d) = 0 then
    nuevo := replace(d, E'begin\n  if p ? ''inicio'' then', E'begin\n'
      || E'  -- Qué tiene ya el ERP: empresa → fecha del fichero de su carga vigente (el PC no remanda los años sin cambios).\n'
      || E'  if p ? ''estado'' then\n'
      || E'    update cn_carga set comprobada_en = now() where estado = ''completa'';\n'
      || E'    return jsonb_build_object(''ok'', true, ''empresas'',\n'
      || E'      coalesce((select jsonb_object_agg(empresa, fichero_modificado) from cn_carga where estado = ''completa''), ''{}''::jsonb));\n'
      || E'  end if;\n\n  if p ? ''inicio'' then');
    if nuevo = d then raise exception 'fn_cn_ingesta no tiene el texto esperado'; end if;
    execute nuevo;
  end if;

  -- 2) Estado del puente de contabilidad: la empresa 22 y su última comprobación; error si un año falló y no se rehízo.
  d := pg_get_functiondef('public.fn_virgilio_estado_extra(text)'::regprocedure);
  if position('comprobada_en' in d) = 0 then
    nuevo := replace(d,
      E'  select * into c from cn_carga order by id desc limit 1;\n  if found then\n'
      || E'    v_ok := c.estado = ''completa'' and coalesce((c.volcado->>''ok'')::boolean, true) and c.error is null;\n'
      || E'    t := coalesce(c.terminada_en, c.empezada_en);',
      E'  select * into c from cn_carga where empresa = ''22'' order by id desc limit 1;\n  if found then\n'
      || E'    v_ok := c.estado = ''completa'' and coalesce((c.volcado->>''ok'')::boolean, true) and c.error is null\n'
      || E'        and not exists (select 1 from cn_carga x where x.estado = ''fallida'' and x.empezada_en > now() - interval ''26 hours''\n'
      || E'                          and not exists (select 1 from cn_carga y where y.empresa = x.empresa and y.estado = ''completa'' and y.id > x.id));\n'
      || E'    t := greatest(coalesce(c.terminada_en, c.empezada_en), c.comprobada_en);');
    if nuevo = d then raise exception 'fn_virgilio_estado_extra no tiene el texto esperado'; end if;
    nuevo := replace(nuevo,
      E'|| coalesce(to_char(coalesce(c.terminada_en, c.empezada_en) at time zone ''Atlantic/Canary'', ''DD/MM HH24:MI''), ''—''));',
      E'|| coalesce(to_char(t at time zone ''Atlantic/Canary'', ''DD/MM HH24:MI''), ''—''));');
    execute nuevo;
  end if;
end $mig$;
