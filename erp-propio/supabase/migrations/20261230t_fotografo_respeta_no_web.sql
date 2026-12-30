-- «Sube a la web» quitado en el pedido = el Fotógrafo no busca foto, tampoco después del alta (Rober, 30/12/2026, artículo 151050).
-- La línea del pedido se borra al nacer el artículo y la decisión se perdía: solo quedaba la familia.
create table if not exists public.fotografo_decision (
  id bigint generated always as identity primary key,
  proveedor_codigo text, ref_normal text, articulo_codigo text,
  buscar boolean not null, motivo text,
  actualizado_en timestamptz not null default now(),
  check ((proveedor_codigo is not null and ref_normal is not null) or articulo_codigo is not null)
);
create unique index if not exists fotografo_decision_ref_idx on public.fotografo_decision (proveedor_codigo, ref_normal);
create unique index if not exists fotografo_decision_art_idx on public.fotografo_decision (articulo_codigo);
alter table public.fotografo_decision enable row level security;
revoke all on public.fotografo_decision from anon, authenticated;
create or replace trigger trg_auditoria_fotografo_decision after insert or delete or update on public.fotografo_decision
  for each row execute function public.fn_auditoria_trigger();

create or replace function public.fn_fotografo_apuntar_decision() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  insert into fotografo_decision (proveedor_codigo, ref_normal, buscar, motivo)
  select p.proveedor_codigo, fn_ref_normal(new.referencia), new.subir_web, 'casilla «sube a la web» del pedido ' || new.numero
    from pedido_proveedor p
   where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero
     and p.proveedor_codigo is not null and fn_ref_normal(new.referencia) is not null
  on conflict (proveedor_codigo, ref_normal) do update set buscar = excluded.buscar, motivo = excluded.motivo, actualizado_en = now()
   where fotografo_decision.buscar is distinct from excluded.buscar;
  return null;
end $f$;
revoke all on function public.fn_fotografo_apuntar_decision() from public, anon, authenticated;
create or replace trigger trg_fotografo_decision after insert or update of subir_web, referencia on public.pedido_proveedor_linea_sin_alta
  for each row execute function public.fn_fotografo_apuntar_decision();

create or replace function public.fn_fotografo_dicho_que_no(p_articulo text) returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select exists (select 1 from fotografo_decision d where d.articulo_codigo = p_articulo and not d.buscar)
      or exists (select 1 from articulo a join fotografo_decision d on d.proveedor_codigo = a.proveedor_habitual_codigo and d.ref_normal = fn_ref_normal(a.codigo_compra_habitual)
                  where a.codigo_interno = p_articulo and not d.buscar)
      or exists (select 1 from articulo_proveedor ap join fotografo_decision d on d.proveedor_codigo = ap.proveedor_codigo and d.ref_normal = fn_ref_normal(ap.codigo_compra)
                  where ap.articulo_codigo = p_articulo and not d.buscar)
$f$;
revoke all on function public.fn_fotografo_dicho_que_no(text) from public, anon, authenticated;

do $m$
declare d text; o text;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_fotografo_familia_web';
  if position('fn_fotografo_dicho_que_no' in d) = 0 then
    o := d; d := replace(d, 'where a.codigo_interno = p_articulo and a.fecha_baja is null', 'where a.codigo_interno = p_articulo and a.fecha_baja is null and not fn_fotografo_dicho_que_no(p_articulo)');
    if d = o then raise exception 'fn_fotografo_familia_web: no encuentro el sitio'; end if;
    execute d;
  end if;
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'fn_fotografo_en_espera';
  if position('fn_fotografo_dicho_que_no' in d) = 0 then
    o := d; d := replace(d, 'else ''No está marcado para la web ni su familia', 'when fn_fotografo_dicho_que_no(f.articulo_codigo) then ''Se dijo que no sube a la web''
                    else ''No está marcado para la web ni su familia');
    if d = o then raise exception 'fn_fotografo_en_espera: no encuentro el sitio'; end if;
    execute d;
  end if;
end $m$;

insert into public.fotografo_decision (proveedor_codigo, ref_normal, buscar, motivo)
select distinct on (p.proveedor_codigo, fn_ref_normal(s.referencia)) p.proveedor_codigo, fn_ref_normal(s.referencia), s.subir_web, 'casilla «sube a la web» del pedido ' || s.numero
  from public.pedido_proveedor_linea_sin_alta s join public.pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
 where p.proveedor_codigo is not null and fn_ref_normal(s.referencia) is not null
 order by p.proveedor_codigo, fn_ref_normal(s.referencia), s.numero desc
on conflict do nothing;
insert into public.fotografo_decision (articulo_codigo, buscar, motivo) values ('151050', false, 'Rober, 30/12/2026: no sube a la web') on conflict do nothing;
