-- «✔ He terminado el reparto» (Rober, 26/12/2026). El repartidor lo pulsa al volver a la oficina (13-14 h), no al fichar la
-- salida (16 h). Desde ese momento:
--   · no puede cambiar nada de ese reparto en la app (fn_app_rep_marcar lo rechaza), así la hoja de entrega en oficina
--     coincide siempre con lo marcado; la oficina puede reabrírselo (fn_reparto_hoja_reabrir);
--   · queda en la cola de impresión de la hoja de entrega en oficina (impreso_en vacío). La imprimirá un programa del PC
--     de la oficina (pendiente: se monta con el PC nuevo).
-- No deja terminar si le queda algún pedido suyo sin marcar.

create table if not exists public.reparto_hoja_oficina (
  tienda_terminal_codigo text not null,
  numero bigint not null,
  repartidor_codigo text not null,
  terminado_en timestamptz not null default now(),
  reabierto_en timestamptz,
  reabierto_por text,
  impreso_en timestamptz,
  impreso_equipo text,
  error text,
  primary key (tienda_terminal_codigo, numero, repartidor_codigo)
);
comment on table public.reparto_hoja_oficina is 'Repartidor que pulsó «He terminado el reparto»: bloquea sus cambios en la app y pone en cola la hoja de entrega en oficina.';
alter table public.reparto_hoja_oficina enable row level security;
drop policy if exists reparto_hoja_oficina_leer on public.reparto_hoja_oficina;
create policy reparto_hoja_oficina_leer on public.reparto_hoja_oficina for select to authenticated
  using ((select fn_puede('/repartos')) or (select fn_es_administrador()));
grant select on public.reparto_hoja_oficina to authenticated;
drop trigger if exists trg_auditoria_reparto_hoja_oficina on public.reparto_hoja_oficina;
create trigger trg_auditoria_reparto_hoja_oficina after insert or update or delete on public.reparto_hoja_oficina
  for each row execute function fn_auditoria_trigger();

-- Pedidos suyos que siguen sin marcar en ese reparto (los traspasados a otro no cuentan; en ruta compartida, los
-- asignados a otro tampoco).
create or replace function reparto_privado.sin_marcar(p_rep text, p_tienda text, p_numero bigint)
returns int language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select count(*)::int
    from reparto_linea l
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero
     and l.estado in ('pendiente', 'viene_anterior')
     and (l.asignado_a is null or l.asignado_a = p_rep)
     and not exists (select 1 from reparto_traspaso t
                      where t.tienda_terminal_codigo = l.tienda_terminal_codigo and t.numero = l.numero
                        and t.venta_tienda_codigo = l.venta_tienda_codigo and t.venta_numero = l.venta_numero
                        and t.estado = 'aceptado' and t.a_repartidor <> p_rep)
$$;
revoke all on function reparto_privado.sin_marcar(text, text, bigint) from public, anon, authenticated;

create or replace function reparto_privado.terminado(p_rep text, p_tienda text, p_numero bigint)
returns timestamptz language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select terminado_en from reparto_hoja_oficina
   where tienda_terminal_codigo = p_tienda and numero = p_numero and repartidor_codigo = p_rep and reabierto_en is null
$$;
revoke all on function reparto_privado.terminado(text, text, bigint) from public, anon, authenticated;

-- App: estado y botón.
create or replace function public.fn_app_rep_terminado(p_token uuid, p_tienda text, p_numero bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return jsonb_build_object('terminado_en', reparto_privado.terminado(v_rep, p_tienda, p_numero),
                            'sin_marcar', reparto_privado.sin_marcar(v_rep, p_tienda, p_numero));
end $$;
revoke all on function public.fn_app_rep_terminado(uuid, text, bigint) from public;
grant execute on function public.fn_app_rep_terminado(uuid, text, bigint) to anon, authenticated;

create or replace function public.fn_app_rep_terminar(p_token uuid, p_tienda text, p_numero bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); v_n int; v_en timestamptz;
begin
  if current_setting('erp.solo_ver', true) = '1' then
    raise exception 'Modo oficina: estás viendo la ruta como un repartidor. No se guarda nada.';
  end if;
  perform reparto_privado.reparto(v_rep, p_tienda, p_numero::integer);
  v_n := reparto_privado.sin_marcar(v_rep, p_tienda, p_numero);
  if v_n > 0 then
    raise exception 'Te % % sin marcar. Márcalos antes de terminar.', case when v_n = 1 then 'queda' else 'quedan' end,
      case when v_n = 1 then '1 pedido' else v_n || ' pedidos' end;
  end if;
  insert into reparto_hoja_oficina (tienda_terminal_codigo, numero, repartidor_codigo)
  values (p_tienda, p_numero, v_rep)
  on conflict (tienda_terminal_codigo, numero, repartidor_codigo) do update
     set terminado_en = now(), reabierto_en = null, reabierto_por = null, impreso_en = null, impreso_equipo = null, error = null
  returning terminado_en into v_en;
  return jsonb_build_object('ok', true, 'terminado_en', v_en);
end $$;
revoke all on function public.fn_app_rep_terminar(uuid, text, bigint) from public;
grant execute on function public.fn_app_rep_terminar(uuid, text, bigint) to anon, authenticated;

-- Oficina: reabrir para que el repartidor pueda corregir (la hoja se volverá a poner en cola al terminar otra vez).
create or replace function public.fn_reparto_hoja_reabrir(p_tienda text, p_numero bigint, p_repartidor text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  update reparto_hoja_oficina set reabierto_en = now(), reabierto_por = coalesce(fn_empleado_actual(), 'ERP')
   where tienda_terminal_codigo = p_tienda and numero = p_numero and repartidor_codigo = p_repartidor and reabierto_en is null;
  if not found then raise exception 'Ese repartidor no tiene terminado este reparto.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_reparto_hoja_reabrir(text, bigint, text) from public, anon;
grant execute on function public.fn_reparto_hoja_reabrir(text, bigint, text) to authenticated;

-- Bloqueo: después de terminar, el repartidor no cambia nada (la oficina en modo oficina sí).
do $$
declare
  v_def text := pg_get_functiondef('public.fn_app_rep_marcar'::regproc);
  v_ancla text := 'perform reparto_privado.linea_permiso(v_rep, p_tienda, p_numero, p_vt, p_vn);';
  v_nuevo text;
begin
  if v_def like '%reparto_privado.terminado(%' then return; end if;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception 'fn_app_rep_marcar: no encuentro una sola vez la comprobación de permiso; no se cambia nada.';
  end if;
  v_nuevo := replace(v_def, v_ancla, v_ancla || $b$
  if coalesce(current_setting('erp.oficina', true), '') <> '1' and reparto_privado.terminado(v_rep, p_tienda, p_numero) is not null then
    raise exception 'Ya has terminado este reparto: si tienes que cambiar algo, pide en la oficina que te lo abran.';
  end if;$b$);
  execute v_nuevo;
end $$;
