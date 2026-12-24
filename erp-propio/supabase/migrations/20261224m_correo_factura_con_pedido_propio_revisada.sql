-- APLICADA el 24/12/2026 (Rober). Una factura de la que YA ha salido su pedido (regla «el pedido se crea desde la factura»,
-- hoy Integral) no tiene nada que comparar y no debe quedarse en «Correo de proveedores». Vale igual si el pedido se creó
-- a mano desde «Importar pedido» o solo. Además, el repaso automático queda encendido para Integral (50403).
create or replace function fn_correo_revisado_desde_factura() returns trigger language plpgsql as $$
begin
  if new.estado = 'nuevo' and new.tipo = 'factura' and new.pedido_numero is not null and new.pedido_origen = 'ERP'
     and new.pedido_por like 'creado desde la factura%' then
    new.estado := 'revisado';
    new.revisado_por := 'automático: el pedido se creó desde esta factura';
    new.revisado_en := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_correo_revisado_desde_factura on correo_proveedor_documento;
create trigger trg_correo_revisado_desde_factura before insert or update of pedido_numero, pedido_por on correo_proveedor_documento
  for each row execute function fn_correo_revisado_desde_factura();

create or replace function fn_compra_factura_pedido_enlaza_correo() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_num text := ltrim(regexp_replace(new.factura_numero, '\D', '', 'g'), '0');
begin
  if new.estado <> 'creado' or new.factura_numero like 'ALB %' or length(v_num) < 3 then return new; end if;
  update correo_proveedor_documento d
     set pedido_origen = 'ERP', pedido_tienda = new.tienda_terminal_codigo, pedido_numero = new.numero,
         pedido_por = left('creado desde la factura ' || new.factura_numero, 200)
   where d.tipo = 'factura' and d.estado = 'nuevo' and d.pedido_numero is null
     and d.proveedor_codigo in (select fn_proveedores_hermanos(new.proveedor_codigo))
     and d.creado_en > now() - interval '45 days'
     and (new.documento_id = d.id
          or regexp_replace(coalesce(d.documento_numero, ''), '\D', '', 'g') ~ (v_num || '$'));
  return new;
end $$;
drop trigger if exists trg_compra_factura_pedido_enlaza_correo on compra_factura_pedido;
create trigger trg_compra_factura_pedido_enlaza_correo after insert or update of estado on compra_factura_pedido
  for each row execute function fn_compra_factura_pedido_enlaza_correo();

update compra_proveedor_factura_pedido set automatico = true where proveedor_codigo = '50403';
