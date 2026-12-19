-- Los correos de texto salían «apelotonados» y, los de compras, sin firma (Rober, 19/12/2026).
-- · Saltos de línea: el cuerpo iba en un <div style="white-space:pre-wrap"> y Outlook y otros programas de correo no
--   respetan ese estilo. Al entrar en la cola, los saltos de línea del texto pasan a <br>.
-- · Firma: los correos del buzón de compras hechos con texto libre (reclamación de propuestas y de roturas, respuesta
--   a propuestas) no llevaban la firma de quien los manda, como sí la lleva el correo del pedido. Se les añade la misma
--   (fn_firma_correo_html); correo-enviar incrusta el logo.
-- Se arregla en un solo sitio, la cola de correos, para todas las funciones que la usan.
create or replace function public.fn_correo_pendiente_saltos() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare p int; v_firma text;
begin
  if new.cuerpo_html like '%white-space:pre-wrap%' then
    p := position('</div>' in new.cuerpo_html);
    if p > 0 and left(new.cuerpo_html, p) !~* '<br' then
      new.cuerpo_html := replace(replace(left(new.cuerpo_html, p - 1), E'\r\n', E'\n'), E'\n', '<br>') || substr(new.cuerpo_html, p);
    end if;
    if new.buzon = 'compras' and new.cuerpo_html not like '%cid:logo-ofipapel%' and fn_empleado_actual() is not null then
      v_firma := coalesce(fn_firma_correo_html(fn_empleado_actual()::text), '');
      if v_firma <> '' then new.cuerpo_html := new.cuerpo_html || '<br>' || v_firma; end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_correo_pendiente_saltos() from public, anon, authenticated;
drop trigger if exists trg_correo_pendiente_saltos on public.correo_pendiente;
create trigger trg_correo_pendiente_saltos before insert on public.correo_pendiente
  for each row execute function public.fn_correo_pendiente_saltos();
