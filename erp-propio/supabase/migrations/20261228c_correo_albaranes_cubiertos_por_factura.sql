-- Un albarán que ya está dentro de una factura no se vuelve a revisar (Rober, 28/12/2026: Grafoplas, pedido 01-46).
-- La factura 2026-G40769 (3.974,92) era la suma de dos albaranes (3.544,68 + 430,24). Cada albarán se comparaba por
-- separado con el pedido entero y salían 38 y 2 «cosas por decidir» que no eran nada: lo que cuenta es la factura.
-- Cuando hay una factura del mismo proveedor y pedido, y los albaranes pendientes suman su total (o uno solo lo iguala),
-- esos albaranes salen de la lista solos. La factura se queda, con sus diferencias de verdad.
create or replace function public.fn_correo_albaranes_cubiertos()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare f record; n integer := 0; v integer;
begin
  for f in
    select d.id, d.proveedor_codigo, d.pedido_origen, d.pedido_tienda, d.pedido_numero, d.total, d.documento_numero
      from correo_proveedor_documento d
     where d.tipo = 'factura' and d.estado in ('nuevo', 'revisado') and d.pedido_numero is not null and d.total is not null
       and d.recibido_en > now() - interval '60 days'
       and exists (select 1 from correo_proveedor_documento a where a.tipo = 'albaran' and a.estado = 'nuevo'
                    and a.proveedor_codigo = d.proveedor_codigo and a.pedido_origen = d.pedido_origen
                    and coalesce(a.pedido_tienda, '') = coalesce(d.pedido_tienda, '') and a.pedido_numero = d.pedido_numero)
  loop
    update correo_proveedor_documento a
       set estado = 'revisado', revisado_en = now(), revisado_por = 'automático: va dentro de la factura ' || coalesce(f.documento_numero, f.id::text)
     where a.tipo = 'albaran' and a.estado = 'nuevo' and a.proveedor_codigo = f.proveedor_codigo and a.pedido_origen = f.pedido_origen
       and coalesce(a.pedido_tienda, '') = coalesce(f.pedido_tienda, '') and a.pedido_numero = f.pedido_numero
       and (abs(a.total - f.total) <= 0.02
            or abs((select sum(b.total) from correo_proveedor_documento b where b.tipo = 'albaran' and b.estado = 'nuevo'
                     and b.proveedor_codigo = f.proveedor_codigo and b.pedido_origen = f.pedido_origen
                     and coalesce(b.pedido_tienda, '') = coalesce(f.pedido_tienda, '') and b.pedido_numero = f.pedido_numero) - f.total) <= 0.02);
    get diagnostics v = row_count;
    n := n + v;
  end loop;
  return n;
end $$;
revoke all on function public.fn_correo_albaranes_cubiertos() from public, anon, authenticated;

create or replace function public.fn_correo_albaranes_cubiertos_trg()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if pg_trigger_depth() = 1 then perform fn_correo_albaranes_cubiertos(); end if;
  return null;
end $$;
drop trigger if exists trg_correo_albaranes_cubiertos on public.correo_proveedor_documento;
create trigger trg_correo_albaranes_cubiertos after insert or update of total, tipo, pedido_numero, proveedor_codigo, estado
  on public.correo_proveedor_documento for each statement execute function fn_correo_albaranes_cubiertos_trg();

select public.fn_correo_albaranes_cubiertos();
