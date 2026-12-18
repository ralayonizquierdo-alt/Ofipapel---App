-- Cambiar a «incidencia» o «no entregado» desde la oficina un pedido de un reparto YA CERRADO lo pasa al reparto
-- abierto siguiente de la misma ruta (18/12/2026, Rober).
--
-- Caso: Apartamentos Masaru (albarán 54/2474825), ruta 07 de Fran. El 17/12 el repartidor lo marcó «entregado»; el
-- reparto se cerró a las 19:30 y, como estaba entregado sin incidencia, no pasó al del 18. Hoy la oficina lo cambió a
-- «entregado con incidencia · cambiar sobres», pero el paso al día siguiente solo lo hace el cierre: se quedó fuera.
--
-- Ahora, si el reparto está cerrado, la venta no está ya en un reparto posterior y hay uno abierto posterior de esa
-- ruta, se añade allí como «viene_anterior» (igual que hace fn_reparto_cerrar). Si no hay reparto abierto, se avisa.

create or replace function public.fn_reparto_control_estado(p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_estado text, p_detalle text default null::text, p_nota text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare l reparto_linea; r reparto; s reparto; v_nota text := nullif(trim(left(p_nota, 500)), ''); v_obs text; v_antes text; v_pasa text;
begin
  if not fn_puede('/repartos') then
    raise exception 'No tienes permiso de Repartos. Pídelo a un administrador (Archivo → Usuarios y permisos).' using errcode = '42501';
  end if;
  if p_estado not in ('pendiente', 'entregado', 'incidencia', 'no_entregado') then raise exception 'Estado no válido.'; end if;
  select * into l from reparto_linea
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn for update;
  if not found then raise exception 'Ese pedido no está en el reparto.'; end if;
  if l.estado in ('liquidado', 'anulado') then raise exception 'Ese pedido ya está %: no se puede cambiar.', l.estado; end if;
  v_antes := nullif(trim(coalesce(l.estado_observaciones, '')), '');

  if p_estado = 'entregado' then
    update reparto_linea set estado = 'entregado', incidencia = null, motivo_no_entrega = null, nota_repartidor = coalesce(v_nota, nota_repartidor),
           entregado_en = coalesce(entregado_en, now()),
           estado_observaciones = 'Marcado como entregado desde oficina' || coalesce(' (antes: ' || v_antes || ')', '')
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  elsif p_estado = 'incidencia' then
    if p_detalle is null or p_detalle not in ('faltan', 'devuelve', 'no_corresponde', 'otro') then raise exception 'Elige el tipo de incidencia.'; end if;
    if p_detalle = 'otro' and v_nota is null then raise exception 'Explica la incidencia.'; end if;
    v_obs := 'Incidencia: ' || case p_detalle when 'faltan' then 'faltan artículos' when 'devuelve' then 'devuelve artículos'
                                              when 'no_corresponde' then 'no corresponde con lo pedido' else 'otra' end
             || coalesce(' · ' || v_nota, '') || ' · marcado desde oficina';
    update reparto_linea set estado = 'entregado', incidencia = p_detalle, motivo_no_entrega = null, nota_repartidor = coalesce(v_nota, nota_repartidor),
           entregado_en = coalesce(entregado_en, now()), estado_observaciones = v_obs
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  elsif p_estado = 'no_entregado' then
    if p_detalle is null or p_detalle not in ('no_contesta', 'direccion', 'ausente', 'cerrado', 'otro') then raise exception 'Elige el motivo.'; end if;
    if p_detalle = 'otro' and v_nota is null then raise exception 'Explica qué ha pasado.'; end if;
    v_obs := 'No entregado: ' || case p_detalle when 'no_contesta' then 'nadie contesta' when 'direccion' then 'la dirección no coincide'
                                                when 'ausente' then 'cliente ausente' when 'cerrado' then 'cerrado' else 'otro' end
             || coalesce(' · ' || v_nota, '') || ' · marcado desde oficina';
    update reparto_linea set estado = 'no_entregado', incidencia = null, motivo_no_entrega = p_detalle, nota_repartidor = coalesce(v_nota, nota_repartidor),
           intento1_en = coalesce(intento1_en, now()), entregado_en = null, estado_observaciones = v_obs
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;

  else
    update reparto_linea set estado = case when reparto_anterior_numero is not null then 'viene_anterior' else 'pendiente' end,
           incidencia = null, motivo_no_entrega = null, nota_repartidor = null, entregado_en = null,
           intento1_en = null, intento2_en = null, estado_observaciones = null, marcado_lat = null, marcado_lng = null
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  end if;

  -- Reparto ya cerrado + incidencia / no entregado: el cierre ya pasó, así que se lleva al reparto abierto siguiente.
  if p_estado in ('incidencia', 'no_entregado') then
    select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;
    if r.estado <> 2 and not exists (
         select 1 from reparto_linea x join reparto y on y.tienda_terminal_codigo = x.tienda_terminal_codigo and y.numero = x.numero
          where x.venta_tienda_codigo = p_vt and x.venta_numero = p_vn and x.estado <> 'anulado'
            and (y.fecha > r.fecha or (y.fecha = r.fecha and y.numero > r.numero))) then
      select * into s from reparto
       where tienda_terminal_codigo = p_tienda and estado = 2 and ruta_codigo is not distinct from r.ruta_codigo and fecha >= r.fecha and numero <> r.numero
       order by fecha, numero limit 1;
      if found then
        select * into l from reparto_linea
         where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
        insert into reparto_linea (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, zona_territorial_codigo, orden, contacto, direccion,
                                   codigo_postal, provincia_codigo, pais_codigo, poblacion, telefono_fijo, telefono_movil, fax, email, estado,
                                   reparto_anterior_tienda_codigo, reparto_anterior_numero, estado_observaciones, observaciones, bultos, isla)
        values (s.tienda_terminal_codigo, s.numero, p_vt, p_vn, l.zona_territorial_codigo, null, l.contacto, l.direccion,
                l.codigo_postal, l.provincia_codigo, l.pais_codigo, l.poblacion, l.telefono_fijo, l.telefono_movil, l.fax, l.email, 'viene_anterior',
                p_tienda, p_numero, 'Anterior: ' || coalesce(l.estado_observaciones, 'no entregado'), l.observaciones, l.bultos, l.isla)
        on conflict (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero) do update
          set estado = 'viene_anterior', reparto_anterior_tienda_codigo = excluded.reparto_anterior_tienda_codigo,
              reparto_anterior_numero = excluded.reparto_anterior_numero, estado_observaciones = excluded.estado_observaciones, actualizado_en = now()
          where reparto_linea.estado = 'anulado';
        update venta set reparto_tienda_codigo = s.tienda_terminal_codigo, reparto_numero = s.numero
         where tienda_terminal_codigo = p_vt and numero = p_vn;
        v_pasa := 'Pasa al reparto del ' || to_char(s.fecha, 'DD/MM') || ' (ruta ' || coalesce(s.ruta_codigo, '—') || ').';
      else
        v_pasa := 'El reparto ya está cerrado y no hay otro abierto de esta ruta: añádelo a mano al próximo.';
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'aviso', v_pasa);
end $function$;
