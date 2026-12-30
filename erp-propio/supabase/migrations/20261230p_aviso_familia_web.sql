-- Aviso «Novedades para gerencia» (Rober, 30/12/2026): los artículos sin marcar para la web y las imágenes nuevas dicen su
-- FAMILIA y si esa familia va a la web, más si tienen descripción web, para poder decidir. Con familia que no va a la web
-- ya no se dice «Listo para marcar».
create or replace function public.fn_aviso_familia_web(p_articulo text, out va boolean, out texto text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(m.web_publicada and (m.web_fecha_baja is null or m.web_fecha_baja > current_date), false),
         case when a.familia_codigo is null then '<b style="color:#c0392b">Sin familia</b>'
              else 'Familia: ' || fn_html(a.familia_codigo || coalesce(' ' || m.descripcion, ''))
                || case when m.web_publicada and (m.web_fecha_baja is null or m.web_fecha_baja > current_date) then ' (va a la web)'
                        else ' <b style="color:#c0392b">(NO va a la web)</b>' end end
    from articulo a left join familia m on m.codigo = a.familia_codigo
   where a.codigo_interno = p_articulo
$$;
revoke all on function public.fn_aviso_familia_web(text) from public, anon, authenticated;

do $mig$
declare d text; o text;
begin
  d := pg_get_functiondef('fn_aviso_diario_web(bigint,text)'::regprocedure);
  if position('fn_aviso_familia_web' in d) = 0 then
    o := d;
    d := replace(d, $a$coalesce(ar.pvp, 0) > 0 precio$a$, $b$coalesce(ar.pvp, 0) > 0 precio, fw.va, fw.texto familia,
           nullif(btrim(coalesce(ar.web_observaciones, ar.web_descripcion, '')), '') is not null descrita$b$);
    d := replace(d, $a$      left join liq on liq.art = ar.codigo_interno$a$, $b$      left join liq on liq.art = ar.codigo_interno
      left join lateral fn_aviso_familia_web(ar.codigo_interno) fw on true$b$);
    d := replace(d, $a$<td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td align="center">%s</td><td align="center">%s</td>%s</tr>$a$,
                    $b$<td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td align="center">%s</td><td align="center">%s</td><td align="center">%s</td>%s</tr>$b$);
    d := replace(d, $a$replace(replace(coalesce(x.descripcion, ''), '&', '&amp;'), '<', '&lt;'),$a$,
                    $b$replace(replace(coalesce(x.descripcion, ''), '&', '&amp;'), '<', '&lt;'), coalesce(x.familia, ''),$b$);
    d := replace(d, $a$                case when p_seccion = 'web_sin_marcar' then
                  case when$a$, $b$                case when x.descrita then 'Sí' else '<b style="color:#c62828">No</b>' end,
                case when p_seccion = 'web_sin_marcar' then
                  case when not coalesce(x.va, false) then '<td><b style="color:#b45309">Decidir: su familia no va a la web</b></td>'
                       when$b$);
    if (length(d) - length(replace(d, 'x.descrita', ''))) = 0 or position('fw.va' in d) = 0 or position('x.familia' in d) = 0 or position('left join lateral fn_aviso_familia_web' in d) = 0
       or position('<td align="center">%s</td><td align="center">%s</td><td align="center">%s</td>%s</tr>' in d) = 0 then raise exception 'aviso_diario_web: no se ha encontrado el sitio'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('fn_aviso_diario_nuevo(bigint,text)'::regprocedure);
  if position('fn_aviso_familia_web' in d) = 0 then
    d := replace(d, $a$format('<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>', coalesce(f.articulo_codigo$a$,
                    $b$format('<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>', coalesce(f.articulo_codigo$b$);
    d := replace(d, $a$'Cambiada' else 'Nueva' end)
      from foto_articulo_nuevo f$a$, $b$'Cambiada' else 'Nueva' end, coalesce(fw.texto, ''),
                  case when ar.codigo_interno is null then '' when ar.web_publicado then 'Sí' else 'No' end,
                  case when ar.codigo_interno is null then '' when nullif(btrim(coalesce(ar.web_observaciones, ar.web_descripcion, '')), '') is not null then 'Sí' else 'No' end)
      from foto_articulo_nuevo f
      left join articulo ar on ar.codigo_interno = f.articulo_codigo
      left join lateral fn_aviso_familia_web(ar.codigo_interno) fw on true$b$);
    if position('fn_aviso_familia_web' in d) = 0 or position('<td>%s</td><td>%s</td><td>%s</td></tr>'', coalesce(f.articulo_codigo' in d) = 0 then raise exception 'aviso_diario_nuevo: no se ha encontrado el sitio'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('fn_aviso_diario_cuerpo(bigint,text[])'::regprocedure);
  if position('Descripción web' in d) = 0 then
    d := replace(d, $a$array['Código','Referencia','Descripción','Proveedor','Compra','Foto','Precio','']$a$, $b$array['Código','Referencia','Descripción','Familia','Proveedor','Compra','Foto','Precio','Descripción web','']$b$);
    d := replace(d, $a$array['Código','Referencia','Descripción','Proveedor','Compra','Foto','Precio']$a$, $b$array['Código','Referencia','Descripción','Familia','Proveedor','Compra','Foto','Precio','Descripción web']$b$);
    d := replace(d, $a$array['Artículo','Descripción','Fichero','Foto']$a$, $b$array['Artículo','Descripción','Fichero','Foto','Familia','Casilla Web','Descripción web']$b$);
    d := replace(d, $a$Cada artículo sale hasta que se marque.'$a$, $b$Si la familia no va a la web, hay que decidir si se sube. Cada artículo sale hasta que se marque.'$b$);
    if (length(d) - length(replace(d, 'Descripción web', ''))) <> 3 * length('Descripción web') then raise exception 'aviso_diario_cuerpo: no se ha encontrado el sitio'; end if;
    execute d;
  end if;
end $mig$;
