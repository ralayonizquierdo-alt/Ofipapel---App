-- Cobros posteriores en la Caja del repartidor (Rober, 11/12/2026): el repartidor puede apuntarse en su Caja una factura
-- de contado ya entregada (de otro día o de otra ruta) que cobra después, o un abono ya entregado que devuelve en mano.
-- Se busca por número de factura. Queda en la MISMA línea de reparto donde se entregó (cobro_posterior_por = quien la cobra):
-- así la Caja de administración la liquida como cualquier otra y sale de «Por cobrar» al liquidarla.
alter table reparto_linea
  add column if not exists cobro_posterior_por text,
  add column if not exists cobro_posterior_en timestamptz,
  add column if not exists cobro_posterior_antes text;  -- motivo_no_cobro que tenía, para poder deshacer

-- Candidatas: última línea de reparto de la venta, entregada sin incidencia, sin liquidar, de las que se cobran en mano,
-- con importe pendiente (positivo = factura, negativo = abono). La forma de pago sigue el mismo criterio que la app (tipoPago).
create or replace function reparto_privado.cobro_posterior_lineas(p_rep text, p_texto text, p_mias boolean)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'rt', x.rt, 'rn', x.rn, 'vt', x.vt, 'vn', x.vn, 'factura', x.factura, 'cliente', x.cliente, 'total', x.total,
           'pagado', x.pagado, 'forma_pago', x.forma_pago, 'medio', x.medio, 'fecha', x.fecha, 'ruta', x.ruta,
           'entregado_en', x.entregado_en, 'mia', x.cobro_posterior_por is not null) order by x.fecha desc, x.factura), '[]'::jsonb)
    from (
      select l.tienda_terminal_codigo rt, l.numero rn, l.venta_tienda_codigo vt, l.venta_numero vn, g.factura_numero factura,
             coalesce(nullif(g.nombre_cliente, ''), l.contacto, 'Sin nombre') cliente, g.total, coalesce(g.total_pagado, 0) pagado,
             g.forma_pago_texto forma_pago, l.cobro_medio medio, r.fecha, r.ruta_codigo ruta, l.entregado_en, l.cobro_posterior_por
        from reparto_linea l
        join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
        join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
       where l.estado = 'entregado' and l.incidencia is null and l.cobro_descartado_en is null and not r.oculto
         and abs(g.total - coalesce(g.total_pagado, 0)) > 0.005
         and coalesce(g.forma_pago_texto, '') !~* 'bizum'
         and coalesce(g.forma_pago_texto, '') !~* '(remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto)'
         and not exists (select 1 from reparto_linea n join reparto r2 on r2.tienda_terminal_codigo = n.tienda_terminal_codigo and r2.numero = n.numero
                          where n.venta_tienda_codigo = l.venta_tienda_codigo and n.venta_numero = l.venta_numero and n.estado <> 'anulado'
                            and (n.tienda_terminal_codigo, n.numero) <> (l.tienda_terminal_codigo, l.numero)
                            and (r2.fecha > r.fecha or (r2.fecha = r.fecha and n.numero > l.numero)))
         and case when p_mias then l.cobro_posterior_por = p_rep
                  else (l.cobro_posterior_por is null
                        -- Lo que ya cobró el repartidor al entregarlo (marcado en la app, sin «no cobró») ya está en su caja.
                        and (l.motivo_no_cobro is not null or l.marcado_por is null or l.entregado_en is null)
                        and length(regexp_replace(coalesce(p_texto, ''), '\D', '', 'g')) >= 4
                        and regexp_replace(coalesce(g.factura_numero, ''), '\D', '', 'g') like regexp_replace(p_texto, '\D', '', 'g') || '%') end
       limit 30) x
$$;

-- Buscar por número de factura (al menos 4 cifras).
create or replace function fn_app_rep_cobro_buscar(p_token uuid, p_texto text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return reparto_privado.cobro_posterior_lineas(v_rep, p_texto, false);
end $$;

-- Lo que este repartidor se ha apuntado y aún no ha liquidado.
create or replace function fn_app_rep_cobros_posteriores(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return reparto_privado.cobro_posterior_lineas(v_rep, null, true);
end $$;

-- Apuntarse (p_medio 'efectivo' o 'tarjeta') o quitársela (p_medio null).
create or replace function fn_app_rep_cobro_posterior(p_token uuid, p_tienda text, p_numero bigint, p_vt text, p_vn bigint, p_medio text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token); l reparto_linea; v_ok boolean;
begin
  select * into l from reparto_linea
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn for update;
  if not found then raise exception 'Esa factura no está en ningún reparto.'; end if;
  if l.estado <> 'entregado' then raise exception 'Esa factura ya está «%»: no se puede apuntar en la caja.', l.estado; end if;
  if p_medio is null then
    if l.cobro_posterior_por is distinct from v_rep then raise exception 'Esa factura no la tienes apuntada tú.'; end if;
    update reparto_linea set motivo_no_cobro = cobro_posterior_antes, cobro_medio = null, cobro_posterior_por = null,
           cobro_posterior_en = null, cobro_posterior_antes = null, actualizado_en = now()
     where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
    return jsonb_build_object('ok', true);
  end if;
  if p_medio not in ('efectivo', 'tarjeta') then raise exception 'Elige efectivo o tarjeta.'; end if;
  v_ok := exists (select 1 from jsonb_array_elements(reparto_privado.cobro_posterior_lineas(v_rep, (select factura_numero from reparto_gw_venta g where g.venta_tienda_codigo = p_vt and g.venta_numero = p_vn), false)) e
                   where e ->> 'vt' = p_vt and (e ->> 'vn')::bigint = p_vn and e ->> 'rt' = p_tienda and (e ->> 'rn')::bigint = p_numero);
  if not v_ok then raise exception 'Esa factura no se puede apuntar: ya está cobrada, se cobra por banco o la tiene apuntada otro repartidor.'; end if;
  update reparto_linea set cobro_posterior_antes = motivo_no_cobro, motivo_no_cobro = null, cobro_medio = p_medio,
         cobro_posterior_por = v_rep, cobro_posterior_en = now(), actualizado_en = now()
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function fn_app_rep_cobro_buscar(uuid, text), fn_app_rep_cobros_posteriores(uuid),
  fn_app_rep_cobro_posterior(uuid, text, bigint, text, bigint, text) to anon, authenticated;

do $$
declare d text;
begin
  -- Por cobrar: el repartidor es quien se la apuntó; y los abonos apuntados también salen (en negativo) aunque no estén validados.
  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('cobro_posterior_por' in d) = 0 then
    d := replace(d, 'rp.codigo = coalesce(l.marcado_por, r.repartidor_codigo)', 'rp.codigo = coalesce(l.cobro_posterior_por, l.marcado_por, r.repartidor_codigo)');
    d := replace(d, 'and l.abono_validado_en is not null and r.fecha >= date ''2026-11-19'')',
                    'and (l.abono_validado_en is not null or l.cobro_posterior_por is not null) and r.fecha >= date ''2026-11-19'')');
    if position('l.cobro_posterior_por, l.marcado_por' in d) = 0 or position('or l.cobro_posterior_por is not null' in d) = 0 then
      raise exception 'por_cobrar: no encuentro dónde parchear';
    end if;
    execute d;
  end if;
  -- Liquidar: un abono apuntado en caja se liquida por su importe negativo aunque el almacén no lo haya validado.
  d := pg_get_functiondef('fn_app_rep_liquidar(uuid,jsonb,numeric,text,numeric)'::regprocedure);
  if position('cobro_posterior_por' in d) = 0 then
    d := replace(d, 'l.abono_validado_en,', 'l.abono_validado_en, l.cobro_posterior_por,');
    d := replace(d, 'if v_imp < 0 and x.abono_validado_en is null then', 'if v_imp < 0 and x.abono_validado_en is null and x.cobro_posterior_por is null then');
    d := replace(d, 'v_repartidor := coalesce(v_repartidor, x.mpor, x.rrep);', 'v_repartidor := coalesce(v_repartidor, x.cobro_posterior_por, x.mpor, x.rrep);');
    if position('x.cobro_posterior_por is null then' in d) = 0 or position('x.cobro_posterior_por, x.mpor' in d) = 0 then
      raise exception 'fn_app_rep_liquidar: no encuentro dónde parchear';
    end if;
    execute d;
  end if;
end $$;

-- Por cobrar marca las apuntadas después ('posterior'): la Caja las acepta aunque no tengan hora de entrega en la app.
do $$ declare d text; begin
  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('''posterior''' in d) = 0 then
    d := replace(d, '''no_cobro'', l.motivo_no_cobro,', '''no_cobro'', l.motivo_no_cobro, ''posterior'', l.cobro_posterior_por is not null,');
    if position('''posterior''' in d) = 0 then raise exception 'por_cobrar: no encuentro dónde parchear'; end if;
    execute d;
  end if;
end $$;
