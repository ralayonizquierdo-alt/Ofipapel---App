-- «Validar» en la lista de ventas de comerciales (Rober, 7/12/2026): cuando el comercial ha entregado la mercancía,
-- la oficina la valida y sale de la lista. Lo valida la oficina, no el comercial.
create table if not exists public.reparto_comercial_validacion (
  venta_tienda_codigo text not null,
  venta_numero bigint not null,
  validado_en timestamptz not null default now(),
  validado_por text,
  primary key (venta_tienda_codigo, venta_numero)
);
alter table public.reparto_comercial_validacion enable row level security;
drop policy if exists permiso_lee_reparto_comercial_validacion on public.reparto_comercial_validacion;
create policy permiso_lee_reparto_comercial_validacion on public.reparto_comercial_validacion for select to authenticated
  using ((select fn_puede('/repartos')));
-- Se escribe solo con fn_reparto_comercial_validar (security definer).
drop trigger if exists trg_auditoria_reparto_comercial_validacion on public.reparto_comercial_validacion;
create trigger trg_auditoria_reparto_comercial_validacion after insert or update or delete on public.reparto_comercial_validacion
  for each row execute function fn_auditoria_trigger();

create or replace function public.fn_reparto_comercial_validar(p_vt text, p_vn bigint, p_ok boolean default true)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if p_ok then
    if not exists (select 1 from reparto_gw_venta where venta_tienda_codigo = p_vt and venta_numero = p_vn) then
      raise exception 'Esa venta no existe.';
    end if;
    insert into reparto_comercial_validacion (venta_tienda_codigo, venta_numero, validado_por)
    values (p_vt, p_vn, coalesce(fn_empleado_actual(), auth.uid()::text))
    on conflict (venta_tienda_codigo, venta_numero) do nothing;
  else
    delete from reparto_comercial_validacion where venta_tienda_codigo = p_vt and venta_numero = p_vn;
  end if;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.fn_reparto_comercial_validar(text, bigint, boolean) from public, anon;
grant execute on function public.fn_reparto_comercial_validar(text, bigint, boolean) to authenticated;

-- La lista ya no enseña las validadas.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_ventas_comerciales'::regproc);
  a text := $a$     where v_rutas ? k.ruta$a$;
begin
  if position('reparto_comercial_validacion' in d) = 0 then
    if position(a in d) = 0 then raise exception 'fn_reparto_ventas_comerciales: no encuentro el where'; end if;
    d := replace(d, a, a || $b$
       and not exists (select 1 from reparto_comercial_validacion cv where cv.venta_tienda_codigo = g.venta_tienda_codigo and cv.venta_numero = g.venta_numero)$b$);
    execute d;
  end if;
end $$;

-- Y el comercial de cada venta (Rober, 7/12/2026): el vendedor de la venta en GeminisWin o, si no, el de la ficha del cliente.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_ventas_comerciales'::regproc);
  a text := $a$'dias', (fn_app_rep_hoy() - g.fecha))$a$;
begin
  if position('''comercial''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'fn_reparto_ventas_comerciales: no encuentro dónde añadir el comercial'; end if;
    d := replace(d, a, $b$'dias', (fn_app_rep_hoy() - g.fecha),
             'comercial', (select coalesce(nullif(vd.nombre_corto, ''), vd.nombre) from vendedor vd
                            where vd.codigo = coalesce((select gv.vendedor_codigo from gw_venta gv where gv.oficina = g.venta_tienda_codigo and gv.id_venta = g.venta_numero), c.vendedor_codigo)))$b$);
    execute d;
  end if;
end $$;
