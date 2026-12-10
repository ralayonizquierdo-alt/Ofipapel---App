-- Albaranes y facturas con diferencias se deciden en «Propuestas de proveedor» igual que las propuestas (Rober,
-- 10/12/2026): aceptar (pasa lo decidido al pedido del ERP) o reclamar al proveedor (correo).
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_propuesta_aceptar'::regproc);
  nuevo := replace(def, 'if d.tipo <> ''propuesta'' then raise exception ''Solo se aplica una propuesta o confirmación del proveedor.'';',
                        'if d.tipo not in (''propuesta'', ''albaran'', ''factura'') then raise exception ''Solo se aplica una propuesta, albarán o factura del proveedor.'';');
  if nuevo = def and def not like '%''albaran'', ''factura''%' then raise exception 'Patrón no encontrado (aceptar)'; end if;
  if nuevo <> def then execute nuevo; end if;
  def := pg_get_functiondef('public.fn_correo_propuesta_reclamar'::regproc);
  nuevo := replace(def, 'if v.id is null or v.tipo <> ''propuesta'' then raise exception ''No existe esa propuesta.'';',
                        'if v.id is null or v.tipo not in (''propuesta'', ''albaran'', ''factura'') then raise exception ''No existe ese documento.'';');
  if nuevo = def and def not like '%''albaran'', ''factura''%' then raise exception 'Patrón no encontrado (reclamar)'; end if;
  if nuevo <> def then execute nuevo; end if;
end $$;
