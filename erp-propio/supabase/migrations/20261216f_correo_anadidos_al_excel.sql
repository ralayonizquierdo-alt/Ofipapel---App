-- Propuestas de proveedor sobre un pedido de GeminisWin: las líneas que el proveedor AÑADE (no estaban en el pedido)
-- también se pueden aceptar y entran en el Excel para GeminisWin (Rober, 16/12/2026: «debe cuadrar al céntimo si va a
-- sustituir al pedido anterior»). Se decide cada una (clave «anadido:N», N = su posición) y, al exportar, se busca
-- nuestro artículo por la referencia del proveedor para poner código de barras, marca, descripción y familia.

do $$
declare d text := pg_get_functiondef('public.fn_correo_decidir(bigint, text, text)'::regprocedure);
begin
  if position('anadido' in d) > 0 then return; end if;
  execute replace(d, '^(faltan|menos|mas|precio):[0-9]{1,4}$', '^(faltan|menos|mas|precio|anadido):[0-9]{1,4}$');
end $$;

create or replace function public.fn_correo_anadido_articulo(p_proveedor text, p_referencia text)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  if fn_ref_normal(p_referencia) is null then return '{}'::jsonb; end if;
  v := fn_fotografo_buscar_articulo(p_proveedor, p_referencia, null) ->> 'codigo';
  if v is null then return '{}'::jsonb; end if;
  return (select jsonb_build_object('articulo', a.codigo_interno, 'ean', coalesce(nullif(a.codigo_barras_principal, ''), ''),
                                    'marca', coalesce(a.marca_codigo, ''), 'descripcion', a.descripcion,
                                    'familia', coalesce(a.familia_codigo, ''))
            from articulo a where a.codigo_interno = v);
end $$;
revoke all on function public.fn_correo_anadido_articulo(text, text) from public, anon;
grant execute on function public.fn_correo_anadido_articulo(text, text) to authenticated;
