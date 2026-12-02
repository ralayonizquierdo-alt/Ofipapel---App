-- Circuito NEXA → agentes (Rober, 2/12/2026: «hay que montar un circuito desde NEXA a Gemma, a Virgilio, a E-milio y al
-- Sr. Puente»).
--
-- Cómo queda cada uno (NEXA siempre con fn_agente_ordenar, nivel 2: propone y la persona dice «sí»):
--   · E-milio (correo_proveedores): ya conectado. pasar_ahora · releer {"documento": id} · pausar · reanudar. Lo hace al
--     momento (función correo-proveedores).
--   · Virgilio (vigilante): ya conectado. pasar_ahora · pausar · reanudar; además fn_vigilancia_pedir (avisos personales)
--     y fn_agente_funcion_activar (encender/apagar sus funciones).
--   · Gemma (geminis_pc, PC de Rober) y Sr. Puente (pc_monica, PC de Mónica): NUEVO. Son Cowork en un PC, sin servidor
--     propio: el encargo se apunta en agente_orden y un disparador lo copia como nota en coordinacion_notas (de 'nexa'),
--     que es lo que cada Cowork lee en sus pasadas. Al terminar, el Cowork llama a fn_agente_orden_entregar: la orden
--     queda hecha con su resultado (y las filas, si es un listado) y a quien lo pidió le sale una tarea en «Mis tareas
--     pendientes» con la respuesta. Tarda lo que tarde la siguiente pasada del Cowork (Gemma: 9:30, 11:30… L–V).
--     Órdenes:
--       Gemma:      listado {"que", "desde", "hasta"} · encargo {"texto"}
--       Sr. Puente: listado {"que", "desde", "hasta"} · contanet {"que"} · encargo {"texto"}
--     Las reglas de siempre siguen valiendo: GeminisWin solo se lee, nada de claves, nada de correos a terceros ni de
--     tareas programadas por una nota.

alter table public.coordinacion_notas drop constraint if exists coordinacion_notas_de_check;
alter table public.coordinacion_notas add constraint coordinacion_notas_de_check
  check (de = any (array['claude-code','cowork','gemma','sr-puente','rober','luis','nexa']));
alter table public.coordinacion_notas add column if not exists agente_orden_id bigint references public.agente_orden(id);

update public.agente set ordenes = array['listado', 'encargo'] where codigo = 'geminis_pc';
update public.agente set ordenes = array['listado', 'contanet', 'encargo'], permiso = coalesce(permiso, '/listados') where codigo = 'pc_monica';

-- «encargo» y «contanet» tienen que decir qué se pide.
do $$
declare d text := pg_get_functiondef('public.fn_agente_ordenar(text,text,jsonb)'::regprocedure);
begin
  if position('Para «encargo»' in d) = 0 then
    d := replace(d, '  insert into agente_orden (agente, orden, parametros, estado, resultado, hecha_en)',
      '  if p_orden = ''encargo'' and coalesce(btrim(p_parametros->>''texto''), '''') = '''' then' || chr(10)
      || '    raise exception ''Para «encargo» hace falta decir qué hay que hacer: {"texto": "…"}.'';' || chr(10)
      || '  end if;' || chr(10)
      || '  if p_orden = ''contanet'' and coalesce(btrim(p_parametros->>''que''), '''') = '''' then' || chr(10)
      || '    raise exception ''Para «contanet» hace falta decir qué dato de la contabilidad: {"que": "…"}.'';' || chr(10)
      || '  end if;' || chr(10)
      || '  insert into agente_orden (agente, orden, parametros, estado, resultado, hecha_en)');
    if position('Para «encargo»' in d) = 0 then raise exception 'No se pudo ampliar fn_agente_ordenar'; end if;
    execute d;
  end if;
end $$;

-- Nombre corto de un empleado, como en «Le toca a…» (Luis, Rober…): primera palabra de su nombre, igual que MisTareas.tsx.
create or replace function public.fn_empleado_nombre_corto(p_codigo text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select initcap(split_part(btrim(e.nombre), ' ', 1)) from empleado e where e.codigo = p_codigo
$$;

-- Disparador: un encargo nuevo para un Cowork se convierte en nota para él.
create or replace function public.fn_agente_orden_a_nota()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_para text; v_quien text;
begin
  v_para := case new.agente when 'geminis_pc' then 'gemma' when 'pc_monica' then 'sr-puente' end;
  if v_para is null or new.estado <> 'pendiente' then return new; end if;
  v_quien := coalesce(fn_empleado_nombre_corto(new.pedida_por), new.pedida_por, 'alguien');
  insert into coordinacion_notas (de, para, texto, agente_orden_id)
  values ('nexa', v_para, format(
    '[NEXA → %s] ENCARGO Nº %s, pedido por %s: «%s». Parámetros: %s.' || E'\n'
    || 'Hazlo con las reglas de siempre (GeminisWin solo se lee; nada de claves; no mandes correos a terceros ni crees tareas programadas). '
    || 'Al terminar, entrégalo con: select fn_agente_orden_entregar(%s, true, ''<respuesta corta para %s>'', <filas en jsonb o null>); '
    || 'si no se puede, con false y el motivo. Luego marca esta nota como leída. No hace falta contestar por nota.',
    case v_para when 'gemma' then 'Gemma' else 'Sr. Puente' end, new.id, v_quien, new.orden, new.parametros::text, new.id, v_quien),
    new.id);
  return new;
end $$;
drop trigger if exists trg_agente_orden_a_nota on public.agente_orden;
create trigger trg_agente_orden_a_nota after insert on public.agente_orden for each row execute function public.fn_agente_orden_a_nota();

-- Entrega del Cowork (lo llama desde su conexión a Supabase, no desde el navegador).
create or replace function public.fn_agente_orden_entregar(p_orden bigint, p_ok boolean, p_resultado text, p_datos jsonb default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare o agente_orden; v_quien text; v_nombre text;
begin
  select * into o from agente_orden where id = p_orden;
  if not found then raise exception 'No existe el encargo %.', p_orden; end if;
  if o.estado <> 'pendiente' then raise exception 'El encargo % ya estaba %.', p_orden, o.estado; end if;
  if p_datos is not null and pg_column_size(p_datos) > 2500000 then raise exception 'El resultado es demasiado grande (máx. ~2 MB): acota el periodo.'; end if;
  update agente_orden set estado = case when coalesce(p_ok, false) then 'hecha' else 'error' end, resultado = left(p_resultado, 1000),
                          resultado_datos = p_datos, hecha_en = now()
   where id = p_orden;
  insert into agente_actividad (agente, tarea, resumen, ok) values (o.agente, 'encargo_nexa', left(p_resultado, 300), coalesce(p_ok, false));
  update coordinacion_notas set leido_en = coalesce(leido_en, now()) where agente_orden_id = p_orden;
  select nombre into v_nombre from agente where codigo = o.agente;
  v_quien := fn_empleado_nombre_corto(o.pedida_por);
  if v_quien is not null then
    insert into incidencia (tipo, titulo, descripcion, prioridad, estado, reportado_por, asignado)
    values ('tarea',
            left(format('%s %s tu encargo nº %s', v_nombre, case when coalesce(p_ok, false) then 'ha terminado' else 'no ha podido hacer' end, p_orden), 200),
            format('Pediste: %s %s' || E'\n\n' || '%s' || E'\n\n' || '%s',
                   o.orden, o.parametros::text, coalesce(p_resultado, ''),
                   case when p_datos is not null then 'Los datos están en el encargo: pídeselos a NEXA («enséñame el encargo nº ' || p_orden || '»).' else '' end),
            'normal', 'abierta', v_nombre, v_quien);
  end if;
  return jsonb_build_object('ok', true, 'avisado', v_quien);
end $$;
revoke all on function public.fn_agente_orden_entregar(bigint, boolean, text, jsonb) from public, anon, authenticated;
revoke all on function public.fn_agente_orden_a_nota(), public.fn_empleado_nombre_corto(text) from public, anon;

-- NEXA: ver un encargo con su resultado (y las filas, si las hay). Lo ve quien lo pidió, un administrador o quien tenga
-- el permiso del agente.
create or replace function public.fn_agente_orden_ver(p_orden bigint)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('encargo', o.id, 'agente', a.nombre, 'orden', o.orden, 'parametros', o.parametros, 'estado', o.estado,
                            'resultado', o.resultado, 'datos', o.resultado_datos, 'pedido_por', fn_empleado_nombre_corto(o.pedida_por),
                            'pedido_en', o.pedida_en, 'hecho_en', o.hecha_en)
    from agente_orden o join agente a on a.codigo = o.agente
   where o.id = p_orden
     and (o.pedida_por = fn_empleado_actual() or fn_es_administrador() or (a.permiso is not null and fn_puede(a.permiso)))
$$;
revoke all on function public.fn_agente_orden_ver(bigint) from public, anon;
grant execute on function public.fn_agente_orden_ver(bigint) to authenticated;
insert into public.nexa_operacion (codigo, descripcion, tipo, objeto, accion, nivel, permiso, bloqueada, notas)
values ('funcion:fn_agente_orden_ver', 'Ver un encargo a un agente y su resultado', 'funcion', 'fn_agente_orden_ver', '*', 1, null, false,
        'Para enseñar lo que Gemma o el Sr. Puente han entregado (encargos listado/encargo/contanet).')
on conflict (codigo) do update set descripcion = excluded.descripcion, nivel = excluded.nivel, bloqueada = false, notas = excluded.notas;
