-- «Cambiar estado → Quitar del reparto» en Control de Repartos (Rober, 6/12/2026): la venta sale de la ruta (y de la app
-- del repartidor) y no vuelve a proponerse en los repartos siguientes. Vale aunque el repartidor ya la hubiera marcado.
alter table public.reparto_linea add column if not exists quitado_en timestamptz, add column if not exists quitado_por text;

create or replace function public.fn_reparto_control_quitar(p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_motivo text, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l reparto_linea; v_nota text := nullif(trim(left(p_nota, 500)), '');
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if p_motivo is null or p_motivo not in ('sin_reparto', 'recoge', 'otro') then raise exception 'Elige el motivo.'; end if;
  if p_motivo = 'otro' and v_nota is null then raise exception 'Explica por qué se quita.'; end if;
  select * into l from reparto_linea
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn for update;
  if not found then raise exception 'Ese pedido no está en el reparto.'; end if;
  if l.estado in ('liquidado', 'anulado') then raise exception 'Ese pedido ya está %: no se puede quitar.', l.estado; end if;
  update reparto_linea
     set estado = 'anulado', quitado_en = now(), quitado_por = coalesce(fn_empleado_actual(), auth.uid()::text), actualizado_en = now(),
         estado_observaciones = 'Quitado del reparto desde oficina: '
           || case p_motivo when 'sin_reparto' then 'ya no lleva reparto' when 'recoge' then 'lo recoge el cliente' else 'otro' end
           || coalesce(' · ' || v_nota, '')
           || coalesce(' (antes: ' || nullif(trim(l.estado_observaciones), '') || ')', '')
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.fn_reparto_control_quitar(text, bigint, text, bigint, text, text) from public, anon;
grant execute on function public.fn_reparto_control_quitar(text, bigint, text, bigint, text, text) to authenticated;

-- Lo quitado no vuelve a la propuesta.
do $$
declare d text := pg_get_functiondef('reparto_privado.erp_candidatas'::regproc);
  a text := $a$and n.nulo_en is not null)$a$;
begin
  if position('quitado_en' in d) = 0 then
    if position(a in d) = 0 then raise exception 'erp_candidatas: no encuentro dónde añadir lo quitado'; end if;
    d := replace(d, a, a || $b$
     and not exists (select 1 from reparto_linea qd where qd.venta_tienda_codigo = g.venta_tienda_codigo and qd.venta_numero = g.venta_numero and qd.quitado_en is not null)$b$);
    execute d;
  end if;
end $$;
