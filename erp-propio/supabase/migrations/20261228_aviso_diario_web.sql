-- Aviso diario por correo: dos apartados nuevos sobre la web (Rober, 28/12/2026), para el aviso de Luis.
--  · web_sin_marcar: artículos nuevos con una compra ya liquidada en GeminisWin (estado 7 de la copia del ERP) que siguen sin
--    la casilla Web (WEBPUBLIC). Se mira la compra liquidada real, no la «última compra» de la ficha: en los sobrepedidos
--    viene copiada de la ficha 00003 y engaña. Fuera: sobrepedidos (00003… o RE-), Integral/Mándatelo (50403) salvo los
--    obsequios de la familia 055050, artículos de baja o con fecha de baja web. Arriba los que no tienen foto o precio:
--    «no marcar todavía».
--  · web_sin_compra: artículos nuevos con la casilla Web y sin ninguna compra liquidada (sobrepedidos incluidos).
-- «Nuevos» = dados de alta desde aviso_diario.web_desde (el día en que se activa), para que el primer correo no salga con todo
-- lo antiguo. Estos apartados NO se dan por avisados: cada artículo sale cada día hasta que se arregla. Si están vacíos no
-- aparecen en el correo. Solo lee la copia: no toca GeminisWin ni la web.

alter table public.aviso_diario add column if not exists web_desde date;

create or replace function public.fn_aviso_diario_web(p_aviso bigint, p_seccion text)
returns table (clave text, fila text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with a as (
    select coalesce(web_desde, (now() at time zone 'Atlantic/Canary')::date) desde from aviso_diario where id = p_aviso
  ), liq as (
    select distinct on (l.articulo_codigo) l.articulo_codigo art, l.codigo_compra ref, p.proveedor_codigo prov,
           p.oficina || '-' || p.numero compra
      from gw_pedido_proveedor_linea l
      join gw_pedido_proveedor p on p.oficina = l.oficina and p.numero = l.numero
     where p.estado_pedido = 7 and not coalesce(p.abono, false) and l.articulo_codigo is not null
       and (p_seccion = 'web_sin_compra' or (p.proveedor_codigo <> '50403' or exists (
             select 1 from articulo x where x.codigo_interno = l.articulo_codigo and x.familia_codigo like '055050%')))
     order by l.articulo_codigo, p.fecha_l desc nulls last, p.numero desc
  ), x as (
    select ar.codigo_interno, coalesce(liq.ref, ar.codigo_compra_habitual) ref, ar.descripcion,
           coalesce(liq.prov, ar.proveedor_habitual_codigo) prov, liq.compra,
           (ar.imagen_url is not null or exists (select 1 from foto_articulo_nuevo f where f.articulo_codigo = ar.codigo_interno
             and f.estado in ('escrita', 'ya_tenia'))) foto, coalesce(ar.pvp, 0) > 0 precio
      from articulo ar cross join a
      left join liq on liq.art = ar.codigo_interno
     where ar.fecha_alta >= a.desde
       and ar.fecha_baja is null and ar.web_fecha_baja is null
       and case p_seccion
             when 'web_sin_marcar' then not coalesce(ar.web_publicado, false) and liq.art is not null
                  and ar.codigo_interno not like '00003%'
                  and upper(coalesce(liq.ref, '')) not like 'RE-%' and upper(coalesce(ar.codigo_compra_habitual, '')) not like 'RE-%'
             when 'web_sin_compra' then coalesce(ar.web_publicado, false) and not exists (
                  select 1 from gw_pedido_proveedor_linea l join gw_pedido_proveedor p on p.oficina = l.oficina and p.numero = l.numero
                   where l.articulo_codigo = ar.codigo_interno and p.estado_pedido = 7 and not coalesce(p.abono, false))
             else false end
  )
  select x.codigo_interno,
         format('<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td>%s</td><td align="center">%s</td><td align="center">%s</td>%s</tr>',
                x.codigo_interno, replace(replace(coalesce(x.ref, ''), '&', '&amp;'), '<', '&lt;'),
                replace(replace(coalesce(x.descripcion, ''), '&', '&amp;'), '<', '&lt;'),
                replace(replace(coalesce(v.nombre, x.prov, ''), '&', '&amp;'), '<', '&lt;'), coalesce(x.compra, '—'),
                case when x.foto then 'Sí' else '<b style="color:#c62828">No</b>' end,
                case when x.precio then 'Sí' else '<b style="color:#c62828">No</b>' end,
                case when p_seccion = 'web_sin_marcar' then
                  case when x.foto and x.precio then '<td style="color:#1b5e20">Listo para marcar</td>'
                       else '<td style="color:#c62828"><b>No marcar todavía</b></td>' end
                else '' end)
    from x left join proveedor v on v.codigo = x.prov
   order by (x.foto and x.precio), x.codigo_interno
$$;
revoke all on function public.fn_aviso_diario_web(bigint, text) from public, anon, authenticated;

-- Cuerpo del correo, separado del envío para poder enseñar una prueba con otros apartados.
create or replace function public.fn_aviso_diario_cuerpo(p_aviso bigint, p_secciones text[] default null, out html text, out total integer)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare a aviso_diario; s text; v_filas text; v_n integer; v_web boolean;
begin
  html := ''; total := 0;
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  foreach s in array coalesce(p_secciones, a.secciones) loop
    v_web := s in ('web_sin_marcar', 'web_sin_compra');
    if v_web then select string_agg(n.fila, ''), count(*) into v_filas, v_n from fn_aviso_diario_web(a.id, s) n;
    else select string_agg(n.fila, ''), count(*) into v_filas, v_n from fn_aviso_diario_nuevo(a.id, s) n; end if;
    total := total + v_n;
    if v_web and v_n = 0 then continue; end if;  -- si no hay ninguno, el apartado no sale
    html := html || format('<h3 style="margin:18px 0 6px;color:#1b5e20">%s (%s)</h3>',
      case s when 'articulos_nuevos' then 'Artículos nuevos, liquidados y con stock' when 'pedidos_liquidados' then 'Pedidos liquidados en GeminisWin'
             when 'web_sin_marcar' then 'Artículos nuevos liquidados sin marcar para la web'
             when 'web_sin_compra' then 'En la web sin haberse comprado' else 'Imágenes nuevas de producto' end, v_n);
    if s = 'web_sin_marcar' then
      html := html || '<p style="color:#555;font-size:12px;margin:0 0 6px">Compra ya liquidada en GeminisWin y sin la casilla Web en la ficha. Los que no tienen foto o precio van arriba: no marcarlos todavía. Cada artículo sale hasta que se marque.</p>';
    elsif s = 'web_sin_compra' then
      html := html || '<p style="color:#555;font-size:12px;margin:0 0 6px">Con la casilla Web marcada y sin ninguna compra liquidada (sobrepedidos incluidos).</p>';
    end if;
    if v_n = 0 then html := html || '<p style="color:#666">Nada nuevo.</p>';
    else html := html || '<table cellpadding="5" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ccc;font-size:13px"><tr style="background:#eef5ee">' ||
      case s when 'articulos_nuevos' then '<th>Código</th><th>Descripción</th><th>Stock</th><th>Compra</th>'
             when 'pedidos_liquidados' then '<th>Compra</th><th>Proveedor</th><th>Liquidado</th><th>Total</th><th>Factura</th>'
             when 'web_sin_marcar' then '<th>Código</th><th>Referencia</th><th>Descripción</th><th>Proveedor</th><th>Compra</th><th>Foto</th><th>Precio</th><th></th>'
             when 'web_sin_compra' then '<th>Código</th><th>Referencia</th><th>Descripción</th><th>Proveedor</th><th>Compra</th><th>Foto</th><th>Precio</th>'
             else '<th>Artículo</th><th>Descripción</th><th>Fichero</th><th>Foto</th>' end || '</tr>' || v_filas || '</table>';
    end if;
  end loop;
  html := '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222"><p>Buenos días. Esto es lo nuevo desde el último aviso.</p>' || html ||
          '<p style="color:#888;font-size:12px;margin-top:18px">Aviso diario «' || a.nombre || '» de Virgilio (ERP de Ofipapel). Los datos salen de la copia de GeminisWin que tiene el ERP. Para cambiarlo o quitarlo, pídeselo a NEXA.</p></div>';
end $$;
revoke all on function public.fn_aviso_diario_cuerpo(bigint, text[]) from public, anon, authenticated;

create or replace function public.fn_aviso_diario_enviar(p_aviso bigint, p_marcar boolean, p_para text[] default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a aviso_diario; s text; c record; v_local timestamp := now() at time zone 'Atlantic/Canary'; v_dest text;
begin
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  select * into c from fn_aviso_diario_cuerpo(a.id);
  if p_marcar then
    foreach s in array a.secciones loop
      if s not in ('web_sin_marcar', 'web_sin_compra') then  -- los de la web salen hasta que se arreglan
        insert into aviso_diario_dado (aviso_id, seccion, clave) select a.id, s, n.clave from fn_aviso_diario_nuevo(a.id, s) n on conflict do nothing;
      end if;
    end loop;
  end if;
  foreach v_dest in array coalesce(p_para, a.para) loop
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_dest, a.nombre || ' · ' || to_char(v_local, 'DD/MM') || ' · ' || case when c.total = 0 then 'sin novedades' else c.total || ' novedades' end, c.html, 'aviso_diario',
            coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
  end loop;
  return c.total;
end $$;

-- fn_aviso_diario_poner acepta los dos apartados nuevos y, al ponerlos, fija desde cuándo cuentan como nuevos.
do $$
declare v_def text := pg_get_functiondef('public.fn_aviso_diario_poner(text, text, text[], text)'::regprocedure);
begin
  if v_def like '%web_sin_marcar%' then return; end if;
  v_def := replace(v_def, $a$x not in ('articulos_nuevos', 'pedidos_liquidados', 'imagenes_nuevas')$a$,
                          $a$x not in ('articulos_nuevos', 'pedidos_liquidados', 'imagenes_nuevas', 'web_sin_marcar', 'web_sin_compra')$a$);
  v_def := replace(v_def, $a$Apartados que sé mandar: articulos_nuevos, pedidos_liquidados, imagenes_nuevas.$a$,
                          $a$Apartados que sé mandar: articulos_nuevos, pedidos_liquidados, imagenes_nuevas, web_sin_marcar, web_sin_compra.$a$);
  v_def := replace(v_def, $a$  if v_nuevo then$a$,
                          $a$  update aviso_diario set web_desde = coalesce(web_desde, (now() at time zone 'Atlantic/Canary')::date)
   where id = v_id and secciones && array['web_sin_marcar', 'web_sin_compra'];
  if v_nuevo then$a$);
  execute v_def;
end $$;
