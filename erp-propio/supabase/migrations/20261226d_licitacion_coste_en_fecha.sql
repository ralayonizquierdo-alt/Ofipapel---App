-- Licitaciones (Rober, 26/12/2026): margen que llevaba nuestra última oferta a Titsa. La licitación no guardaba el coste,
-- así que se toma el coste líquido de la venta de ese artículo más cercana a la fecha (gw_venta_linea.coste), primero la
-- última hasta ese día y, si no hubo, la primera después (como mucho 6 meses).
create or replace function public.fn_licitacion_coste_en_fecha(p jsonb)
returns table (articulo text, fecha date, coste numeric, coste_fecha date)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/licitaciones') then
    raise exception 'No tienes permiso de Licitaciones.' using errcode = '42501';
  end if;
  return query
  select x.a, x.f, c.coste, c.fecha
    from (select distinct e ->> 'a' a, (e ->> 'f')::date f from jsonb_array_elements(p) e
           where e ->> 'a' is not null and e ->> 'f' is not null) x
    left join lateral (
      select * from (
        (select v.coste, v.fecha, 0 o from gw_venta_linea v
          where v.articulo_codigo = x.a and v.fecha <= x.f and v.fecha > x.f - 365 and v.coste > 0
          order by v.fecha desc limit 1)
        union all
        (select v.coste, v.fecha, 1 from gw_venta_linea v
          where v.articulo_codigo = x.a and v.fecha > x.f and v.fecha <= x.f + 183 and v.coste > 0
          order by v.fecha limit 1)) y
      order by o limit 1) c on true;
end $$;
revoke all on function public.fn_licitacion_coste_en_fecha(jsonb) from public, anon;
grant execute on function public.fn_licitacion_coste_en_fecha(jsonb) to authenticated;
