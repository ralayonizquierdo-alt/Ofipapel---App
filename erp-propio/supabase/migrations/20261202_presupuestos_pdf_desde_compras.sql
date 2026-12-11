-- Los PDF de presupuestos salen desde compras@ofipapelsl.com y no desde el buzón general (Rober, 2/12/2026).
-- Remitente en parametro «presupuestos.remitente» (jsonb texto); si no está, compras@. correo-enviar manda SOLO desde ese buzón:
-- si Microsoft no lo deja, el correo se queda con error, nunca sale de otro buzón.
-- Incluye el ajuste «presupuestos_pdf_prueba_gerencia» (también Gerencia: ROBER, DAVID, LUIS).
insert into public.parametro (clave, valor) values ('presupuestos.remitente', to_jsonb('compras@ofipapelsl.com'::text))
  on conflict (clave) do nothing;

create or replace function public.fn_presupuesto_pdf_ingesta(p_comercial text, p_archivo text, p_ruta text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_remitente text := coalesce((select p.valor #>> '{}' from public.parametro p where p.clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com');
  v_email text; v_nombre text; v_id bigint; v_html text; v_archivo text := left(btrim(coalesce(p_archivo, '')), 120);
begin
  select nullif(btrim(e.email), ''), coalesce(nullif(btrim(e.nombre_corto), ''), e.nombre) into v_email, v_nombre
    from fichaje_empleado f
    join empleado e on e.codigo = f.empleado_codigo
    join fichaje_departamento d on d.codigo = f.departamento_codigo
   where f.empleado_codigo = p_comercial and coalesce(f.activo, true) and d.nombre in ('Comerciales', 'Gerencia');
  if not found then raise exception 'No hay ningún comercial activo con el código «%».', p_comercial; end if;
  if v_email is null or v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then
    raise exception 'El comercial % no tiene un correo válido en su ficha de empleado.', p_comercial;
  end if;
  if v_archivo = '' or p_ruta like '%..%' or p_ruta not like p_comercial || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'presupuestos_pdf' and o.name = p_ruta) then
    raise exception 'El PDF no está subido.';
  end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px">Hola ' || replace(replace(replace(coalesce(v_nombre, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
         || ',<br><br>Te mando el PDF «' || replace(replace(replace(v_archivo, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '» desde la oficina.<br><br>Ofipapel</div>';
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos, remitente)
  values (v_email, left('Ofipapel · PDF ' || v_archivo, 200), v_html, 'presupuesto_pdf', 'general',
          jsonb_build_array(jsonb_build_object('bucket', 'presupuestos_pdf', 'ruta', p_ruta, 'nombre', v_archivo)), v_remitente)
  returning id into v_id;
  insert into presupuesto_pdf_envio (comercial_codigo, archivo, ruta, para, correo_id) values (p_comercial, v_archivo, p_ruta, v_email, v_id);
  return jsonb_build_object('ok', true, 'correo_id', v_id, 'para', v_email);
end $$;
revoke all on function public.fn_presupuesto_pdf_ingesta(text, text, text) from public, anon, authenticated;
