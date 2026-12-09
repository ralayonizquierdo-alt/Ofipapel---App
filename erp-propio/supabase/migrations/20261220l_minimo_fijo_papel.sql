-- Rober, 9/12/2026: el papel Mattio A-4 80 g (79537) se compra por contenedores completos (9.600 paquetes) y «es muy
-- importante no quedarnos sin papel». En 2026 hubo roturas (febrero, junio, agosto). Mínimo y máximo fijos, a mano,
-- que el recálculo de cada noche respeta: mínimo = 1 contenedor, máximo = 2 contenedores. Deja de ser «se pide aparte».
create table if not exists public.compra_articulo_minimo_fijo (
  articulo_codigo text primary key references public.articulo (codigo_interno),
  minimo numeric not null check (minimo >= 0),
  maximo numeric not null check (maximo >= minimo),
  motivo text,
  fijado_por text default public.fn_empleado_actual(),
  fijado_en timestamptz not null default now()
);
alter table public.compra_articulo_minimo_fijo enable row level security;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'compra_articulo_minimo_fijo_lee') then
    create policy compra_articulo_minimo_fijo_lee on public.compra_articulo_minimo_fijo for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_articulo_minimo_fijo') then
    create trigger trg_auditoria_compra_articulo_minimo_fijo after insert or update or delete on public.compra_articulo_minimo_fijo
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- El recálculo (fn_compras_politica_aplicar) pone al final los mínimos fijos por encima de lo calculado.
do $$
declare v text;
begin
  v := pg_get_functiondef('public.fn_compras_politica_aplicar(text, text)'::regprocedure);
  if position('  get diagnostics v_n = row_count;
  return v_n;' in v) = 0 then raise exception 'fn_compras_politica_aplicar no tiene el trozo esperado'; end if;
  v := replace(v, '  get diagnostics v_n = row_count;
  return v_n;', '  get diagnostics v_n = row_count;
  update compra_articulo_politica p set minimo = f.minimo, maximo = f.maximo
    from compra_articulo_minimo_fijo f
   where f.articulo_codigo = p.articulo_codigo and (p_articulo is null or p.articulo_codigo = p_articulo);
  return v_n;');
  execute v;
end $$;

delete from public.compra_articulo_decision where articulo_codigo = '79537' and decision = 'bajo_pedido';
insert into public.compra_articulo_minimo_fijo (articulo_codigo, minimo, maximo, motivo, fijado_por)
values ('79537', 9600, 19200, 'Contenedor completo de 9.600 paquetes: mínimo 1 contenedor, máximo 2 (Rober, 9/12/2026).', 'Rober')
on conflict (articulo_codigo) do update set minimo = excluded.minimo, maximo = excluded.maximo, motivo = excluded.motivo, fijado_en = now();
select public.fn_compras_politica_aplicar('79537', null);
