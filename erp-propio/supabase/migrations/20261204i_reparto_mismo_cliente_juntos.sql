-- Pedidos del mismo cliente, SIEMPRE juntos (Rober, 4/12/2026: «si son varios pedidos del mismo cliente, deben estar juntos»).
-- 1) aplicar_orden_recordado (al crear el reparto): agrupa por CLIENTE, no por cliente + dirección. El cliente va en el sitio
--    de su primera parada; dentro, sus direcciones en su orden.
-- 2) Pedidos que entran DESPUÉS de crear el reparto (el puente de GeminisWin, añadir factura del ERP, traspasos): antes se
--    quedaban al final o donde dijera GeminisWin. Ahora van justo detrás del último pedido de ese cliente en la ruta; si el
--    cliente no está, donde caiga por la memoria de la ruta. Los demás pedidos conservan su orden relativo.

create or replace function reparto_privado.aplicar_orden_recordado(p_tienda text, p_numero bigint)
returns void
language sql
security definer
set search_path to 'public'
as $function$
  with base as (
    select l.venta_tienda_codigo as vt, l.venta_numero as vn, l.orden, (l.reparto_anterior_numero is not null) as prio,
           coalesce(g.cliente_codigo, v.cliente_codigo) as cli, reparto_privado.dir_norma(l.direccion) as dir,
           upper(btrim(coalesce(l.poblacion, ''))) as pob,
           count(*) over () as n, m.posicion
      from reparto_linea l
      join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
      left join reparto_gw_venta g on r.origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
      left join venta v on r.origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
      left join reparto_orden_recordado m on m.ruta_codigo = r.ruta_codigo and m.cliente_codigo = coalesce(g.cliente_codigo, v.cliente_codigo)
                                         and m.direccion = reparto_privado.dir_norma(l.direccion)
     where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado <> 'anulado'
  ),
  parada as (
    select *, coalesce('c' || cli, 'v' || vt || '|' || vn) as k, (coalesce(orden, n) - 0.5) / n as rel
      from base
  ),
  -- Sitio de cada dirección: el recordado; si no, la media de su población; si no, el de GeminisWin.
  pob as (select pob, avg(posicion) as media from parada where posicion is not null and pob <> '' group by pob),
  dirs0 as (
    select pa.*, coalesce(pa.posicion, p.media, pa.rel) as pos_dir
      from parada pa left join pob p on p.pob = pa.pob
  ),
  dirs as (select d.*, min(d.pos_dir) over (partition by d.k, d.dir) as pos_dir_min from dirs0 d),
  -- Sitio del cliente: el de su primera dirección. Sin memoria y viniendo del día anterior, primero.
  cli as (
    select k, min(pos_dir) as pos, bool_or(prio) and bool_and(posicion is null) as primero from dirs group by k
  ),
  ord as (
    select d.vt, d.vn,
           row_number() over (order by c.primero desc, c.pos, d.k, d.pos_dir_min, d.dir, d.orden nulls last, d.vn) as nuevo
      from dirs d join cli c on c.k = d.k
  )
  update reparto_linea l set orden = o.nuevo
    from ord o
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.venta_tienda_codigo = o.vt and l.venta_numero = o.vn
     and l.orden is distinct from o.nuevo
$function$;

-- Pedido que entra en un reparto ya creado: detrás del último de su cliente.
create or replace function reparto_privado.colocar_linea_nueva(p_tienda text, p_numero bigint, p_vt text, p_vn bigint)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_origen text; v_ruta text; v_cli text; v_dir text; v_pos numeric; v_tras int;
begin
  select origen, ruta_codigo into v_origen, v_ruta from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if not found then return; end if;
  select coalesce(g.cliente_codigo, v.cliente_codigo), reparto_privado.dir_norma(l.direccion) into v_cli, v_dir
    from reparto_linea l
    left join reparto_gw_venta g on v_origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
    left join venta v on v_origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.venta_tienda_codigo = p_vt and l.venta_numero = p_vn;
  -- Detrás del último pedido de ese cliente que ya está en la ruta.
  select max(l.orden) into v_tras
    from reparto_linea l
    left join reparto_gw_venta g on v_origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
    left join venta v on v_origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado <> 'anulado' and l.orden is not null
     and not (l.venta_tienda_codigo = p_vt and l.venta_numero = p_vn)
     and v_cli is not null and coalesce(g.cliente_codigo, v.cliente_codigo) = v_cli;
  if v_tras is null then
    -- Cliente nuevo en la ruta de hoy: detrás de la última parada que la memoria pone antes que él.
    select posicion into v_pos from reparto_orden_recordado where ruta_codigo = v_ruta and cliente_codigo = v_cli and direccion = v_dir;
    if v_pos is null then return; end if; -- sin memoria: se queda donde lo puso GeminisWin
    select coalesce(max(l.orden), 0) into v_tras
      from reparto_linea l
      left join reparto_gw_venta g on v_origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
      left join venta v on v_origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
      join reparto_orden_recordado m on m.ruta_codigo = v_ruta and m.cliente_codigo = coalesce(g.cliente_codigo, v.cliente_codigo)
                                    and m.direccion = reparto_privado.dir_norma(l.direccion)
     where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado <> 'anulado' and l.orden is not null
       and not (l.venta_tienda_codigo = p_vt and l.venta_numero = p_vn) and m.posicion <= v_pos;
  end if;
  update reparto_linea set orden = orden + 1
   where tienda_terminal_codigo = p_tienda and numero = p_numero and orden > v_tras and not (venta_tienda_codigo = p_vt and venta_numero = p_vn);
  update reparto_linea set orden = v_tras + 1
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
end $function$;

create or replace function public.fn_trg_reparto_linea_colocar() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  -- En un reparto recién creado esto coloca a medias, pero al terminar la transacción trg_reparto_orden_recordado lo ordena entero.
  if pg_trigger_depth() = 1 then
    begin
      perform reparto_privado.colocar_linea_nueva(new.tienda_terminal_codigo, new.numero, new.venta_tienda_codigo, new.venta_numero);
    exception when others then
      raise warning 'No se pudo colocar el pedido %/% en su sitio: %', new.venta_tienda_codigo, new.venta_numero, sqlerrm;
    end;
  end if;
  return null;
end $function$;

drop trigger if exists trg_reparto_linea_colocar on public.reparto_linea;
create trigger trg_reparto_linea_colocar after insert on public.reparto_linea
  for each row when (new.estado <> 'anulado') execute function public.fn_trg_reparto_linea_colocar();
