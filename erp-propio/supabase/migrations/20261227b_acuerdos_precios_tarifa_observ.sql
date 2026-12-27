-- Acuerdos de precios: cuando GeminisWin no guarda la tarifa («según la tarifa del cliente»), la dice Rober en las
-- observaciones («PRECIOS EN T-6», «PRECIOS EN T-3 (OIBO)»). Se toma de ahí; si tampoco está, el PVP general.
create or replace function reparto_privado.acuerdo_tarifa(p_tarifa text, p_observ text)
returns text language sql immutable as $$
  select coalesce(nullif(btrim(p_tarifa), ''), substring(upper(coalesce(p_observ, '')) from 'T\s*-?\s*([0-6])'))
$$;

create or replace function reparto_privado.acuerdo_lineas(p_codigo text)
returns table (codigo text, articulo_codigo text, descripcion text, precio numeric, coste_acuerdo numeric, coste_hoy numeric,
               de_baja boolean, cantidad numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select l.codigo, l.articulo_codigo, coalesce(a.descripcion, l.descripcion),
         case reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones)
              when '0' then l.pvp_0 when '1' then l.pvp_1 when '2' then l.pvp_2 when '3' then l.pvp_3
              when '4' then l.pvp_4 when '5' then l.pvp_5 when '6' then l.pvp_6 else coalesce(l.pvp, l.pvp_0) end,
         l.precio_liquido, a.precio_liquidado, a.fecha_baja is not null, l.cantidad
    from gw_modificacion_precio_linea l
    join gw_modificacion_precio m on m.codigo = l.codigo
    left join articulo a on a.codigo_interno = l.articulo_codigo
   where p_codigo is null or l.codigo = p_codigo
$$;
revoke all on function reparto_privado.acuerdo_lineas(text) from public, anon, authenticated;

do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdos_precios_lista(boolean)'::regprocedure);
begin
  if v_def like '%acuerdo_tarifa%' then return; end if;
  execute replace(v_def, $a$'tarifa', m.cliente_tarifa,$a$, $a$'tarifa', reparto_privado.acuerdo_tarifa(m.cliente_tarifa, m.observaciones),$a$);
end $$;
