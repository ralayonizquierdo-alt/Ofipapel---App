-- Orden recordado de la ruta (Rober, 4/12/2026): Antonio (ruta 04) se pasó 4 minutos reordenando 25 paradas. Problemas:
-- 1) Los pedidos de un cliente que aún no tenía memoria en la ruta quedaban separados (en el orden de GeminisWin):
--    Tenerife Windsurf salió en la parada 22 y en la 25. Ahora todos los pedidos de un mismo cliente y dirección van
--    SIEMPRE juntos.
-- 2) Los que vienen del día anterior se ponían siempre primero, aunque su sitio estuviera al final (Tania y Millán: puestos
--    1.º y 2.º, Antonio los llevó a la 12 y la 16). Ahora van a su sitio si la ruta los recuerda; solo sin memoria van primero.
-- 3) Un cliente sin memoria se coloca junto a los de su misma población que sí la tienen; si no hay, por el orden de GeminisWin.
-- Mismo uso que antes (trigger trg_reparto_orden_recordado al crear el reparto). La memoria se sigue aprendiendo igual:
-- al reordenar en la app (recordar_orden) y cada noche con el orden real de entrega (recordar_orden_dia).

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
  -- Parada = cliente + dirección (sin cliente, cada pedido es su propia parada).
  parada as (
    select *, coalesce(cli || '|' || dir, 'v' || vt || '|' || vn) as k,
           (coalesce(orden, n) - 0.5) / n as rel
      from base
  ),
  -- Sitio de cada parada: el recordado; si no, la media de las paradas recordadas de su población; si no, el de GeminisWin.
  sitio as (
    select k, min(posicion) as recordado, min(rel) as rel, min(pob) as pob, bool_or(prio) as prio
      from parada group by k
  ),
  pob as (select pob, avg(recordado) as media from sitio where recordado is not null and pob <> '' group by pob),
  sitio2 as (
    select s.k, s.prio, s.recordado,
           coalesce(s.recordado, p.media, s.rel) as pos
      from sitio s left join pob p on p.pob = s.pob
  ),
  ord as (
    select pa.vt, pa.vn,
           row_number() over (order by (s.prio and s.recordado is null) desc, s.pos, pa.k, pa.orden nulls last, pa.vn) as nuevo
      from parada pa join sitio2 s on s.k = pa.k
  )
  update reparto_linea l set orden = o.nuevo
    from ord o
   where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.venta_tienda_codigo = o.vt and l.venta_numero = o.vn
     and l.orden is distinct from o.nuevo
$function$;
