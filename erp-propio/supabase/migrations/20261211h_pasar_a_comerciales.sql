-- Comerciales (Rober, 11/12/2026): «Siempre lo que tenga ruta 12 va a comerciales» y «¿cómo paso una venta de una ruta
-- a comerciales?».
--  1. Las ventas de ruta de comerciales (parametro reparto.rutas_comercial, por defecto ["12"]) nunca se proponen para un
--     reparto del ERP, tampoco como «viene de antes».
--  2. Cualquier venta de un reparto se puede pasar a comerciales desde «Cambiar de ruta» (destino «🧑‍💼 Comerciales»):
--     se quita del reparto (anulada, no vuelve a proponerse) y queda apuntada en reparto_venta_comercial, que la hace salir
--     en la lista «Comerciales» aunque en GeminisWin tenga otra ruta.
create table if not exists reparto_venta_comercial (
  venta_tienda_codigo text not null,
  venta_numero bigint not null,
  pasado_por text,
  pasado_en timestamptz not null default now(),
  motivo text,
  primary key (venta_tienda_codigo, venta_numero)
);
alter table reparto_venta_comercial enable row level security;
drop policy if exists reparto_venta_comercial_ver on reparto_venta_comercial;
create policy reparto_venta_comercial_ver on reparto_venta_comercial for select to authenticated using (fn_puede('/repartos'));
drop trigger if exists trg_auditoria_reparto_venta_comercial on reparto_venta_comercial;
create trigger trg_auditoria_reparto_venta_comercial after insert or update or delete on reparto_venta_comercial
  for each row execute function fn_auditoria_trigger();

create or replace function reparto_privado.pasar_a_comerciales(p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_motivo text, p_quien text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare l reparto_linea; v_motivo text := nullif(trim(left(p_motivo, 500)), '');
begin
  if v_motivo is null then raise exception 'Escribe el motivo.'; end if;
  select * into l from reparto_linea
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn for update;
  if not found then raise exception 'Ese pedido no está en el reparto.'; end if;
  if l.estado in ('liquidado', 'anulado') then raise exception 'Ese pedido ya está %: no se puede pasar a comerciales.', l.estado; end if;
  if l.estado = 'entregado' and l.incidencia is null then raise exception 'Ese pedido ya está entregado.'; end if;
  update reparto_linea
     set estado = 'anulado', quitado_en = now(), quitado_por = p_quien, actualizado_en = now(),
         estado_observaciones = 'Pasado a Comerciales: ' || v_motivo || coalesce(' (antes: ' || nullif(trim(l.estado_observaciones), '') || ')', '')
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  insert into reparto_venta_comercial (venta_tienda_codigo, venta_numero, pasado_por, motivo)
  values (p_vt, p_vn, p_quien, v_motivo)
  on conflict (venta_tienda_codigo, venta_numero) do update set pasado_por = excluded.pasado_por, pasado_en = now(), motivo = excluded.motivo;
  return jsonb_build_object('ok', true, 'comerciales', true);
end $$;
revoke all on function reparto_privado.pasar_a_comerciales(text, bigint, text, bigint, text, text) from public, anon, authenticated;

-- «Cambiar de ruta» con destino COMERCIALES (p_dest_tienda = 'COMERCIALES').
create or replace function public.fn_reparto_cambiar_ruta(p_tienda text, p_numero integer, p_vt text, p_vn integer, p_dest_tienda text, p_dest_numero integer, p_motivo text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not fn_puede('/repartos') then raise exception 'Sin permiso de Repartos.' using errcode = '42501'; end if;
  if p_dest_tienda = 'COMERCIALES' then
    return reparto_privado.pasar_a_comerciales(p_tienda, p_numero, p_vt, p_vn, p_motivo, coalesce(fn_empleado_actual(), 'ERP'));
  end if;
  return reparto_privado.mover_linea(p_tienda, p_numero, p_vt, p_vn, p_dest_tienda, p_dest_numero, p_motivo, coalesce(fn_empleado_actual(), 'ERP'));
end $$;

do $$
declare d text;
begin
  -- Lista «Comerciales»: también las pasadas a mano.
  d := pg_get_functiondef('public.fn_reparto_ventas_comerciales()'::regprocedure);
  if position('reparto_venta_comercial' in d) = 0 then
    d := replace(d, 'where v_rutas ? k.ruta',
      'where (v_rutas ? k.ruta or exists (select 1 from reparto_venta_comercial vc where vc.venta_tienda_codigo = g.venta_tienda_codigo and vc.venta_numero = g.venta_numero))');
    if position('reparto_venta_comercial' in d) = 0 then raise exception 'fn_reparto_ventas_comerciales: no encuentro dónde parchear'; end if;
    execute d;
  end if;

  -- Candidatas de reparto: nunca las de comerciales.
  d := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
  if position('rutas_com' in d) = 0 then
    d := replace(d, '''{}''::jsonb) agrupa)',
      '''{}''::jsonb) agrupa,
           coalesce((select valor from parametro where clave = ''reparto.rutas_comercial''), ''["12"]''::jsonb) rutas_com)');
    d := replace(d, 'where k.ruta is not null',
      'where k.ruta is not null
     and not (par.rutas_com ? k.ruta)
     and not exists (select 1 from reparto_venta_comercial vc where vc.venta_tienda_codigo = g.venta_tienda_codigo and vc.venta_numero = g.venta_numero)');
    if position('par.rutas_com ? k.ruta' in d) = 0 or position(') rutas_com)' in d) = 0 then
      raise exception 'erp_candidatas: no encuentro dónde parchear';
    end if;
    execute d;
  end if;
end $$;
