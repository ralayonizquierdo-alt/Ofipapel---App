-- Albaranes en PDF a clientes, versión definitiva (Rober, 10/12/2026; notas 525, 527 y 528 de Cowork). Sustituye el
-- «Preparar / Enviar» de la 20261210w: nada de soltar PDF ni de pulsar «Enviar» en el ERP.
--   1. Cowork imprime los albaranes desde GeminisWin a \\SERVER-OFIPAPEL\Aplicaciones\PDF_ALBARANES\<código cliente>\.
--   2. El programa del PC (scripts/presupuestos/enviar_presupuestos.py, el mismo que vigila PDF_PRESUPUESTOS) sube los PDF
--      de cada cliente cuando la carpeta lleva un rato quieta (función albaranes-pdf-ingesta).
--   3. El ERP deja UN borrador en Borradores de compras@ con todos los PDF, para el correo recordado del cliente
--      (albaran_pdf_destino; si no lo hay, sin destinatario) y con la firma de compras. Rober lo abre y lo envía él.
--   4. El programa mueve los PDF a ENVIADOS\<aaaa-mm>\.
-- La pestaña «Albaranes a clientes (PDF)» del Gestor 2.0 queda solo como lista para consultar.

alter table public.albaran_pdf_envio
  add column if not exists lote text,
  add column if not exists borrador_id text,
  add column if not exists borrador_enlace text,
  add column if not exists error text;

create unique index if not exists albaran_pdf_envio_lote_uk on public.albaran_pdf_envio (lote) where lote is not null;

alter table public.albaran_pdf_envio drop constraint if exists albaran_pdf_envio_estado_check;
alter table public.albaran_pdf_envio add constraint albaran_pdf_envio_estado_check
  check (estado in ('subiendo', 'borrador', 'error', 'por_confirmar', 'enviado', 'cancelado'));

-- La lista de la pestaña, con los campos nuevos (la de la 20261210w no los tenía).
drop function if exists public.fn_albaran_pdf_lista();
create function public.fn_albaran_pdf_lista()
returns table(id bigint, cliente_codigo text, cliente_nombre text, para text, asunto text, archivos jsonb, estado text,
              creado_en timestamptz, enviado_en timestamptz, borrador_enlace text, error text,
              correo_enviado_en timestamptz, correo_error text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos 2.0. Pídelo a un administrador.' using errcode = '42501';
  end if;
  return query
  select e.id, e.cliente_codigo, e.cliente_nombre, e.para, e.asunto, e.archivos, e.estado, e.creado_en, e.enviado_en,
         e.borrador_enlace, e.error, c.enviado_en, c.error
    from albaran_pdf_envio e left join correo_pendiente c on c.id = e.correo_id
   order by e.id desc limit 50;
end $$;
revoke all on function public.fn_albaran_pdf_lista() from public, anon;
grant execute on function public.fn_albaran_pdf_lista() to authenticated;

-- Fuera lo de preparar/enviar/cancelar desde la pantalla (Rober no quiere enviar desde el ERP).
drop function if exists public.fn_albaran_pdf_preparar(text, text, text, text, jsonb);
drop function if exists public.fn_albaran_pdf_enviar(bigint);
drop function if exists public.fn_albaran_pdf_cancelar(bigint);
drop policy if exists albaranes_pdf_sube on storage.objects;
