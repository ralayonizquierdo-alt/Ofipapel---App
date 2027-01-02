-- Facturas electrónicas (Facturae 3.2.1) generadas desde el ERP (Rober, 2/1/2027): hasta ahora se hacían una a una en
-- GeminisWin (botón derecho → Generar Factura Electrónica → guardar en C:\IMPORTXML\IMPORTXML) y B2Brouter las recogía
-- de esa carpeta. Aquí se apunta cuáles se han generado, para que la pantalla diga cuáles faltan.
create table if not exists public.factura_electronica_generada (
  oficina text not null,
  id_factura bigint not null,
  numero bigint not null,
  total numeric,
  generada_en timestamptz not null default now(),
  generada_por uuid default auth.uid(),
  veces int not null default 1,
  primary key (oficina, id_factura)
);
alter table public.factura_electronica_generada enable row level security;
revoke all on public.factura_electronica_generada from anon;
grant select on public.factura_electronica_generada to authenticated;
drop policy if exists factura_electronica_generada_ver on public.factura_electronica_generada;
create policy factura_electronica_generada_ver on public.factura_electronica_generada for select to authenticated
  using ((select fn_puede('/facturacion/electronicas')));
create or replace trigger trg_auditoria_factura_electronica_generada after insert or delete or update on public.factura_electronica_generada
  for each row execute function public.fn_auditoria_trigger();

create or replace function public.fn_factura_electronica_apuntar(p jsonb)
returns int language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int;
begin
  if not fn_puede('/facturacion/electronicas') then
    raise exception 'No tienes permiso de Facturación.' using errcode = '42501';
  end if;
  insert into factura_electronica_generada (oficina, id_factura, numero, total)
  select e ->> 'oficina', (e ->> 'id_factura')::bigint, (e ->> 'numero')::bigint, (e ->> 'total')::numeric
    from jsonb_array_elements(p) e
  on conflict (oficina, id_factura) do update set generada_en = now(), generada_por = auth.uid(),
         veces = factura_electronica_generada.veces + 1, total = excluded.total;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fn_factura_electronica_apuntar(jsonb) from public, anon;
grant execute on function public.fn_factura_electronica_apuntar(jsonb) to authenticated;
