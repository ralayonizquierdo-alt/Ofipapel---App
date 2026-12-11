-- Lo que oficina ya validó no vuelve al reparto del día siguiente (Rober, 4/12/2026: la factura a cero 1104774 04 del
-- Hotel Flamingo salía cada día desde el 26/11 para validar otra vez). El bucle: el repartidor la marca «entregado con
-- incidencia», David la valida, pero el cierre en GeminisWin (Cowork, skill cerrar-reparto-geminiswin) pone como
-- «No Entregado» toda línea con incidencia, así que GeminisWin la vuelve a meter en el reparto siguiente.
-- 1) Parte para GeminisWin: si la línea está validada por oficina, va como ENTREGADO, sin incidencia (sale del reparto).
-- 2) Si aun así vuelve (cierre ya hecho), la línea nueva hereda la validación: no se pide validar dos veces.

create or replace function public.fn_reparto_gw_partes()
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'oficina', r.tienda_terminal_codigo, 'numero', r.numero, 'ruta', r.ruta_codigo, 'fecha', r.fecha,
           'repartidor', r.repartidor_codigo,
           'pendientes', (select count(*) from reparto_linea l where l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero and l.estado in ('pendiente', 'viene_anterior')),
           'lineas', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'ofi_venta', l.venta_tienda_codigo, 'venta', l.venta_numero, 'factura', g.factura_numero,
                      'estado_app', l.estado,
                      'estado_gw', case l.estado when 'entregado' then 4 when 'no_entregado' then 7 end,
                      'motivo', l.motivo_no_entrega,
                      -- Validada por oficina: la incidencia ya está resuelta; en GeminisWin, Entregado.
                      'incidencia', case when vo.validada then null else l.incidencia end,
                      'validada_oficina', vo.validada,
                      'no_cobro', l.motivo_no_cobro,
                      'nota', case when vo.validada and l.incidencia is not null
                                   then 'Validada por oficina (' || l.incidencia || '): ENTREGADO, sale del reparto' || coalesce(' · ' || l.nota_repartidor, '')
                                   else l.nota_repartidor end,
                      'intento1', l.intento1_en, 'intento2', l.intento2_en, 'entregado_en', l.entregado_en,
                      'contado', g.forma_pago = 1, 'total', g.total, 'pagado', g.total_pagado)
                    order by l.orden nulls last, l.poblacion, l.direccion, l.venta_numero)
               from reparto_linea l
               cross join lateral (select l.estado = 'entregado' and (l.abono_validado_en is not null or l.nulo_validado_en is not null) as validada) vo
               left join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
              where l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero and l.estado <> 'anulado'), '[]'::jsonb))
           order by r.fecha, r.ruta_codigo, r.numero), '[]'::jsonb)
    from reparto r
   where r.origen = 'geminiswin' and not r.generado_erp and r.estado = 2 and r.fecha > current_date - 10
$function$;

create or replace function public.fn_trg_reparto_linea_hereda_validacion() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare a reparto_linea;
begin
  if new.reparto_anterior_numero is not null and new.abono_validado_en is null and new.nulo_validado_en is null then
    select * into a from reparto_linea
     where tienda_terminal_codigo = new.tienda_terminal_codigo and numero = new.reparto_anterior_numero
       and venta_tienda_codigo = new.venta_tienda_codigo and venta_numero = new.venta_numero;
    if found then
      new.abono_validado_en := a.abono_validado_en; new.abono_validado_por := a.abono_validado_por;
      new.nulo_validado_en := a.nulo_validado_en; new.nulo_validado_por := a.nulo_validado_por;
    end if;
  end if;
  return new;
end $function$;

drop trigger if exists trg_reparto_linea_hereda_validacion on public.reparto_linea;
create trigger trg_reparto_linea_hereda_validacion before insert on public.reparto_linea
  for each row execute function public.fn_trg_reparto_linea_hereda_validacion();

-- Las que ya están hoy en un reparto abierto y se validaron en el anterior.
update reparto_linea l
   set abono_validado_en = a.abono_validado_en, abono_validado_por = a.abono_validado_por,
       nulo_validado_en = a.nulo_validado_en, nulo_validado_por = a.nulo_validado_por
  from reparto_linea a, reparto r
 where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero and r.estado = 2
   and l.reparto_anterior_numero is not null and l.abono_validado_en is null and l.nulo_validado_en is null
   and a.tienda_terminal_codigo = l.tienda_terminal_codigo and a.numero = l.reparto_anterior_numero
   and a.venta_tienda_codigo = l.venta_tienda_codigo and a.venta_numero = l.venta_numero
   and (a.abono_validado_en is not null or a.nulo_validado_en is not null);

-- 3) Repartos que genera el ERP (rutas con generado_erp, cerradas con erp_cerrar): «entregado con incidencia» pasaba
--    siempre al día siguiente. Si oficina la validó, cuenta como entregada y no vuelve.
do $$
declare d text := pg_get_functiondef('reparto_privado.erp_candidatas'::regproc);
begin
  if position('abono_validado_en' in d) = 0 then
    d := replace(d, $a$(l.estado = 'entregado' and l.incidencia is not null and r.estado <> 2)$a$,
                    $a$(l.estado = 'entregado' and l.incidencia is not null and r.estado <> 2 and l.abono_validado_en is null and l.nulo_validado_en is null)$a$);
    d := replace(d, $b$(l.estado = 'entregado' and l.incidencia is null))$b$,
                    $b$(l.estado = 'entregado' and (l.incidencia is null or l.abono_validado_en is not null or l.nulo_validado_en is not null)))$b$);
    execute d;
  end if;
end $$;
