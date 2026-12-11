-- Configuración del reparto automático desde Generar repartos → «⏰ Automático» (Rober, 7/12/2026: «muéstrame dónde
-- se configura»; la pantalla de Parámetros solo enseña los de su catálogo y reparto.auto no se veía en ningún sitio).
create or replace function public.fn_reparto_auto_config()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  return coalesce((select valor from parametro where clave = 'reparto.auto'), '{}'::jsonb)
         || jsonb_build_object('hecho_dia', (select valor #>> '{}' from parametro where clave = 'reparto.auto_hecho_dia'),
                               'siguiente_dia', reparto_privado.erp_siguiente_dia(),
                               'hoy', (now() at time zone 'Atlantic/Canary')::date);
end $function$;
revoke all on function public.fn_reparto_auto_config() from public, anon;
grant execute on function public.fn_reparto_auto_config() to authenticated;

create or replace function public.fn_reparto_auto_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v jsonb; x text; v_dias jsonb; v_correos jsonb; v_fest jsonb;
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if coalesce(p ->> 'hora', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Pon la hora del reparto automático (HH:MM).'; end if;
  if coalesce(p ->> 'hora_corte', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Pon la hora de corte de las ventas (HH:MM).'; end if;
  select coalesce(jsonb_agg(distinct (d #>> '{}')::int order by (d #>> '{}')::int), '[]'::jsonb) into v_dias
    from jsonb_array_elements(coalesce(p -> 'dias', '[]'::jsonb)) d where (d #>> '{}') ~ '^[1-7]$';
  if (coalesce((p ->> 'activo')::boolean, false)) and v_dias = '[]'::jsonb then raise exception 'Marca al menos un día.'; end if;
  v_correos := '[]'::jsonb;
  for x in select lower(btrim(e #>> '{}')) from jsonb_array_elements(coalesce(p -> 'correos', '[]'::jsonb)) e loop
    continue when x = '';
    if x !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'El correo «%» no es válido.', x; end if;
    if not v_correos ? x then v_correos := v_correos || to_jsonb(x); end if;
  end loop;
  if coalesce((p ->> 'activo')::boolean, false) and v_correos = '[]'::jsonb then raise exception 'Pon al menos un correo para el aviso.'; end if;
  select coalesce(jsonb_agg(distinct f order by f), '[]'::jsonb) into v_fest
    from (select (e #>> '{}')::date::text f from jsonb_array_elements(coalesce(p -> 'festivos', '[]'::jsonb)) e) s;
  v := coalesce((select valor from parametro where clave = 'reparto.auto'), '{}'::jsonb)
       || jsonb_build_object('activo', coalesce((p ->> 'activo')::boolean, false), 'hora', p ->> 'hora', 'hora_corte', p ->> 'hora_corte',
                             'dias', v_dias, 'correos', v_correos, 'festivos', v_fest);
  insert into parametro (clave, valor) values ('reparto.auto', v) on conflict (clave) do update set valor = excluded.valor;
  return v;
end $function$;
revoke all on function public.fn_reparto_auto_guardar(jsonb) from public, anon;
grant execute on function public.fn_reparto_auto_guardar(jsonb) to authenticated;
