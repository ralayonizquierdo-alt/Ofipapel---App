-- Pedido desde el ALBARÁN, para Comercial del Sur / Liderpapel (proveedor 08010 «Cial-Sur»). Rober, 23/12/2026.
-- El albarán llega a compras@ como PDF adjunto (lo descarga un agente desde el aviso «entregado a la agencia») y
-- E-milio lo guarda. Con esta regla el ERP crea el pedido desde ese albarán. La factura solo se archiva.
--   · Orden para casar cada línea (Rober): RE- + referencia · referencia · código del distribuidor · código de barras.
--     Si una referencia vale para varios artículos desempata el código de barras; si no lo hay, la variante de color
--     (el código largo que empieza como el padre). Siempre que hubo que desempatar queda un aviso.
--   · Las búsquedas por referencia son SOLO entre las referencias de compra del proveedor: el código del distribuidor
--     (16445…) coincide por casualidad con códigos internos de otros artículos.
--   · No duplica: si el albarán ya está en una compra de GeminisWin (copia del ERP), no crea nada y lo dice.
--   · Familia de los artículos nuevos: por parecido (la propone la IA y se revisa), no una fija como en Integral.
--   · «automatico»: el repaso solo crea pedidos sin que nadie lo pida para los proveedores que lo tengan activado.

alter table compra_proveedor_factura_pedido
  add column if not exists documento_tipo text not null default 'factura' check (documento_tipo in ('factura', 'albaran')),
  add column if not exists casar_modo text not null default 'prefijo' check (casar_modo in ('prefijo', 'orden')),
  add column if not exists automatico boolean not null default false;

insert into compra_proveedor_factura_pedido (proveedor_codigo, activo, prefijo_sobrepedido, prefijo_articulo, documento_tipo, casar_modo, automatico, nota)
values ('08010', true, 'RE-', '', 'albaran', 'orden', true,
        'Comercial del Sur / Liderpapel: el pedido se crea desde el albarán; la factura solo se archiva. Casar: RE-+ref, ref, código del distribuidor, código de barras.')
on conflict (proveedor_codigo) do update
  set activo = true, documento_tipo = 'albaran', casar_modo = 'orden', automatico = true, prefijo_articulo = '', nota = excluded.nota, actualizado_en = now();

create or replace function fn_compras_articulo_casar_orden(p_proveedor text, p_ref text, p_codigo text, p_ean text)
returns table (articulo text, por text, aviso text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_ref text := upper(btrim(coalesce(p_ref, '')));
  v_cod text := upper(btrim(coalesce(p_codigo, '')));
  v_e text := nullif(regexp_replace(coalesce(p_ean, ''), '\D', '', 'g'), '');
  v_eans text[] := '{}';
  v_c text[];
  v_x text[];
  v_paso text;
  v_art text;
  v_aviso text;
  p record;
begin
  if v_e is not null then
    select coalesce(array_agg(distinct q.art), '{}') into v_eans from (
      select a.codigo_interno art from articulo a where a.codigo_barras_principal in (v_e, ltrim(v_e, '0'))
      union select b.articulo_codigo from articulo_codigo_barras b where b.codigo_barras in (v_e, ltrim(v_e, '0'))
      union select r.articulo_codigo from articulo_ean_erp r where r.ean in (v_e, ltrim(v_e, '0'))) q;
  end if;

  for p in select * from (values (1, 'RE- + referencia', case when v_ref <> '' then 'RE-' || v_ref end),
                                 (2, 'referencia', nullif(v_ref, '')),
                                 (3, 'código del distribuidor', nullif(v_cod, ''))) t(n, paso, codigo) where t.codigo is not null order by n loop
    select array_agg(distinct ap.articulo_codigo) into v_c
      from articulo_proveedor ap
     where upper(coalesce(ap.codigo_compra, '')) collate "C" = p.codigo collate "C"
       and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor));
    if v_c is not null then v_paso := p.paso; exit; end if;
  end loop;
  if v_c is null and cardinality(v_eans) > 0 then v_c := v_eans; v_paso := 'código de barras'; end if;
  if v_c is null then return query select null::text, null::text, null::text; return; end if;

  if cardinality(v_c) = 1 then
    v_art := v_c[1];
  else
    -- 1.º el código de barras
    select array_agg(x) into v_x from unnest(v_c) x where x = any (v_eans);
    if cardinality(coalesce(v_x, '{}')) = 1 then
      v_art := v_x[1];
      v_aviso := format('%s vale para %s artículos (%s): se ha cogido el %s por el código de barras', v_paso, cardinality(v_c), array_to_string(v_c, ', '), v_art);
    else
      -- 2.º fuera los dados de baja y los padres de variantes (el código largo que empieza como otro es la variante)
      select array_agg(x) into v_x from unnest(v_c) x join articulo a on a.codigo_interno = x where a.fecha_baja is null;
      v_x := coalesce(v_x, v_c);
      select array_agg(x) into v_x from unnest(v_x) x where not exists (select 1 from unnest(v_x) y where y <> x and y like x || '%');
      if cardinality(v_x) = 1 then
        v_art := v_x[1];
        v_aviso := format('%s vale para %s artículos (%s): se ha cogido el %s, que es la variante', v_paso, cardinality(v_c), array_to_string(v_c, ', '), v_art);
      else
        -- 3.º el de la última compra a este proveedor; queda avisado para que se compruebe
        select ap.articulo_codigo into v_art from articulo_proveedor ap
         where ap.articulo_codigo = any (v_x) and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
         order by ap.ultima_compra_fecha desc nulls last, ap.articulo_codigo limit 1;
        v_art := coalesce(v_art, v_x[1]);
        v_aviso := format('%s vale para %s artículos (%s) y no se ha podido desempatar: se ha cogido el %s, el de la última compra. COMPRUÉBALO', v_paso, cardinality(v_c), array_to_string(v_c, ', '), v_art);
      end if;
    end if;
  end if;

  if v_aviso is null and cardinality(v_eans) > 0 and not (v_art = any (v_eans)) then
    v_aviso := format('casado por %s con el %s, pero el código de barras %s está en otro artículo (%s)', v_paso, v_art, v_e, array_to_string(v_eans, ', '));
  end if;
  return query select v_art, v_paso, v_aviso;
end $$;
revoke all on function fn_compras_articulo_casar_orden(text, text, text, text) from public, anon;
grant execute on function fn_compras_articulo_casar_orden(text, text, text, text) to authenticated, service_role;

-- La función que crea el pedido ya existe (20261223a…t): se le añaden el albarán y el orden de búsqueda sin reescribirla.
-- Cada cambio comprueba que ha encontrado su sitio; si no, falla y no se aplica nada.
do $mig$
declare d text; o text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = 'fn_compras_factura_a_pedido';
  if position('casar_modo' in d) > 0 then return; end if; -- ya aplicado

  o := d; d := replace(d, E'  r record;\nbegin', E'  r record;\n  v_gw_ofi text;\n  v_gw_num bigint;\n  v_alb boolean := false;\nbegin');
  if d = o then raise exception 'parche 1'; end if;

  o := d; d := replace(d, $a$  if v_fnum is null then raise exception 'Falta el número de la factura.'; end if;$a$,
$b$  v_alb := g.documento_tipo = 'albaran';
  if v_fnum is null then raise exception 'Falta el número %.', case when v_alb then 'del albarán' else 'de la factura' end; end if;
  if v_alb then v_fnum := 'ALB ' || v_fnum; end if;$b$);
  if d = o then raise exception 'parche 2'; end if;

  o := d; d := replace(d, 'select x.n::int n, fn_compras_ref_factura(', $b$select x.n::int n, nullif(btrim(l.codigo), '') codigo, fn_compras_ref_factura($b$);
  if d = o then raise exception 'parche 3'; end if;
  o := d; d := replace(d, 'l(ref_larga text, ref text, ean text,', 'l(codigo text, ref_larga text, ref text, ean text,');
  if d = o then raise exception 'parche 4'; end if;

  o := d; d := replace(d, E'  select coalesce(sum(importe), 0) into v_calc from _fl;\n',
$b$  create temp table _m on commit drop as
  select f.n, c.articulo, c.aviso
    from _fl f left join lateral fn_compras_articulo_casar_orden(p_proveedor, f.ref, f.codigo, f.ean) c on g.casar_modo = 'orden';

  -- No duplicar: si el albarán ya está en una compra de GeminisWin (copia del ERP), no se crea nada.
  if v_alb and not coalesce((p_factura->>'forzar')::boolean, false) then
    select g2.oficina, g2.numero into v_gw_ofi, v_gw_num
      from gw_pedido_proveedor g2
     where g2.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor)) and not coalesce(g2.abono, false)
       and g2.fecha_hora >= coalesce(v_ffecha, current_date) - 5 and g2.fecha_hora < coalesce(v_ffecha, current_date) + 21
       and ((regexp_replace(v_fnum, '\D', '', 'g') <> ''
             and ltrim(regexp_replace(coalesce(g2.numero_albaran, ''), '\D', '', 'g'), '0') = ltrim(regexp_replace(v_fnum, '\D', '', 'g'), '0'))
         or (select count(*) from _fl f join _m m on m.n = f.n
              where f.cantidad > 0 and m.articulo is not null
                and exists (select 1 from gw_pedido_proveedor_linea l
                             where l.oficina = g2.oficina and l.numero = g2.numero and l.articulo_codigo = m.articulo and l.cantidad = f.cantidad))
            >= greatest(1, ceil(0.8 * (select count(*) from _fl where cantidad > 0))))
     order by g2.fecha_hora limit 1;
    if v_gw_num is not null then
      return jsonb_build_object('ok', true, 'repetida', true, 'en_gw', true, 'tienda', v_gw_ofi, 'numero', v_gw_num,
        'mensaje', format('Ese albarán ya está en GeminisWin, en la compra %s-%s (copia del ERP): no se crea otro pedido.', v_gw_ofi, v_gw_num));
    end if;
  end if;

  select coalesce(sum(importe), 0) into v_calc from _fl;
$b$);
  if d = o then raise exception 'parche 5'; end if;

  o := d; d := replace(d, $a$insert into pedido_proveedor (orden_lineas, tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, numero_factura_proveedor_externo, fecha_factura, observaciones)
  values ('documento', p_tienda, v_numero, p_proveedor, '04', 'pendiente', v_fnum, v_ffecha,
          format('Creado desde la factura %s%s del proveedor: revisar antes de pasarlo a GeminisWin', v_fnum, coalesce(' del ' || to_char(v_ffecha, 'DD/MM/YYYY'), '')));$a$,
$b$insert into pedido_proveedor (orden_lineas, tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, numero_factura_proveedor_externo, fecha_factura, numero_albaran_proveedor, observaciones)
  values ('documento', p_tienda, v_numero, p_proveedor, '04', 'pendiente', case when not v_alb then v_fnum end, case when not v_alb then v_ffecha end,
          case when v_alb then substr(v_fnum, 5) end,
          format('Creado desde %s %s%s del proveedor: revisar antes de pasarlo a GeminisWin', case when v_alb then 'el albarán' else 'la factura' end,
                 case when v_alb then substr(v_fnum, 5) else v_fnum end, coalesce(' del ' || to_char(v_ffecha, 'DD/MM/YYYY'), '')));$b$);
  if d = o then raise exception 'parche 6'; end if;

  o := d; d := replace(d, 'v_art text := fn_compras_articulo_ref_prefijo(p_proveedor, r.ref, r.ean, r.descripcion);',
    $b$v_art text := case when g.casar_modo = 'orden' then (select m.articulo from _m m where m.n = r.n)
                         else fn_compras_articulo_ref_prefijo(p_proveedor, r.ref, r.ean, r.descripcion) end;$b$);
  if d = o then raise exception 'parche 7'; end if;

  o := d; d := replace(d, 'select * into ap from articulo_proveedor where articulo_codigo = v_art and proveedor_codigo = p_proveedor;',
    'select * into ap from articulo_proveedor where articulo_codigo = v_art and proveedor_codigo = p_proveedor order by (upper(btrim(codigo_compra)) = upper(r.ref)) desc limit 1;');
  if d = o then raise exception 'parche 8'; end if;

  o := d; d := replace(d, $a$  if v_n + v_s = 0 then raise exception 'La factura no trae ninguna línea de artículo.'; end if;$a$,
$b$  if v_n + v_s = 0 then raise exception 'El documento no trae ninguna línea de artículo.'; end if;
  select v_avisos || coalesce(jsonb_agg(jsonb_build_object('ref', f.ref, 'aviso', m.aviso) order by f.n), '[]'::jsonb) into v_avisos
    from _fl f join _m m on m.n = f.n where m.aviso is not null and f.cantidad > 0;$b$);
  if d = o then raise exception 'parche 9'; end if;

  execute d;
end $mig$;

-- Familia de los artículos nuevos: si el proveedor no tiene una fija (familia_nuevo), vale la que propone la IA por parecido.
do $mig$
declare d text; o text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.proname = 'fn_compras_precio_venta_familias';
  if position('v2.tipo = ''nuevo'' and v_nuevo is not null' in d) > 0 then return; end if;
  o := d; d := replace(d, $a$when v2.tipo = 'nuevo' then v_nuevo$a$, $b$when v2.tipo = 'nuevo' and v_nuevo is not null then v_nuevo$b$);
  if d = o then raise exception 'parche familias 1'; end if;
  o := d; d := replace(d, $a$case when v2.tipo = 'nuevo' or v_sobre is not null$a$, $b$case when (v2.tipo = 'nuevo' and v_nuevo is not null) or v_sobre is not null$b$);
  if d = o then raise exception 'parche familias 2'; end if;
  execute d;
end $mig$;
