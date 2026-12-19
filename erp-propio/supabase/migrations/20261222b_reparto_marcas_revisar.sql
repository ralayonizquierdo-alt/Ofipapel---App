-- Control de repartos: entregas marcadas en la app que conviene mirar. Solo lectura: no bloquea ni cambia nada al repartidor.
--  · sin ubicación: el móvil no la mandó al marcar (bloqueada o sin señal).
--  · tarde: la hora la pone el móvil; si al servidor le llegó más de 30 minutos después, se señala (casi siempre es falta de cobertura).
-- La hora de llegada es la de la auditoría, que no se puede cambiar.
create or replace function public.fn_reparto_marcas_revisar(p_dias integer default 7)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not fn_puede('/repartos') then raise exception 'Sin permiso de Repartos.' using errcode = '42501'; end if;
  return coalesce((
    with m as (
      select l.marcado_por rep, l.tienda_terminal_codigo tienda, l.numero, l.venta_tienda_codigo vt, l.venta_numero vn, l.contacto,
             l.marcado_lat is null sin_gps, coalesce(l.entregado_en, l.intento2_en, l.intento1_en) marcada
        from reparto_linea l
       where l.marcado_por is not null
         and coalesce(l.entregado_en, l.intento2_en, l.intento1_en) > now() - make_interval(days => least(greatest(coalesce(p_dias, 7), 1), 30))
    ), k as (
      select m.*, (select max(a.ocurrido_en) from auditoria a
                    where a.tabla = 'reparto_linea' and a.registro_pk = concat_ws('-', m.tienda, m.numero, m.vt, m.vn)
                      and a.campos && array['entregado_en', 'intento1_en', 'intento2_en'] and a.origen like 'App reparto%') llego
        from m
    )
    select jsonb_agg(to_jsonb(x) order by x.repartidor) from (
      select coalesce(nullif(rp.nombre_corto, ''), rp.nombre, k.rep) repartidor, count(*) marcadas, count(*) filter (where k.sin_gps) sin_ubicacion,
             coalesce(jsonb_agg(jsonb_build_object('cliente', coalesce(g.nombre_cliente, k.contacto), 'marcada', k.marcada, 'llego', k.llego) order by k.marcada desc)
                      filter (where k.llego - k.marcada > interval '30 minutes'), '[]'::jsonb) tarde
        from k left join repartidor rp on rp.codigo = k.rep
        left join reparto_gw_venta g on g.venta_tienda_codigo = k.vt and g.venta_numero = k.vn
       group by 1) x), '[]'::jsonb);
end $function$;
revoke all on function public.fn_reparto_marcas_revisar(integer) from public, anon;
grant execute on function public.fn_reparto_marcas_revisar(integer) to authenticated;
