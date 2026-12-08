-- Pedido a proveedor → borrador de correo en el buzón de Compras (Rober, 7/12/2026: «Solamente se envía referencia,
-- descripción y cantidad. Hasta que cambie los correos de los proveedores, me lo tienes que dejar como borrador, pero
-- sin el correo del proveedor apuntado»).
-- La ficha del pedido hace el PDF en el navegador, lo sube a correo_proveedores/pedidos/… y llama a la Edge Function
-- «pedido-proveedor-borrador», que deja el borrador (sin destinatario) en Borradores de compras@ con la app de lectura
-- de E-milio (Mail.ReadWrite, limitada a ese buzón) y lo apunta aquí. No se envía nada.

create table if not exists public.pedido_proveedor_correo (
  id bigint generated always as identity primary key,
  tienda_terminal_codigo text not null,
  numero bigint not null,
  tipo text not null default 'borrador' check (tipo in ('borrador')),
  archivo text not null,                 -- ruta del PDF en el bucket correo_proveedores
  asunto text not null,
  lineas integer not null default 0,
  outlook_id text,
  outlook_enlace text,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  foreign key (tienda_terminal_codigo, numero) references public.pedido_proveedor (tienda_terminal_codigo, numero) on delete cascade
);
create index if not exists pedido_proveedor_correo_pedido on public.pedido_proveedor_correo (tienda_terminal_codigo, numero, creado_en desc);

alter table public.pedido_proveedor_correo enable row level security;
revoke all on public.pedido_proveedor_correo from anon;
grant select on public.pedido_proveedor_correo to authenticated;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'pedido_proveedor_correo_lee') then
    create policy pedido_proveedor_correo_lee on public.pedido_proveedor_correo for select to authenticated
      using ((select fn_puede('/pedidos-proveedor')) or (select fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_pedido_proveedor_correo') then
    create trigger trg_auditoria_pedido_proveedor_correo after insert or update or delete on public.pedido_proveedor_correo
      for each row execute function public.fn_auditoria_trigger();
  end if;
  -- El PDF del pedido se sube desde la ficha (carpeta «pedidos» del bucket privado de compras).
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'correo_proveedores_sube_pedido') then
    create policy correo_proveedores_sube_pedido on storage.objects for insert to authenticated
      with check (bucket_id = 'correo_proveedores' and (storage.foldername(name))[1] = 'pedidos'
                  and ((select fn_puede('/pedidos-proveedor')) or (select fn_puede('/gestor-pedidos-proveedor'))));
  end if;
end $$;
