-- Avisos de E-milio que Rober quitaba siempre a mano (30/12/2026: «tengo siempre muchos avisos… muchos falsos o innecesarios»).
-- Entran ya como «revisado» (no «descartado»): se guardan y se copian a su carpeta igual, y se ven en «Revisados» con el motivo.
create or replace function public.fn_correo_aviso_innecesario() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v text; o record;
begin
  if new.estado is distinct from 'nuevo' then return new; end if;
  -- Reabierto a mano («Volver a por revisar»): se respeta.
  if tg_op = 'UPDATE' and old.estado in ('revisado', 'descartado') then return new; end if;

  if new.tipo in ('factura', 'albaran', 'propuesta') and new.adjunto_nombre is distinct from 'Texto del correo.pdf'
     and exists (select 1 from parametro p where p.clave = 'correo.sin_pedido_automatico' and p.valor ? new.proveedor_codigo) then
    v := 'de este proveedor solo se guarda';
  elsif new.asunto ilike 'RELACI_N FACTURAS RECIBIDAS%' then
    v := 'relación de facturas recibidas, solo se guarda';
  elsif new.tipo = 'tarifa' and new.asunto = 'Tarifa subida a mano' and new.tarifa_carga->>'estado' = 'cargada' then
    v := 'tarifa subida a mano y ya cargada';
  elsif new.tipo in ('factura', 'albaran') then
    select x.id into o from correo_proveedor_documento x
     where x.id is distinct from new.id and x.recibido_en <= new.recibido_en and x.tipo = new.tipo and x.proveedor_codigo = new.proveedor_codigo
       and x.documento_numero = new.documento_numero and x.total = new.total
       and (x.recibido_en < new.recibido_en or new.id is null or x.id < new.id)
       and x.recibido_en > new.recibido_en - interval '60 days'
     order by x.recibido_en limit 1;
    if found then
      v := 'repetido, ya había llegado (documento ' || o.id || ')';
    elsif new.pedido_numero is not null and new.comprobacion is not null and new.diferencias = 0
          and coalesce(new.pedido_por, '') not like 'creado desde %'
          and jsonb_array_length(case when jsonb_typeof(new.lectura->'avisos') = 'array' then new.lectura->'avisos' else '[]'::jsonb end) = 0
          and abs(coalesce((new.comprobacion->>'diferencia_total')::numeric, 0)) <= 0.02 then
      v := 'cuadra con el pedido';
    end if;
  end if;
  if v is not null then
    new.estado := 'revisado'; new.revisado_en := now(); new.revisado_por := 'automático: ' || v;
  end if;
  return new;
end $f$;
revoke all on function public.fn_correo_aviso_innecesario() from public, anon, authenticated;
-- «z»: el último de los BEFORE, cuando los demás ya han puesto tipo, pedido y diferencias.
drop trigger if exists trg_correo_z_aviso_innecesario on public.correo_proveedor_documento;
create trigger trg_correo_z_aviso_innecesario before insert or update of tipo, proveedor_codigo, lectura, documento_numero, total, pedido_numero, comprobacion, diferencias, tarifa_carga
  on public.correo_proveedor_documento
  for each row execute function public.fn_correo_aviso_innecesario();

-- La de repetidos cerraba también lo que se reabría a mano.
do $m$
declare d text; o text;
begin
  select pg_get_functiondef('public.fn_correo_documento_repetido()'::regprocedure) into d;
  if position('old.estado in' in d) = 0 then
    o := d;
    d := regexp_replace(d, '\nbegin\n', E'\nbegin\n  if tg_op = ''UPDATE'' and old.estado in (''revisado'', ''descartado'') then return new; end if;\n');
    if d = o then raise exception 'fn_correo_documento_repetido: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
end $m$;
