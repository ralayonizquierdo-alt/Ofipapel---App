-- Acuerdos de precios: los clientes y tipos de cliente de cada acuerdo, sacados de sus observaciones en GeminisWin
-- («PRECIOS EN T-6 (ZGHS)», «PRECIOS EN T-3 03350 03352»). Se rellenan una vez, solo donde aún no hay ninguno, y quedan
-- marcados como «observaciones» para que Rober los revise en la pantalla.
alter table public.acuerdo_precio_cliente add column if not exists origen text not null default 'manual';

insert into public.acuerdo_precio_cliente (codigo, cliente_codigo, tipo_cliente_codigo, origen)
select distinct t.codigo,
       case when not exists (select 1 from tipo_cliente tc where tc.codigo = t.tok) then t.tok end,
       case when exists (select 1 from tipo_cliente tc where tc.codigo = t.tok) then t.tok end,
       'observaciones'
  from (select m.codigo, (regexp_matches(upper(coalesce(m.observaciones, '')), '\m[A-Z0-9]{4,6}\M', 'g'))[1] tok
          from gw_modificacion_precio m) t
 where (exists (select 1 from tipo_cliente tc where tc.codigo = t.tok) or exists (select 1 from cliente c where c.codigo = t.tok))
   and not exists (select 1 from acuerdo_precio_cliente x where x.codigo = t.codigo and x.origen = 'manual')
on conflict do nothing;

-- La lista y el guardado llevan el origen.
do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdos_precios_lista(boolean)'::regprocedure);
begin
  if v_def like '%''origen'', c.origen%' then return; end if;
  execute replace(v_def, $a$'tipo', c.tipo_cliente_codigo,$a$, $a$'tipo', c.tipo_cliente_codigo, 'origen', c.origen,$a$);
end $$;
