-- Rober, 6/12/2026: los formularios de la web llegan a su buzón de compras (Archivo → Datos de Empresa → correo de compras).
update public.web_ajuste w
   set valor = to_jsonb(e.correo_remitente_compras), actualizado_en = now()
  from (select correo_remitente_compras from public.empresa where correo_remitente_compras is not null order by codigo limit 1) e
 where w.clave = 'correo_solicitudes';
