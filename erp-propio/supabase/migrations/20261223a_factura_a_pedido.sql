-- Pedido a proveedor creado desde su FACTURA (Rober, 20/12/2026). Primer proveedor: Integral Informática (50403).
-- «Le hacemos pedidos todos los días… me llegan las facturas por mail… E-milio debe identificarla y crear un nuevo
-- pedido en el ERP». El pedido NO existe antes: se crea desde la factura.
-- Reglas de Rober:
--  · La referencia del proveedor casa con nuestro artículo como «RE-»+ref (sobrepedido 00003), «C-»+ref o la ref sola.
--    Si casa con un sobrepedido y con un artículo normal, gana el normal.
--  · Lo que no casa es artículo nuevo: se aparta (pedido_proveedor_linea_sin_alta) y sale en amarillo en el Excel.
--  · Sobrepedidos: PVP = PVP recomendado de la factura (con IGIC); tarifas 1 a 5 = ese PVP sin IGIC; tarifa 6 = ese
--    precio con un descuento según el beneficio del artículo (tres tramos); código de barras el de la factura y
--    familia la de sobrepedidos. Esto se deja CALCULADO en una hoja: en GeminisWin lo pone Gemma.
--  · Si las líneas no suman la base de la factura, se AVISA y no se crea nada (nunca se ajusta).
-- No escribe en GeminisWin. No cambia fichas de artículo del ERP.

-- 1) Reglas por proveedor ------------------------------------------------------------------------------------------
create table if not exists public.compra_proveedor_factura_pedido (
  proveedor_codigo text primary key,
  activo boolean not null default true,
  prefijo_sobrepedido text not null default 'RE-',
  prefijo_articulo text not null default 'C-',
  refs_no_articulo text[] not null default '{}',   -- líneas de la factura que no son artículos ni gasto (avisos)
  refs_gasto text[] not null default '{}',         -- líneas que son gasto del pedido (portes)
  familia_sobrepedido text,
  t6_margen_bajo numeric(5,2) not null default 20, -- beneficio por debajo de esto → descuento bajo
  t6_margen_alto numeric(5,2) not null default 35, -- beneficio por encima de esto → descuento alto
  t6_dto_bajo numeric(5,2) not null default 5,
  t6_dto_medio numeric(5,2) not null default 10,
  t6_dto_alto numeric(5,2) not null default 15,
  nota text,
  actualizado_en timestamptz not null default now()
);
alter table public.compra_proveedor_factura_pedido enable row level security;
revoke all on public.compra_proveedor_factura_pedido from anon;
grant select, insert, update, delete on public.compra_proveedor_factura_pedido to authenticated;

-- 2) Qué factura dio qué pedido (y las que no cuadraron) --------------------------------------------------------------
create table if not exists public.compra_factura_pedido (
  id bigint generated always as identity primary key,
  proveedor_codigo text not null,
  factura_numero text not null,
  factura_fecha date,
  base_factura numeric(12,2),
  total_factura numeric(12,2),
  base_calculada numeric(12,2),
  estado text not null check (estado in ('creado', 'descuadre')),
  tienda_terminal_codigo text,
  numero bigint,
  documento_id bigint,
  resumen jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now(),
  unique (proveedor_codigo, factura_numero)
);
alter table public.compra_factura_pedido enable row level security;
revoke all on public.compra_factura_pedido from anon;
grant select on public.compra_factura_pedido to authenticated;

-- 3) Hoja de precios de venta del pedido (sobrepedidos y nuevos) ------------------------------------------------------
create table if not exists public.pedido_proveedor_precio_venta (
  tienda_terminal_codigo text not null,
  numero bigint not null,
  orden int not null,
  tipo text not null check (tipo in ('sobrepedido', 'nuevo')),
  referencia text,
  articulo_codigo text,
  ean text,
  descripcion text,
  familia_codigo text,
  igic_pct numeric(5,2),
  coste numeric(12,3),
  pvp_recomendado numeric(12,2),
  pvp_actual numeric(12,3),
  tarifa_1_5 numeric(12,2),
  tarifa_6 numeric(12,2),
  dto_t6_pct numeric(5,2),
  margen_pct numeric(6,2),
  cambia boolean not null default false,
  aviso text,
  primary key (tienda_terminal_codigo, numero, orden)
);
alter table public.pedido_proveedor_precio_venta enable row level security;
revoke all on public.pedido_proveedor_precio_venta from anon;
grant select on public.pedido_proveedor_precio_venta to authenticated;

do $$
declare t text;
begin
  if not exists (select 1 from pg_policy where polname = 'compra_proveedor_factura_pedido_todo') then
    create policy compra_proveedor_factura_pedido_todo on public.compra_proveedor_factura_pedido for all to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor'))) with check ((select fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'compra_factura_pedido_lee') then
    create policy compra_factura_pedido_lee on public.compra_factura_pedido for select to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policy where polname = 'pedido_proveedor_precio_venta_lee') then
    create policy pedido_proveedor_precio_venta_lee on public.pedido_proveedor_precio_venta for select to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')));
  end if;
  foreach t in array array['compra_proveedor_factura_pedido', 'compra_factura_pedido', 'pedido_proveedor_precio_venta'] loop
    if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_' || t) then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.fn_auditoria_trigger()', 'trg_auditoria_' || t, t);
    end if;
  end loop;
end $$;

insert into public.compra_proveedor_factura_pedido (proveedor_codigo, refs_no_articulo, refs_gasto, familia_sobrepedido, nota)
values ('50403', array['TICKETRMA'], array['PORTES'], '052510',
        'Integral Informática: el pedido se crea desde la factura. Sobrepedidos en «Códigos de Servicios», como los que ya hay.')
on conflict (proveedor_codigo) do nothing;

-- 4) Qué artículo nuestro es una referencia del proveedor, con los prefijos ------------------------------------------
create or replace function public.fn_compras_articulo_ref_prefijo(p_proveedor text, p_ref text, p_ean text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with regla as (select * from compra_proveedor_factura_pedido where proveedor_codigo = p_proveedor),
       ref as (select upper(btrim(coalesce(p_ref, ''))) r)
  select coalesce(
    (select ap.articulo_codigo
       from articulo_proveedor ap join articulo a on a.codigo_interno = ap.articulo_codigo, regla, ref
      where ref.r <> '' and ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
        and upper(btrim(ap.codigo_compra)) in (ref.r, upper(regla.prefijo_articulo) || ref.r, upper(regla.prefijo_sobrepedido) || ref.r)
      order by (ap.articulo_codigo not like '00003%') desc,   -- el artículo normal gana al sobrepedido
               coalesce(a.activo, true) desc, (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo
      limit 1),
    fn_expositor_articulo(p_proveedor, p_ref, p_ean))
$$;
revoke all on function public.fn_compras_articulo_ref_prefijo(text, text, text) from public, anon;
grant execute on function public.fn_compras_articulo_ref_prefijo(text, text, text) to authenticated, service_role;

-- 5) De la factura al pedido -------------------------------------------------------------------------------------------
-- p_factura: { numero, fecha (AAAA-MM-DD), base, total,
--              lineas: [ { ref, ean, descripcion, cantidad, precio, dto1, dto2, importe, igic, pvpr } ] }
create or replace function public.fn_compras_factura_a_pedido(p_proveedor text, p_factura jsonb, p_documento bigint default null, p_tienda text default '01')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  g compra_proveedor_factura_pedido;
  v_fnum text := nullif(btrim(p_factura->>'numero'), '');
  v_ffecha date := nullif(p_factura->>'fecha', '')::date;
  v_base numeric := nullif(p_factura->>'base', '')::numeric;
  v_total numeric := nullif(p_factura->>'total', '')::numeric;
  v_calc numeric := 0;
  v_gastos numeric := 0;
  v_gastos_igic numeric := 0;
  v_numero bigint;
  v_n int := 0;
  v_s int := 0;
  v_o int := 0;
  v_sub numeric := 0;
  v_igic numeric := 0;
  v_sobre int := 0;
  v_avisos jsonb := '[]'::jsonb;
  v_previo compra_factura_pedido;
  v_tot numeric;
  r record;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.';
  end if;
  p_proveedor := fn_proveedor_vigente(p_proveedor);
  select * into g from compra_proveedor_factura_pedido where proveedor_codigo = p_proveedor and activo;
  if not found then
    raise exception 'El proveedor % no tiene activada la creación de pedidos desde la factura. Se activa en compra_proveedor_factura_pedido.', p_proveedor;
  end if;
  if v_fnum is null then raise exception 'Falta el número de la factura.'; end if;
  if jsonb_typeof(p_factura->'lineas') is distinct from 'array' or jsonb_array_length(p_factura->'lineas') = 0 then
    raise exception 'La factura no trae líneas.';
  end if;
  if jsonb_array_length(p_factura->'lineas') > 500 then raise exception 'Demasiadas líneas (máximo 500).'; end if;

  select * into v_previo from compra_factura_pedido where proveedor_codigo = p_proveedor and factura_numero = v_fnum;
  if found and v_previo.estado = 'creado' then
    return jsonb_build_object('ok', true, 'repetida', true, 'tienda', v_previo.tienda_terminal_codigo, 'numero', v_previo.numero,
                              'mensaje', 'Esa factura ya tiene su pedido: no se crea otro.');
  end if;

  create temp table _fl on commit drop as
  select x.n::int n, upper(nullif(btrim(l.ref), '')) ref, nullif(regexp_replace(coalesce(l.ean, ''), '\D', '', 'g'), '') ean,
         nullif(btrim(l.descripcion), '') descripcion, coalesce(l.cantidad, 0) cantidad, coalesce(l.precio, 0) precio,
         round(100 * (1 - (1 - coalesce(l.dto1, 0) / 100) * (1 - coalesce(l.dto2, 0) / 100)), 4) dto,
         coalesce(l.importe, round(coalesce(l.cantidad, 0) * coalesce(l.precio, 0) * (1 - coalesce(l.dto1, 0) / 100) * (1 - coalesce(l.dto2, 0) / 100), 2)) importe,
         l.igic, nullif(l.pvpr, 0) pvpr
    from jsonb_array_elements(p_factura->'lineas') with ordinality x(j, n)
    cross join lateral jsonb_to_record(x.j) l(ref text, ean text, descripcion text, cantidad numeric, precio numeric, dto1 numeric, dto2 numeric, importe numeric, igic numeric, pvpr numeric);

  select coalesce(sum(importe), 0) into v_calc from _fl;
  select coalesce(sum(importe), 0), coalesce(max(igic) filter (where importe <> 0), 0) into v_gastos, v_gastos_igic from _fl where ref = any (g.refs_gasto);

  -- Regla fija: si no cuadra, se avisa y no se ajusta (ni se crea nada).
  if v_base is not null and abs(v_calc - v_base) > 0.05 then
    insert into compra_factura_pedido (proveedor_codigo, factura_numero, factura_fecha, base_factura, total_factura, base_calculada, estado, documento_id, resumen)
    values (p_proveedor, v_fnum, v_ffecha, v_base, v_total, v_calc, 'descuadre', p_documento,
            jsonb_build_object('motivo', 'Las líneas leídas no suman la base de la factura'))
    on conflict (proveedor_codigo, factura_numero) do update
      set base_factura = excluded.base_factura, total_factura = excluded.total_factura, base_calculada = excluded.base_calculada,
          documento_id = excluded.documento_id, resumen = excluded.resumen, creado_en = now();
    return jsonb_build_object('ok', false, 'descuadre', true, 'base_factura', v_base, 'base_calculada', v_calc,
      'mensaje', format('Las líneas leídas suman %s y la factura dice %s. No se ha creado el pedido: revisa la factura y vuelve a leerla.', v_calc, v_base));
  end if;

  v_numero := fn_siguiente_numero(p_tienda, 'pedido_proveedor', '');
  insert into pedido_proveedor (tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, numero_factura_proveedor_externo, fecha_factura, observaciones)
  values (p_tienda, v_numero, p_proveedor, '04', 'pendiente', v_fnum, v_ffecha,
          format('Creado desde la factura %s%s del proveedor: revisar antes de pasarlo a GeminisWin', v_fnum, coalesce(' del ' || to_char(v_ffecha, 'DD/MM/YYYY'), '')));

  for r in select * from _fl where cantidad > 0 and ref is not null and not (ref = any (g.refs_gasto)) and not (ref = any (g.refs_no_articulo)) order by n loop
    declare
      v_art text := fn_compras_articulo_ref_prefijo(p_proveedor, r.ref, r.ean);
      a articulo;
      ap articulo_proveedor;
      v_ig numeric;
      v_coste numeric := round(r.precio * (1 - r.dto / 100), 3);
      v_t15 numeric; v_mg numeric; v_dto6 numeric; v_t6 numeric; v_aviso text;
    begin
      if v_art is null then
        v_s := v_s + 1;
        insert into pedido_proveedor_linea_sin_alta (tienda_terminal_codigo, numero, linea, referencia, ean, descripcion, descripcion_proveedor, cantidad, precio, descuento_pct, igic_pct)
        values (p_tienda, v_numero, v_s, r.ref, r.ean, left(upper(r.descripcion), 60), r.descripcion, r.cantidad, r.precio, r.dto, r.igic);
        v_o := v_o + 1;
        insert into pedido_proveedor_precio_venta (tienda_terminal_codigo, numero, orden, tipo, referencia, ean, descripcion, igic_pct, coste, pvp_recomendado, aviso)
        values (p_tienda, v_numero, v_o, 'nuevo', r.ref, r.ean, r.descripcion, r.igic, v_coste, r.pvpr,
                case when r.pvpr is null then 'La factura no trae PVP recomendado' end);
        v_sub := v_sub + r.importe;
        v_igic := v_igic + r.importe * coalesce(r.igic, 0) / 100;
        continue;
      end if;
      select * into a from articulo where codigo_interno = v_art;
      select * into ap from articulo_proveedor where articulo_codigo = v_art and proveedor_codigo = p_proveedor;
      v_ig := coalesce(r.igic, a.igic_pct, 0);
      v_n := v_n + 1;
      insert into pedido_proveedor_linea (tienda_terminal_codigo, numero, linea, articulo_codigo, codigo_compra, descripcion, cantidad, total_unidades,
                                          total_unidades_bonificadas, unidades_por_caja, cajas_por_bulto, precio_compra, descuento_pct, coste_neto, igic_pct, canon)
      values (p_tienda, v_numero, v_n, v_art, coalesce(nullif(ap.codigo_compra, ''), r.ref), a.descripcion, r.cantidad, r.cantidad, 0,
              coalesce(a.unidades_por_caja, 0), coalesce(a.cajas_por_bulto, 0), r.precio, r.dto, v_coste, v_ig, 0);
      v_sub := v_sub + r.importe;
      v_igic := v_igic + r.importe * v_ig / 100;

      if v_art like '00003%' then
        v_sobre := v_sobre + 1;
        v_o := v_o + 1;
        if r.pvpr is null then
          insert into pedido_proveedor_precio_venta (tienda_terminal_codigo, numero, orden, tipo, referencia, articulo_codigo, ean, descripcion, familia_codigo, igic_pct, coste, pvp_actual, aviso)
          values (p_tienda, v_numero, v_o, 'sobrepedido', r.ref, v_art, r.ean, a.descripcion, g.familia_sobrepedido, v_ig, v_coste, a.pvp, 'La factura no trae PVP recomendado');
        else
          v_t15 := round(r.pvpr / (1 + v_ig / 100), 2);
          v_mg := case when v_t15 > 0 then round(100 * (v_t15 - v_coste) / v_t15, 2) end;
          v_dto6 := case when v_mg is null or v_mg < g.t6_margen_bajo then g.t6_dto_bajo when v_mg > g.t6_margen_alto then g.t6_dto_alto else g.t6_dto_medio end;
          v_t6 := round(v_t15 * (1 - v_dto6 / 100), 2);
          v_aviso := case when v_t15 <= v_coste then 'El PVP recomendado sin IGIC no supera el coste'
                          when v_t6 <= v_coste then 'La tarifa 6 queda por debajo del coste' end;
          insert into pedido_proveedor_precio_venta (tienda_terminal_codigo, numero, orden, tipo, referencia, articulo_codigo, ean, descripcion, familia_codigo, igic_pct, coste,
                                                     pvp_recomendado, pvp_actual, tarifa_1_5, tarifa_6, dto_t6_pct, margen_pct, cambia, aviso)
          values (p_tienda, v_numero, v_o, 'sobrepedido', r.ref, v_art, r.ean, a.descripcion, g.familia_sobrepedido, v_ig, v_coste,
                  r.pvpr, a.pvp, v_t15, v_t6, v_dto6, v_mg, a.pvp is distinct from r.pvpr, v_aviso);
        end if;
        if v_aviso is not null then v_avisos := v_avisos || jsonb_build_object('ref', r.ref, 'aviso', v_aviso); end if;
      end if;
    end;
  end loop;

  if v_n + v_s = 0 then raise exception 'La factura no trae ninguna línea de artículo.'; end if;

  v_sub := round(v_sub, 2);
  v_igic := round(v_igic + v_gastos * v_gastos_igic / 100, 2);
  v_tot := round(v_sub + v_gastos + v_igic, 2);
  update pedido_proveedor
     set subtotal = v_sub, total_descuento = 0, base_imponible = v_sub, total_igic = v_igic,
         gastos_proveedor = v_gastos, gastos_proveedor_igic_pct = v_gastos_igic, total_gastos = v_gastos,
         total_canon = 0, total = v_tot, total_a_pagar_proveedor = v_tot
   where tienda_terminal_codigo = p_tienda and numero = v_numero;

  if v_total is not null and abs(v_tot - v_total) > 0.05 then
    v_avisos := v_avisos || jsonb_build_object('aviso', format('El total del pedido (%s) no coincide con el de la factura (%s)', v_tot, v_total));
  end if;

  insert into compra_factura_pedido (proveedor_codigo, factura_numero, factura_fecha, base_factura, total_factura, base_calculada, estado, tienda_terminal_codigo, numero, documento_id, resumen)
  values (p_proveedor, v_fnum, v_ffecha, v_base, v_total, v_calc, 'creado', p_tienda, v_numero, p_documento,
          jsonb_build_object('lineas', v_n, 'sobrepedidos', v_sobre, 'nuevos', v_s, 'gastos', v_gastos, 'total', v_tot, 'avisos', v_avisos))
  on conflict (proveedor_codigo, factura_numero) do update
    set factura_fecha = excluded.factura_fecha, base_factura = excluded.base_factura, total_factura = excluded.total_factura, base_calculada = excluded.base_calculada,
        estado = 'creado', tienda_terminal_codigo = excluded.tienda_terminal_codigo, numero = excluded.numero, documento_id = excluded.documento_id,
        resumen = excluded.resumen, creado_en = now();

  return jsonb_build_object('ok', true, 'tienda', p_tienda, 'numero', v_numero, 'lineas', v_n, 'sobrepedidos', v_sobre, 'nuevos', v_s,
                            'gastos', v_gastos, 'base', v_sub, 'igic', v_igic, 'total', v_tot, 'total_factura', v_total, 'avisos', v_avisos);
end $function$;
revoke all on function public.fn_compras_factura_a_pedido(text, jsonb, bigint, text) from public, anon;
grant execute on function public.fn_compras_factura_a_pedido(text, jsonb, bigint, text) to authenticated, service_role;
