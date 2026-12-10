-- Quitar una venta de la propuesta de «Generar repartos» (Rober, 10/12/2026): p. ej. el cliente se la lleva o no va
-- en reparto. Queda apuntada y no vuelve a proponerse (tampoco en el reparto automático). Se puede recuperar.

create table if not exists public.reparto_venta_descartada (
  venta_tienda_codigo text not null,
  venta_numero bigint not null,
  motivo text,
  quitado_por text,
  quitado_en timestamptz not null default now(),
  primary key (venta_tienda_codigo, venta_numero)
);
alter table public.reparto_venta_descartada enable row level security;
drop policy if exists autenticados_leen_reparto_venta_descartada on public.reparto_venta_descartada;
create policy autenticados_leen_reparto_venta_descartada on public.reparto_venta_descartada for select to authenticated using (true);
drop trigger if exists trg_auditoria_reparto_venta_descartada on public.reparto_venta_descartada;
create trigger trg_auditoria_reparto_venta_descartada after insert or update or delete on public.reparto_venta_descartada for each row execute function fn_auditoria_trigger();

create or replace function public.fn_reparto_erp_descartar(p_vt text, p_vn bigint, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/repartos') then raise exception 'No tienes permiso de Repartos.' using errcode = '42501'; end if;
  insert into reparto_venta_descartada (venta_tienda_codigo, venta_numero, motivo, quitado_por)
  values (p_vt, p_vn, nullif(btrim(p_motivo), ''), coalesce((select coalesce(nullif(nombre_corto, ''), nombre) from empleado where auth_user_id = auth.uid() limit 1), current_user))
  on conflict (venta_tienda_codigo, venta_numero) do update set motivo = excluded.motivo, quitado_por = excluded.quitado_por, quitado_en = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.fn_reparto_erp_recuperar(p_vt text, p_vn bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/repartos') then raise exception 'No tienes permiso de Repartos.' using errcode = '42501'; end if;
  delete from reparto_venta_descartada where venta_tienda_codigo = p_vt and venta_numero = p_vn;
  return jsonb_build_object('ok', true);
end $$;

-- Últimas quitadas (30 días), con el cliente y el documento, para poder recuperarlas.
create or replace function public.fn_reparto_erp_descartadas() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/repartos') then raise exception 'No tienes permiso de Repartos.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('vt', d.venta_tienda_codigo, 'vn', d.venta_numero, 'motivo', d.motivo, 'quien', d.quitado_por,
                                        'en', d.quitado_en, 'cliente', g.nombre_cliente, 'factura', g.factura_numero, 'total', g.total, 'fecha', g.fecha)
                     order by d.quitado_en desc)
      from reparto_venta_descartada d
      left join reparto_gw_venta g on g.venta_tienda_codigo = d.venta_tienda_codigo and g.venta_numero = d.venta_numero
     where d.quitado_en > now() - interval '30 days'), '[]'::jsonb);
end $$;
grant execute on function public.fn_reparto_erp_descartar(text, bigint, text), public.fn_reparto_erp_recuperar(text, bigint), public.fn_reparto_erp_descartadas() to authenticated;

-- Las quitadas no se proponen.
do $$
declare d text;
begin
  d := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
  if position('reparto_venta_descartada' in d) = 0 then
    d := replace(d, '     and not exists (select 1 from reparto_linea qd where',
                 '     and not exists (select 1 from reparto_venta_descartada dsc where dsc.venta_tienda_codigo = g.venta_tienda_codigo and dsc.venta_numero = g.venta_numero)' || E'\n' ||
                 '     and not exists (select 1 from reparto_linea qd where');
    if position('reparto_venta_descartada' in d) = 0 then raise exception 'erp_candidatas: no se encontró dónde filtrar'; end if;
    execute d;
  end if;
end $$;
