-- Un administrador puede hacerlo todo por NEXA (Rober, 29/12/2026), con las confirmaciones de siempre.
-- · Contabilidad: deja de estar cerrada. Lo que cambia algo va en nivel 5 (solo administradores, con contraseña).
--   Los asientos se tocan por sus funciones (guardar, anular…), que mantienen el cuadre y la numeración; no por la tabla.
-- · Notas del equipo (coordinacion_notas): los administradores las pueden consultar.
-- Sigue cerrado para todos: borrar auditoría o VeriFactu (ley), dar la conformidad de otra persona, y leer claves.
delete from nexa_operacion where codigo = 'funcion:fn_contab_%' and bloqueada;
insert into nexa_operacion (codigo, descripcion, tipo, objeto, accion, nivel, bloqueada, notas)
select distinct 'funcion:' || p.proname, 'Contabilidad: ' || replace(substr(p.proname, 11), '_', ' '), 'funcion', p.proname, '*', 5, false, 'Solo administradores.'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'fn\_contab\_%' and p.provolatile = 'v' and has_function_privilege('authenticated', p.oid, 'execute')
on conflict (codigo) do nothing;
update nexa_operacion set bloqueada = false, nivel = 5, notas = 'Solo administradores.'
 where codigo in ('tabla:cuenta_contable', 'tabla:extracto_%', 'tabla:configuracion_contable%');
update nexa_operacion set notas = 'Los asientos se crean, cambian y anulan con las funciones fn_contab_* (búscalas con describir_funciones «contab»), no tocando la tabla.'
 where codigo in ('tabla:asiento', 'tabla:apunte');

create or replace function public.fn_notas_equipo(p_buscar text default null, p_limite integer default 20)
returns table(id bigint, fecha timestamptz, de text, para text, texto text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select n.id::bigint, n.creado_en, n.de, n.para, left(n.texto, 1500) from coordinacion_notas n
   where fn_es_administrador()
     and not exists (select 1 from regexp_split_to_table(btrim(coalesce(p_buscar, '')), '\s+') w where w <> '' and n.texto !~~* ('%' || w || '%'))
   order by n.id desc limit least(greatest(coalesce(p_limite, 20), 1), 50)
$$;
revoke all on function public.fn_notas_equipo(text, integer) from public, anon;
grant execute on function public.fn_notas_equipo(text, integer) to authenticated;
insert into nexa_operacion (codigo, descripcion, tipo, objeto, accion, nivel, bloqueada, notas)
values ('funcion:fn_notas_equipo', 'Notas del equipo: lo que hace y ha hecho cada agente y cada sesión', 'funcion', 'fn_notas_equipo', '*', 1, false,
        'Consulta: select * from fn_notas_equipo(''palabras'', 20). Solo administradores.')
on conflict (codigo) do update set descripcion = excluded.descripcion, notas = excluded.notas;
