-- Al aceptarle una propuesta al proveedor, se cierran las otras copias de ESA MISMA propuesta (mismo proveedor, mismo
-- número de documento, mismo pedido) que llegaron antes o a la vez y seguían sin revisar. Pasó con Grafoplas (21/12/2026):
-- la confirmación 2026-49.137 llegó en tres correos; Rober aceptó uno y otro se quedó abierto en el Gestor.
-- Las que lleguen DESPUÉS de la aceptada no se cierran: pueden traer cambios.
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.fn_correo_propuesta_aceptar_proveedor(bigint,text,text,text,boolean)'::regprocedure) into d;
  if d like '%cierra las repetidas%' then return; end if;
  n := replace(d,
    $a$  return jsonb_build_object('ok', true, 'correo_id', v_correo$a$,
    $b$  -- cierra las repetidas de la misma propuesta
  update correo_proveedor_documento
     set estado = 'revisado', revisado_en = now()
   where id <> p_documento and estado = 'nuevo' and tipo = v.tipo
     and proveedor_codigo = v.proveedor_codigo and nullif(btrim(documento_numero), '') = nullif(btrim(v.documento_numero), '')
     and pedido_origen = 'ERP' and pedido_tienda = v.pedido_tienda and pedido_numero = v.pedido_numero
     and recibido_en <= v.recibido_en;
  return jsonb_build_object('ok', true, 'correo_id', v_correo$b$);
  if n = d then raise exception 'No se encontró el punto de la función a cambiar.'; end if;
  execute n;
end $$;
