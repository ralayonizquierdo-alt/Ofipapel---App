-- «El cliente no lo quiere» (Rober, 28/11/2026). La factura 1104110 se marcó «no entregado · otro · Anular pedido, no lo
-- quiere» y pasó sola al reparto del lunes. Ahora:
--   · el repartidor tiene el motivo «El cliente no lo quiere»: SOLO informa, la línea queda «no entregado» (NO nula:
--     «el único que marca la venta como nula debo ser yo y no el repartidor»);
--   · esa venta NO pasa sola al reparto siguiente (reparto_privado.erp_candidatas);
--   · sale en las incidencias de su ruta como «El cliente no la quiere · pendiente de decidir», y en Control de repartos
--     se decide: «⊘ Nulo» (fn_reparto_linea_nulo, como siempre) o «↻ Volver a repartir» (fn_reparto_no_quiere_reenviar),
--     que la deja entrar en el reparto siguiente como cualquier no entregada.

alter table public.reparto_linea add column if not exists reenviar_en timestamptz;
alter table public.reparto_linea add column if not exists reenviar_por text;
comment on column public.reparto_linea.reenviar_en is 'No entregada porque «el cliente no lo quiere»: la oficina decidió volver a repartirla (si no, no pasa al reparto siguiente).';

-- 1) App del repartidor: el motivo nuevo.
do $$
declare
  v_def text := pg_get_functiondef('public.fn_app_rep_marcar'::regproc);
  v_nuevo text;
begin
  if v_def like '%no_lo_quiere%' then
    return;
  end if;
  v_nuevo := replace(v_def,
    $a$p_detalle not in ('no_contesta', 'direccion', 'ausente', 'cerrado', 'sin_tiempo', 'otro')$a$,
    $b$p_detalle not in ('no_contesta', 'direccion', 'ausente', 'cerrado', 'sin_tiempo', 'no_lo_quiere', 'otro')$b$);
  v_nuevo := replace(v_nuevo,
    $a$when 'ausente' then 'cliente ausente' when 'cerrado' then 'cerrado' else 'otro' end$a$,
    $b$when 'ausente' then 'cliente ausente' when 'cerrado' then 'cerrado' when 'no_lo_quiere' then 'el cliente no lo quiere' else 'otro' end$b$);
  if v_nuevo = v_def or v_nuevo not like '%''no_lo_quiere'', ''otro''%' or v_nuevo not like '%el cliente no lo quiere%' then
    raise exception 'fn_app_rep_marcar: no encuentro los motivos de «no entregado»; no se cambia nada.';
  end if;
  execute v_nuevo;
end $$;

-- 2) No pasa sola al reparto siguiente mientras la oficina no decida.
do $$
declare
  v_def text := pg_get_functiondef('reparto_privado.erp_candidatas'::regproc);
  v_ancla text := $a$and n.nulo_en is not null)$a$;
  v_nuevo text;
begin
  if v_def like '%no_lo_quiere%' then
    return;
  end if;
  v_nuevo := replace(v_def, v_ancla, v_ancla || $b$
     and not exists (select 1 from reparto_linea q where q.venta_tienda_codigo = g.venta_tienda_codigo and q.venta_numero = g.venta_numero
                        and q.estado = 'no_entregado' and q.motivo_no_entrega = 'no_lo_quiere' and q.reenviar_en is null)$b$);
  if v_nuevo = v_def then
    raise exception 'reparto_privado.erp_candidatas: no encuentro dónde excluir los nulos; no se cambia nada.';
  end if;
  execute v_nuevo;
end $$;

-- 3) En las incidencias: pendientes de decidir.
create or replace function reparto_privado.no_quiere_pendientes()
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'no_quiere', true, 'vt', l.venta_tienda_codigo, 'vn', l.venta_numero, 'rt', l.tienda_terminal_codigo, 'rn', l.numero,
             'ruta', r.ruta_codigo, 'ruta_nombre', coalesce(rr.descripcion, r.ruta_codigo), 'fecha', r.fecha,
             'repartidor', coalesce(nullif(rp.nombre_corto, ''), rp.nombre),
             'cliente', coalesce(nullif(g.nombre_cliente, ''), nullif(v.nombre_cliente, ''), l.contacto, 'Sin nombre'),
             'factura', case when r.origen = 'geminiswin' then to_jsonb(g.factura_numero) else to_jsonb(v.factura_numero) end,
             'total', coalesce(g.total, v.total), 'pendiente', 0,
             'contado', g.forma_pago = 1, 'forma_pago', g.forma_pago_texto,
             'no_cobro', null, 'medio', null, 'incidencia', null, 'nota', coalesce(l.estado_observaciones, 'El cliente no lo quiere'),
             'hora', to_char(coalesce(l.intento2_en, l.intento1_en) at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'))
           order by r.fecha, l.venta_numero)
      from reparto r
      join reparto_linea l on l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero
      left join ruta_reparto rr on rr.codigo = r.ruta_codigo
      left join repartidor rp on rp.codigo = coalesce(l.marcado_por, r.repartidor_codigo)
      left join venta v on r.origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
      left join reparto_gw_venta g on r.origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
     where l.estado = 'no_entregado' and l.motivo_no_entrega = 'no_lo_quiere' and l.reenviar_en is null and l.nulo_en is null
       and not r.oculto), '[]'::jsonb)
$$;
revoke all on function reparto_privado.no_quiere_pendientes() from public, anon, authenticated;

create or replace function public.fn_reparto_control_por_cobrar()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  return reparto_privado.por_cobrar(true, false) || reparto_privado.abonos_sin_validar() || reparto_privado.nulos_sin_validar()
      || reparto_privado.no_quiere_pendientes();
end $$;

-- 4) «↻ Volver a repartir»: entra en el reparto siguiente como cualquier no entregada.
create or replace function public.fn_reparto_no_quiere_reenviar(p_tienda text, p_numero bigint, p_vt text, p_vn bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  update reparto_linea set reenviar_en = now(), reenviar_por = coalesce(fn_empleado_actual(), 'ERP'), actualizado_en = now()
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn
     and estado = 'no_entregado' and motivo_no_entrega = 'no_lo_quiere' and nulo_en is null;
  if not found then raise exception 'Ese pedido ya no está pendiente de decidir.'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_reparto_no_quiere_reenviar(text, bigint, text, bigint) from public, anon;
grant execute on function public.fn_reparto_no_quiere_reenviar(text, bigint, text, bigint) to authenticated;
