-- IMPORTAR UN PEDIDO DE PROVEEDOR desde su PDF o Excel (Rober, 4/12/2026: «en el caso de que nos llegara un pedido que no
-- estuviese metido en compras… actualmente lo estamos haciendo desde otra aplicación externa que nos pasa los PDFs a Excel…
-- pero no tiene la opción esa del desglose». «Sí, que cree el pedido en el ERP»).
--  · El navegador lee el documento (lector de «PDF a Excel» con los perfiles homologados, la IA si no hay perfil, o el Excel)
--    y llama a fn_compras_importar_pedido con sus líneas tal cual (referencia del proveedor, EAN, descripción, cantidad,
--    precio y descuento del documento).
--  · Cada línea se casa con nuestro artículo por la referencia del proveedor (o de otra ficha suya con el mismo NIF) o por el
--    EAN (fn_expositor_articulo). Las que casan van al pedido con el precio del documento.
--  · Las que no casan NO se pierden: pedido_proveedor_linea exige artículo, así que se guardan en pedido_proveedor_linea_sin_alta
--    y salen en el Excel de GeminisWin (en amarillo, como los componentes nuevos de un expositor) para darlas de alta al importar.
--  · El Excel del pedido sigue desglosando los expositores (fn_compras_desglosar_lineas).

create table if not exists public.pedido_proveedor_linea_sin_alta (
  tienda_terminal_codigo text not null,
  numero bigint not null,
  linea integer not null,
  referencia text,
  ean text,
  descripcion text check (length(descripcion) <= 60),
  cantidad numeric not null check (cantidad > 0),
  precio numeric,
  descuento_pct numeric not null default 0,
  igic_pct numeric not null default 0,
  primary key (tienda_terminal_codigo, numero, linea),
  foreign key (tienda_terminal_codigo, numero) references public.pedido_proveedor (tienda_terminal_codigo, numero) on delete cascade
);
comment on table public.pedido_proveedor_linea_sin_alta is
  'Líneas de un pedido importado (PDF/Excel del proveedor) cuyo artículo no está dado de alta: salen en el Excel de GeminisWin para darlas de alta.';

alter table public.pedido_proveedor_linea_sin_alta enable row level security;
revoke all on public.pedido_proveedor_linea_sin_alta from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'pedido_proveedor_linea_sin_alta_lee') then
    create policy pedido_proveedor_linea_sin_alta_lee on public.pedido_proveedor_linea_sin_alta for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')) or (select public.fn_puede('/pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'pedido_proveedor_linea_sin_alta_borra') then
    create policy pedido_proveedor_linea_sin_alta_borra on public.pedido_proveedor_linea_sin_alta for delete to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_pedido_proveedor_linea_sin_alta') then
    create trigger trg_auditoria_pedido_proveedor_linea_sin_alta after insert or update or delete on public.pedido_proveedor_linea_sin_alta
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- p_lineas: [{"ref": "...", "ean": "...", "descripcion": "...", "cantidad": N, "precio": N, "descuento": N}, ...]
-- Devuelve el pedido creado y, aparte, las líneas sin alta (para enseñarlas).
create or replace function public.fn_compras_importar_pedido(
  p_proveedor text,
  p_lineas jsonb,
  p_almacen text default null,
  p_observaciones text default null,
  p_tienda text default '01'
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_prov proveedor;
  v_almacen text;
  v_numero bigint;
  v_n int := 0;
  v_s int := 0;
  v_subtotal numeric := 0;
  v_igic numeric := 0;
  v_canon numeric := 0;
  v_sin jsonb := '[]'::jsonb;
  r record;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El documento no trae líneas.';
  end if;
  if jsonb_array_length(p_lineas) > 500 then raise exception 'Demasiadas líneas (máximo 500).'; end if;
  select * into v_prov from proveedor where codigo = p_proveedor;
  if not found then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  v_almacen := coalesce(nullif(p_almacen, ''), (select t.almacen_codigo from tienda_terminal t where t.codigo = p_tienda));
  if v_almacen is null then raise exception 'No se sabe en qué almacén se recibe el pedido: indica el almacén.'; end if;

  v_numero := fn_siguiente_numero(p_tienda, 'pedido_proveedor', '');
  insert into pedido_proveedor (tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, observaciones)
  values (p_tienda, v_numero, p_proveedor, v_almacen, 'pendiente',
          coalesce(nullif(btrim(p_observaciones), ''), 'Importado del documento del proveedor'));

  for r in
    select nullif(btrim(l.ref), '') ref, nullif(regexp_replace(coalesce(l.ean, ''), '\D', '', 'g'), '') ean,
           nullif(btrim(l.descripcion), '') descripcion, l.cantidad, l.precio, coalesce(l.descuento, 0) descuento, x.n
      from jsonb_array_elements(p_lineas) with ordinality x(j, n)
      cross join lateral jsonb_to_record(x.j) l(ref text, ean text, descripcion text, cantidad numeric, precio numeric, descuento numeric)
     where coalesce(l.cantidad, 0) > 0 and (nullif(btrim(l.ref), '') is not null or nullif(btrim(l.ean), '') is not null)
     order by x.n
  loop
    declare
      v_art text := fn_expositor_articulo(p_proveedor, r.ref, r.ean);
      a articulo;
      ap articulo_proveedor;
      v_precio numeric;
      v_dto numeric;
      v_canon_u numeric;
      v_sub numeric;
    begin
      if v_art is null then
        v_s := v_s + 1;
        insert into pedido_proveedor_linea_sin_alta (tienda_terminal_codigo, numero, linea, referencia, ean, descripcion, cantidad, precio, descuento_pct)
        values (p_tienda, v_numero, v_s, upper(r.ref), r.ean, left(upper(r.descripcion), 60), r.cantidad, r.precio, r.descuento);
        v_sin := v_sin || jsonb_build_object('ref', r.ref, 'ean', r.ean, 'descripcion', r.descripcion, 'cantidad', r.cantidad);
        continue;
      end if;
      select * into a from articulo where codigo_interno = v_art;
      select * into ap from articulo_proveedor where articulo_codigo = v_art and proveedor_codigo = p_proveedor;
      -- Precio y descuento: los del documento; si no trae precio, los de la ficha.
      if coalesce(r.precio, 0) > 0 then
        v_precio := r.precio;
        v_dto := r.descuento;
      else
        v_precio := coalesce(nullif(ap.coste_puro, 0), a.coste_puro, 0);
        v_dto := coalesce(ap.ultimo_descuento_pct, a.ultimo_descuento_compra_pct, 0);
      end if;
      v_canon_u := case when coalesce(v_prov.no_aplica_impuesto2, false) then 0 else coalesce(a.impuesto2_pct, 0) end;
      v_n := v_n + 1;
      insert into pedido_proveedor_linea (tienda_terminal_codigo, numero, linea, articulo_codigo, codigo_compra, descripcion,
                                          cantidad, total_unidades, total_unidades_bonificadas, unidades_por_caja, cajas_por_bulto,
                                          precio_compra, descuento_pct, coste_neto, igic_pct, canon)
      values (p_tienda, v_numero, v_n, v_art,
              coalesce(nullif(ap.codigo_compra, ''), r.ref, nullif(a.codigo_compra_habitual, ''), a.codigo_interno), a.descripcion,
              r.cantidad, r.cantidad, 0, coalesce(a.unidades_por_caja, 0), coalesce(a.cajas_por_bulto, 0),
              v_precio, v_dto, round(v_precio * (1 - v_dto / 100), 3), coalesce(a.igic_pct, 0), v_canon_u);
      v_sub := round(r.cantidad * v_precio * (1 - v_dto / 100), 3);
      v_subtotal := v_subtotal + v_sub;
      v_igic := v_igic + v_sub * coalesce(a.igic_pct, 0) / 100;
      v_canon := v_canon + v_canon_u * r.cantidad;
    end;
  end loop;

  if v_n + v_s = 0 then raise exception 'Ninguna línea válida (referencia o EAN y cantidad mayor que cero).'; end if;

  v_subtotal := round(v_subtotal, 2);
  v_igic := round(v_igic, 2);
  v_canon := round(v_canon, 2);
  update pedido_proveedor
     set subtotal = v_subtotal, total_descuento = 0, base_imponible = v_subtotal, total_igic = v_igic, total_gastos = 0,
         total_canon = v_canon, total = round(v_subtotal + v_canon + v_igic, 2), total_a_pagar_proveedor = round(v_subtotal + v_canon + v_igic, 2)
   where tienda_terminal_codigo = p_tienda and numero = v_numero;

  return jsonb_build_object('tienda', p_tienda, 'numero', v_numero, 'proveedor', p_proveedor, 'lineas', v_n,
                            'sin_alta', v_sin, 'total', round(v_subtotal + v_canon + v_igic, 2));
end $$;
revoke all on function public.fn_compras_importar_pedido(text, jsonb, text, text, text) from public, anon;
grant execute on function public.fn_compras_importar_pedido(text, jsonb, text, text, text) to authenticated;

-- El Excel de GeminisWin del pedido: además de sus líneas, las sin alta (marcadas «nuevo» → amarillo).
create or replace function public.fn_compras_pedido_excel_gw(p_tienda text, p_numero bigint)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'tienda', p.tienda_terminal_codigo,
    'numero', p.numero,
    'fecha', to_char(p.fecha_hora at time zone 'Atlantic/Canary', 'YYYY-MM-DD'),
    'proveedor', p.proveedor_codigo,
    'proveedor_nombre', pr.nombre,
    'almacen', p.almacen_codigo,
    'estado', p.estado,
    'lineas', coalesce((
      select jsonb_agg(x.j order by x.o, x.linea) from (
        select 0 o, l.linea, jsonb_build_object(
               'ean', coalesce(nullif(a.codigo_barras_principal, ''),
                               (select b.codigo_barras from articulo_codigo_barras b
                                 where b.articulo_codigo = l.articulo_codigo and coalesce(b.unidades_por_codigo, 1) <= 1
                                 order by (b.proveedor_codigo = p.proveedor_codigo) desc nulls last, b.id limit 1), ''),
               'marca', coalesce(a.marca_codigo, ''),
               'ref', coalesce(nullif(l.codigo_compra, ''), ''),
               'descripcion', coalesce(l.descripcion, a.descripcion, ''),
               'cajas', case when coalesce(l.unidades_por_caja, 0) > 1 and mod(l.cantidad, l.unidades_por_caja) = 0
                             then l.cantidad / l.unidades_por_caja end,
               'uds_caja', case when coalesce(l.unidades_por_caja, 0) > 1 then l.unidades_por_caja end,
               'unidades', l.cantidad,
               'precio', l.precio_compra,
               'descuento', coalesce(l.descuento_pct, 0),
               'igic', coalesce(l.igic_pct, 0),
               'importe', round(l.cantidad * l.precio_compra * (1 - coalesce(l.descuento_pct, 0) / 100), 2),
               'familia', coalesce(a.familia_codigo, ''),
               'articulo', l.articulo_codigo) j
          from pedido_proveedor_linea l
          left join articulo a on a.codigo_interno = l.articulo_codigo
         where l.tienda_terminal_codigo = p.tienda_terminal_codigo and l.numero = p.numero
        union all
        select 1, s.linea, jsonb_build_object(
               'ean', coalesce(s.ean, ''), 'marca', '', 'ref', coalesce(s.referencia, ''), 'descripcion', coalesce(s.descripcion, ''),
               'cajas', null, 'uds_caja', null, 'unidades', s.cantidad, 'precio', s.precio,
               'descuento', s.descuento_pct, 'igic', s.igic_pct,
               'importe', round(s.cantidad * coalesce(s.precio, 0) * (1 - s.descuento_pct / 100), 2),
               'familia', '', 'articulo', null, 'nuevo', true)
          from pedido_proveedor_linea_sin_alta s
         where s.tienda_terminal_codigo = p.tienda_terminal_codigo and s.numero = p.numero) x), '[]'::jsonb)
  )
  from pedido_proveedor p
  left join proveedor pr on pr.codigo = p.proveedor_codigo
  where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero
$function$;

-- Vista previa antes de crear el pedido: qué artículo nuestro casa con cada línea y si es un expositor que se desglosará.
create or replace function public.fn_compras_importar_casar(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select case when not fn_puede('/gestor-pedidos-proveedor') then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_object(
           'n', x.n, 'articulo', m.art, 'descripcion', a.descripcion,
           'expositor', (select e.referencia from compra_expositor e
                          where e.articulo_codigo = m.art or fn_ref_normal(e.referencia) = fn_ref_normal(x.j->>'ref')
                          order by (e.articulo_codigo = m.art) desc nulls last limit 1))
         order by x.n), '[]'::jsonb) end
    from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) with ordinality x(j, n)
    cross join lateral (select fn_expositor_articulo(p_proveedor, x.j->>'ref', nullif(regexp_replace(coalesce(x.j->>'ean', ''), '\D', '', 'g'), '')) art) m
    left join articulo a on a.codigo_interno = m.art
$$;
revoke all on function public.fn_compras_importar_casar(text, jsonb) from public, anon;
grant execute on function public.fn_compras_importar_casar(text, jsonb) to authenticated;
