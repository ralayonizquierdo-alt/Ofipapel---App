-- App de reparto: lo que puede ver un repartidor de los demás, y abonos comprobados.
--
--  · Rutas de compañeros: se pueden compartir solo las de hoy y como mucho 3 al día, y no el primer día en un móvil nuevo (salvo que
--    la oficina acabe de poner el PIN). «Coger pedidos» solo enseña los clientes si la ruta está libre de verdad y es de hoy.
--  · Buscar facturas para la caja: el repartidor tiene que poner el número completo (antes valían las 4 primeras cifras y salía la
--    lista) y hay un tope de 60 búsquedas al día. La oficina y Caja buscan como siempre.
--  · Liquidar: el abono que se descuenta lo comprueba la base de datos y cada abono se gasta una sola vez.
--
-- Orden: PRIMERO esta migración y DESPUÉS la web. La app antigua sigue funcionando.

alter table public.repartidor_pin add column if not exists puesto_en timestamptz;        -- cuándo lo puso la oficina
alter table public.reparto_liquidacion
  add column if not exists abonos jsonb;                                                  -- abonos descontados: [{vt, vn, importe}]

-- Rutas ajenas que abre y facturas que busca cada repartidor (para los topes del día). Se borra solo a los 30 días.
create table if not exists public.reparto_app_consulta (
  id bigint generated always as identity primary key,
  repartidor_codigo text not null references public.repartidor (codigo) on delete cascade,
  tipo text not null,
  detalle text not null,
  en timestamptz not null default now()
);
create index if not exists reparto_app_consulta_idx on public.reparto_app_consulta (repartidor_codigo, tipo, en);
alter table public.reparto_app_consulta enable row level security;
revoke all on public.reparto_app_consulta from public, anon, authenticated;

-- ------------------------------------------------------------ Piezas privadas
-- Apunta la consulta y la corta si pasa del tope de hoy. Repetir lo mismo no cuenta otra vez.
create or replace function reparto_privado.consulta_limite(p_rep text, p_tipo text, p_detalle text, p_tope integer, p_aviso text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_desde timestamptz := fn_app_rep_hoy()::timestamp at time zone 'Atlantic/Canary';
begin
  perform pg_advisory_xact_lock(hashtext('reparto_consulta|' || p_rep));
  if exists (select 1 from reparto_app_consulta where repartidor_codigo = p_rep and tipo = p_tipo and en >= v_desde and detalle = p_detalle) then return; end if;
  if (select count(*) from reparto_app_consulta where repartidor_codigo = p_rep and tipo = p_tipo and en >= v_desde) >= p_tope then
    raise exception '%', p_aviso;
  end if;
  delete from reparto_app_consulta where repartidor_codigo = p_rep and en < now() - interval '30 days';
  insert into reparto_app_consulta (repartidor_codigo, tipo, detalle) values (p_rep, p_tipo, left(p_detalle, 100));
end $function$;

-- ¿Es el primer día de este repartidor en este móvil? No cuenta si la oficina le ha puesto el PIN en los últimos 3 días.
-- Empieza a contar el 23/12/2026: los móviles se registran al entrar desde el 19/12 y antes casi todos parecerían nuevos.
create or replace function reparto_privado.movil_nuevo(p_token uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select fn_app_rep_hoy() >= date '2026-12-23' and not exists (
    select 1 from reparto_app_sesion s join repartidor_pin p on p.repartidor_codigo = s.repartidor_codigo
     where s.token = p_token
       and (p.puesto_en > now() - interval '3 days'
            or exists (select 1 from reparto_app_aparato a where a.repartidor_codigo = s.repartidor_codigo and a.aparato = s.aparato
                          and (a.creado_en at time zone 'Atlantic/Canary')::date < fn_app_rep_hoy())))
$function$;

-- Cuánto se ha descontado ya de un abono en liquidaciones que siguen en pie.
create or replace function reparto_privado.abono_descontado(p_vt text, p_vn bigint)
returns numeric language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce(sum((e ->> 'importe')::numeric), 0)
    from reparto_liquidacion q cross join lateral jsonb_array_elements(q.abonos) e
   where q.abonos is not null and q.anulada_en is null and e ->> 'vt' = p_vt and (e ->> 'vn')::bigint = p_vn
$function$;
revoke all on function reparto_privado.consulta_limite(text, text, text, integer, text), reparto_privado.movil_nuevo(uuid),
  reparto_privado.abono_descontado(text, bigint) from public, anon, authenticated;

-- ------------------------------------------------------------ La oficina pone un PIN: queda apuntado cuándo
create or replace function public.fn_repartidor_pin_poner(p_repartidor text, p_pin text, p_puede_cambiar_ruta boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare v_pega text;
begin
  if not (fn_puede('/repartidores') or fn_puede('/repartos')) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if not exists (select 1 from repartidor where codigo = p_repartidor) then raise exception 'No existe ese repartidor.'; end if;
  v_pega := reparto_privado.pin_pega(p_repartidor, p_pin);
  if v_pega is not null then raise exception '%', v_pega; end if;
  insert into repartidor_pin (repartidor_codigo, pin_hash, puede_cambiar_ruta, puesto_en)
  values (p_repartidor, extensions.crypt(p_pin, extensions.gen_salt('bf')), coalesce(p_puede_cambiar_ruta, false), now())
  on conflict (repartidor_codigo) do update set pin_hash = excluded.pin_hash, puede_cambiar_ruta = excluded.puede_cambiar_ruta,
    fallos = 0, bloqueado_hasta = null, nivel_bloqueo = 0, ultimo_fallo = null, puesto_en = now(), actualizado_en = now();
  update reparto_app_sesion set caduca_en = now() where repartidor_codigo = p_repartidor and caduca_en > now();
  delete from reparto_app_aparato where repartidor_codigo = p_repartidor;
  return jsonb_build_object('ok', true);
end $function$;

-- ------------------------------------------------------------ Compartir la ruta de un compañero
CREATE OR REPLACE FUNCTION public.fn_app_rep_compartir(p_token uuid, p_tienda text, p_numero bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rep text := reparto_privado.sesion(p_token); r reparto;
begin
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found then raise exception 'Ese reparto no existe.'; end if;
  if r.estado <> 2 then raise exception 'Ese reparto ya está cerrado.'; end if;
  if coalesce((select prueba from repartidor_pin where repartidor_codigo = v_rep), false) and coalesce(r.ruta_codigo, '') not in ('99', '11') then
    raise exception 'Un repartidor de prueba no puede compartir una ruta real.';
  end if;
  -- Meterse en la ruta de otro: solo las de hoy, con límite y no desde un móvil recién estrenado.
  if r.repartidor_codigo is not null and r.repartidor_codigo <> v_rep and not reparto_privado.comparte(p_tienda, p_numero, v_rep) then
    if r.fecha <> fn_app_rep_hoy() then raise exception 'Solo se pueden compartir las rutas de hoy.'; end if;
    if reparto_privado.movil_nuevo(p_token) then
      raise exception 'Es tu primer día en este móvil: hoy no puedes compartir la ruta de un compañero. Pídele que te pase los pedidos desde su app o que la oficina te ponga el PIN otra vez.';
    end if;
    perform reparto_privado.consulta_limite(v_rep, 'compartir', p_tienda || '-' || p_numero, 3,
              'Hoy ya has entrado en 3 rutas de compañeros. Si necesitas otra, avisa en la oficina.');
  end if;
  if r.repartidor_codigo is null or (r.repartidor_codigo <> v_rep and reparto_privado.titular_en_otra(r)) then
    update reparto set repartidor_codigo = v_rep, vehiculo_codigo = case when r.repartidor_codigo is null then vehiculo_codigo end, actualizado_en = now()
     where tienda_terminal_codigo = p_tienda and numero = p_numero;
    delete from reparto_compartido where tienda_terminal_codigo = p_tienda and numero = p_numero and repartidor_codigo = v_rep;
  elsif r.repartidor_codigo <> v_rep then
    insert into reparto_compartido (tienda_terminal_codigo, numero, repartidor_codigo) values (p_tienda, p_numero, v_rep)
    on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- ------------------------------------------------------------ Coger pedidos de una ruta que hoy no lleva nadie
create or replace function public.fn_app_rep_coger_lista(p_token uuid, p_tienda text, p_numero bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_rep text := reparto_privado.sesion(p_token); r reparto; v_pin repartidor_pin; v_libre boolean; v_ver boolean;
begin
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if not found or r.estado <> 2 then raise exception 'Esa ruta ya no está abierta.'; end if;
  select * into v_pin from repartidor_pin where repartidor_codigo = v_rep;
  v_libre := r.repartidor_codigo is null or reparto_privado.titular_en_otra(r);
  v_ver := v_libre or coalesce(v_pin.supervisor, false);
  if not coalesce(v_pin.supervisor, false) then
    if r.fecha <> fn_app_rep_hoy() then raise exception 'Solo se pueden coger pedidos de las rutas de hoy.'; end if;
    if coalesce(v_pin.prueba, false) and coalesce(r.ruta_codigo, '') not in ('99', '11') then
      raise exception 'Un repartidor de prueba no puede ver una ruta real.';
    end if;
    if v_ver then
      perform reparto_privado.consulta_limite(v_rep, 'coger', p_tienda || '-' || p_numero, 6,
                'Hoy ya has mirado 6 rutas de compañeros. Si necesitas otra, avisa en la oficina.');
    end if;
  end if;
  return jsonb_build_object(
    'repartidor', (select coalesce(nullif(nombre_corto, ''), nombre) from repartidor where codigo = r.repartidor_codigo),
    'libre', v_libre,
    -- Si la está llevando su repartidor, no se enseñan sus clientes: tiene que pasarlos él.
    'lineas', case when not v_ver then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('vt', l.venta_tienda_codigo, 'vn', l.venta_numero,
                                          'cliente', coalesce(v.nombre_cliente, l.contacto, ''), 'direccion', l.direccion, 'poblacion', l.poblacion,
                                          'bultos', l.bultos, 'total', v.total) order by l.orden, l.venta_numero)
        from reparto_linea l left join reparto_gw_venta v on v.venta_tienda_codigo = l.venta_tienda_codigo and v.venta_numero = l.venta_numero
       where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado in ('pendiente', 'viene_anterior')
         and not exists (select 1 from reparto_traspaso t where t.tienda_terminal_codigo = l.tienda_terminal_codigo and t.numero = l.numero
                            and t.venta_tienda_codigo = l.venta_tienda_codigo and t.venta_numero = l.venta_numero and t.estado in ('propuesto', 'aceptado'))),
      '[]'::jsonb) end);
end $function$;

-- ------------------------------------------------------------ Buscar una factura para la caja
create or replace function public.fn_app_rep_cobro_buscar(p_token uuid, p_texto text, p_repartidor text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_rep text := reparto_privado.sesion_como(p_token, p_repartidor); v_yo text := reparto_privado.sesion(p_token);
  v_num text := regexp_replace(coalesce(p_texto, ''), '\D', '', 'g'); v_res jsonb := '[]'::jsonb; f text;
begin
  if exists (select 1 from repartidor_pin where repartidor_codigo = v_yo and (supervisor or solo_caja)) then
    return reparto_privado.cobro_posterior_lineas(v_rep, p_texto, false) || reparto_privado.cobro_suelto_lineas(v_rep, p_texto, false);
  end if;
  if length(v_num) < 4 then return v_res; end if;
  perform reparto_privado.consulta_limite(v_yo, 'factura', v_num, 60, 'Hoy ya has buscado demasiadas facturas. Pide en la oficina que te la apunten.');
  -- El número completo, con o sin la terminación del año («1234567 26» o «1234567»), o el del albarán.
  for f in
    select distinct n from (
      select v_num n
      union all
      select regexp_replace(factura_numero, '\D', '', 'g') from reparto_gw_venta
       where factura_numero like v_num || ' %' or regexp_replace(factura_numero, '\D', '', 'g') = v_num) x
  loop
    v_res := v_res || reparto_privado.cobro_posterior_lineas(v_rep, f, false) || reparto_privado.cobro_suelto_lineas(v_rep, f, false);
  end loop;
  return coalesce((
    select jsonb_agg(distinct e) from jsonb_array_elements(v_res) e
     where e ->> 'vn' = v_num or regexp_replace(coalesce(e ->> 'factura', ''), '\D', '', 'g') = v_num
        or regexp_replace(split_part(btrim(coalesce(e ->> 'factura', '')), ' ', 1), '\D', '', 'g') = v_num), '[]'::jsonb);
end $function$;

-- ------------------------------------------------------------ Abonos sin validar: con lo que ya se ha descontado de cada uno
CREATE OR REPLACE FUNCTION reparto_privado.abonos_sin_validar()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
             'abono', true, 'vt', l.venta_tienda_codigo, 'vn', l.venta_numero, 'rt', l.tienda_terminal_codigo, 'rn', l.numero,
             'ruta', r.ruta_codigo, 'ruta_nombre', coalesce(rr.descripcion, r.ruta_codigo), 'fecha', r.fecha,
             'repartidor', coalesce(nullif(rp.nombre_corto, ''), rp.nombre),
             'cliente', coalesce(nullif(g.nombre_cliente, ''), nullif(v.nombre_cliente, ''), l.contacto, 'Sin nombre'),
             'factura', case when r.origen = 'geminiswin' then to_jsonb(g.factura_numero) else to_jsonb(v.factura_numero) end,
             'total', coalesce(g.total, v.total), 'pendiente', coalesce(g.total, v.total),
             'contado', g.forma_pago = 1, 'forma_pago', g.forma_pago_texto,
             'descontado', reparto_privado.abono_descontado(l.venta_tienda_codigo, l.venta_numero),
             'no_cobro', null, 'medio', null, 'incidencia', l.incidencia, 'nota', l.nota_repartidor,
             'hora', to_char(l.entregado_en at time zone 'Atlantic/Canary', 'DD/MM HH24:MI'))
           order by l.entregado_en, l.venta_numero)
      from reparto r
      join reparto_linea l on l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero
      left join ruta_reparto rr on rr.codigo = r.ruta_codigo
      left join repartidor rp on rp.codigo = r.repartidor_codigo
      left join venta v on r.origen <> 'geminiswin' and v.tienda_terminal_codigo = l.venta_tienda_codigo and v.numero = l.venta_numero
      left join reparto_gw_venta g on r.origen = 'geminiswin' and g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
     where r.fecha >= date '2026-11-19'
       and l.estado in ('entregado', 'liquidado') and l.abono_validado_en is null
       and not exists (select 1 from reparto_linea n2 join reparto r2 on r2.tienda_terminal_codigo = n2.tienda_terminal_codigo and r2.numero = n2.numero
                        where n2.venta_tienda_codigo = l.venta_tienda_codigo and n2.venta_numero = l.venta_numero
                          and (n2.tienda_terminal_codigo, n2.numero) <> (l.tienda_terminal_codigo, l.numero)
                          and n2.estado <> 'anulado'
                          and (r2.fecha > r.fecha or (r2.fecha = r.fecha and n2.numero > l.numero)))
       and coalesce(g.total, v.total) <= 0.005), '[]'::jsonb)
$function$;

-- ------------------------------------------------------------ Liquidar
CREATE OR REPLACE FUNCTION public.fn_app_rep_liquidar(p_token uuid, p_lineas jsonb, p_entregado numeric, p_nota text DEFAULT NULL::text, p_descuento numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_rep text := reparto_privado.sesion(p_token); v_ok boolean; x record; v_esp numeric := 0; v_n int := 0; v_id bigint;
  v_lin jsonb := '[]'::jsonb; v_tar numeric := 0; v_tal numeric := 0; /* cobro_talon */ v_repartidor text; v_ruta text; v_imp numeric; v_en timestamptz := now();
  v_desc numeric := greatest(coalesce(p_descuento, 0), 0); v_nota text := nullif(btrim(left(p_nota, 500)), '');
  v_sup boolean; v_caja boolean; v_abonos jsonb := '[]'::jsonb; v_queda numeric; v_usa numeric; a record;
begin
  perform set_config('erp.oficina', '1', true);
  select coalesce(supervisor, false), coalesce(solo_caja, false) into v_sup, v_caja from repartidor_pin where repartidor_codigo = v_rep;
  v_ok := v_sup or v_caja;
  if not coalesce(v_ok, false) then raise exception 'Solo la caja de administración puede liquidar.' using errcode = '42501'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then raise exception 'Toca las facturas que te entrega el repartidor.'; end if;
  if p_entregado is null or p_entregado < 0 then raise exception 'Escribe en «Te entrega» el dinero que te da el repartidor.'; end if;

  -- De una en una: dos cajas a la vez no pueden descontar el mismo abono.
  perform pg_advisory_xact_lock(hashtext('reparto_liquidar'));
  -- El descuento no se cree porque lo mande la pantalla: tiene que salir de abonos de verdad, del mismo cliente, ruta, día y
  -- repartidor, sin validar y sin gastar en otra liquidación; y como mucho lo que ese cliente pagó en efectivo.
  if v_desc > 0.005 then
    v_queda := round(v_desc, 2);
    for a in
      with fila as (
        select e from jsonb_array_elements(reparto_privado.por_cobrar(v_sup, v_caja) || reparto_privado.cobros_sueltos()) e
         where exists (select 1 from jsonb_array_elements(p_lineas) p
                        where btrim(p ->> 'rt') = e ->> 'rt' and (p ->> 'rn')::bigint = (e ->> 'rn')::bigint
                          and btrim(p ->> 'vt') = e ->> 'vt' and (p ->> 'vn')::bigint = (e ->> 'vn')::bigint)
      ), cobrado as (
        select e ->> 'ruta' ruta, e ->> 'fecha' fecha, e ->> 'repartidor' rep, e ->> 'cliente' cliente, sum((e ->> 'pendiente')::numeric) importe
          from fila where coalesce(e ->> 'medio', 'efectivo') not in ('tarjeta', 'talon') group by 1, 2, 3, 4
      ), abono as (
        select e ->> 'vt' vt, (e ->> 'vn')::bigint vn, e ->> 'ruta' ruta, e ->> 'fecha' fecha, e ->> 'repartidor' rep, e ->> 'cliente' cliente,
               abs((e ->> 'total')::numeric) - (e ->> 'descontado')::numeric libre
          from jsonb_array_elements(reparto_privado.abonos_sin_validar()) e
          join reparto_linea l on l.tienda_terminal_codigo = e ->> 'rt' and l.numero = (e ->> 'rn')::bigint
                              and l.venta_tienda_codigo = e ->> 'vt' and l.venta_numero = (e ->> 'vn')::bigint
         where (e ->> 'total')::numeric < 0 and l.cobro_posterior_por is null
      )
      select b.vt, b.vn,
             greatest(least(b.libre, c.importe - coalesce(sum(b.libre) over (partition by b.ruta, b.fecha, b.rep, b.cliente
                                                                    order by b.vt, b.vn rows between unbounded preceding and 1 preceding), 0)), 0) tope
        from abono b join cobrado c on c.ruta is not distinct from b.ruta and c.fecha = b.fecha and c.rep is not distinct from b.rep and c.cliente = b.cliente
       where b.libre > 0.005
       order by b.vt, b.vn
    loop
      v_usa := round(least(a.tope, v_queda), 2);
      continue when v_usa <= 0;
      v_abonos := v_abonos || jsonb_build_object('vt', a.vt, 'vn', a.vn, 'importe', v_usa);
      v_queda := v_queda - v_usa;
    end loop;
    if v_queda > 0.01 then
      raise exception 'El abono que se quiere descontar ya está usado, validado o no es de ese cliente. Vuelve a cargar la lista.';
    end if;
  end if;

  if v_desc > 0 then v_nota := left(coalesce(v_nota || ' · ', '') || 'Abono descontado: ' || to_char(round(v_desc, 2), 'FM999990.00') || ' €', 500); end if;
  insert into reparto_liquidacion (recibido_por, entregado, nota, en)
  values (v_rep, round(p_entregado, 2), v_nota, v_en) returning id into v_id;

  for x in
    select s.id sid, s.venta_tienda_codigo vt, s.venta_numero vn, s.medio, s.repartidor_codigo srep, g.total, g.total_pagado, g.factura_numero, g.nombre_cliente
      from (select distinct btrim(e ->> 'vt') vt, (e ->> 'vn')::bigint vn from jsonb_array_elements(p_lineas) e where e ->> 'rt' = 'SUELTO') j
      join reparto_cobro_suelto s on s.venta_tienda_codigo = j.vt and s.venta_numero = j.vn and s.liquidacion_id is null
      join reparto_gw_venta g on g.venta_tienda_codigo = s.venta_tienda_codigo and g.venta_numero = s.venta_numero
       for update of s
  loop
    v_imp := round(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 2);
    if x.medio = 'tarjeta' then v_tar := v_tar + v_imp; elsif x.medio = 'talon' then v_tal := v_tal + v_imp; else v_esp := v_esp + v_imp; end if; v_n := v_n + 1;
    v_repartidor := coalesce(v_repartidor, x.srep);
    update reparto_cobro_suelto set liquidacion_id = v_id, liquidado_en = v_en where id = x.sid;
    v_lin := v_lin || jsonb_build_object('rt', 'SUELTO', 'rn', 0, 'vt', x.vt, 'vn', x.vn, 'factura', x.factura_numero, 'cliente', x.nombre_cliente, 'importe', v_imp, 'medio', x.medio);
  end loop;

  for x in
    select l.tienda_terminal_codigo rt, l.numero rn, l.venta_tienda_codigo vt, l.venta_numero vn, l.estado, l.motivo_no_cobro, l.incidencia, l.cobro_medio, l.marcado_por mpor, l.abono_validado_en, l.cobro_posterior_por,
           r.repartidor_codigo rrep, r.ruta_codigo rruta, g.total, g.total_pagado, g.factura_numero, g.nombre_cliente
      from (select distinct btrim(e ->> 'rt') rt, (e ->> 'rn')::bigint rn, btrim(e ->> 'vt') vt, (e ->> 'vn')::bigint vn from jsonb_array_elements(p_lineas) e) j
      join reparto_linea l on l.tienda_terminal_codigo = j.rt and l.numero = j.rn and l.venta_tienda_codigo = j.vt and l.venta_numero = j.vn
      join reparto r on r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
      left join reparto_gw_venta g on g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
       for update of l
  loop
    if x.estado <> 'entregado' then
      raise exception 'La factura % ya no está pendiente de liquidar (está «%»). Vuelve a cargar la lista.', coalesce(x.factura_numero, x.vt || '/' || x.vn), x.estado;
    end if;
    if x.motivo_no_cobro is not null then
      raise exception 'La factura % se entregó sin cobrar: la cobra administración, no se liquida aquí.', coalesce(x.factura_numero, x.vt || '/' || x.vn);
    end if;
    if x.incidencia is not null then
      raise exception 'La factura % se entregó con incidencia: no está cobrada, la revisa administración.', coalesce(x.factura_numero, x.vt || '/' || x.vn);
    end if;
    v_imp := round(coalesce(x.total, 0) - coalesce(x.total_pagado, 0), 2);
    if v_imp < 0 and x.cobro_posterior_por is not null and reparto_privado.abono_descontado(x.vt, x.vn) > 0.005 then
      raise exception 'El abono % ya se descontó en otra liquidación: quítalo de la caja del repartidor.', coalesce(x.factura_numero, x.vt || '/' || x.vn);
    end if;
    if v_imp < 0 and x.cobro_posterior_por is null then v_imp := 0; end if;
    if x.cobro_medio = 'tarjeta' then v_tar := v_tar + v_imp; elsif x.cobro_medio = 'talon' then v_tal := v_tal + v_imp; else v_esp := v_esp + v_imp; end if; v_n := v_n + 1;
    v_repartidor := coalesce(v_repartidor, x.cobro_posterior_por, x.mpor, x.rrep); v_ruta := coalesce(v_ruta, x.rruta);
    update reparto_linea set estado = 'liquidado', liquidacion_id = v_id, liquidado_en = v_en, actualizado_en = now()
     where tienda_terminal_codigo = x.rt and numero = x.rn and venta_tienda_codigo = x.vt and venta_numero = x.vn;
    v_lin := v_lin || jsonb_build_object('rt', x.rt, 'rn', x.rn, 'vt', x.vt, 'vn', x.vn, 'factura', x.factura_numero, 'cliente', x.nombre_cliente, 'importe', v_imp, 'medio', coalesce(x.cobro_medio, 'efectivo'));
  end loop;
  if v_n <> (select count(distinct (e ->> 'rt', e ->> 'rn', e ->> 'vt', e ->> 'vn')) from jsonb_array_elements(p_lineas) e) then
    raise exception 'Alguna de esas facturas ya no está en el reparto. Vuelve a cargar la lista.';
  end if;
  v_desc := greatest(least(v_desc, v_esp), 0);
  v_esp := round(v_esp - v_desc, 2);
  update reparto_liquidacion set esperado = v_esp, tarjeta = v_tar, talon = v_tal,
         abonos = nullif(v_abonos, '[]'::jsonb), facturas = v_n, lineas = v_lin, repartidor_codigo = v_repartidor, ruta_codigo = v_ruta where id = v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'en', v_en, 'esperado', v_esp, 'tarjeta', v_tar, 'talon', v_tal, 'entregado', round(p_entregado, 2), 'facturas', v_n, 'descuento', v_desc);
end $function$;
