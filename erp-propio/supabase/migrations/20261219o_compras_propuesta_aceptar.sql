-- Compras: la propuesta del proveedor se aplica al pedido del ERP y lo deja aceptado (Rober, 6/12/2026).
-- Circuito: el Gestor sugiere el pedido → se manda al proveedor → E-milio coge su propuesta y la cruza con el pedido →
-- en Correo de proveedores se decide cada diferencia (reclamar / aceptar / excluir) → «Aceptar el pedido» pasa esas
-- decisiones al pedido (precios, cantidades, líneas que no van) y lo deja «confirmado» → solo entonces sale el Excel para
-- Gemma. («Es ahí cuando se modifican los precios, se valida el pedido al proveedor y, una vez que esté todo perfecto, se
-- saca el Excel y se sube a GeminisWin».)
-- Las reglas son las mismas que ya usaba «Exportar a Excel (GeminisWin)» en el navegador (CorreoProveedores.tsx):
--   · excluir (cualquier diferencia) o faltan + aceptar → la línea sale del pedido;
--   · menos/más + aceptar → la cantidad pasa a la que sirve el proveedor;
--   · precio + aceptar → precio (y descuento) del documento; variación pequeña sin incidencia → también;
--   · descuento que trae el documento por línea → siempre;
--   · reclamar → la línea queda como se pidió.
-- «n» es la posición de la línea en fn_compras_pedido_excel_gw: primero las líneas con artículo (por nº de línea) y
-- después las de artículos sin dar de alta.
-- Exige que todas las diferencias estén decididas. Al pasar a «confirmado», las peticiones de clientes pasan solas a
-- «tramitada» (trigger de 20261101_peticiones_flujo_estados). Los totales los recalcula el navegador después, como en la ficha.

alter table public.correo_proveedor_documento
  add column if not exists propuesta_aplicada_en timestamptz,
  add column if not exists propuesta_aplicada_por text;
comment on column public.correo_proveedor_documento.propuesta_aplicada_en is
  'Cuándo se pasaron al pedido del ERP las decisiones de esta propuesta (fn_compras_propuesta_aceptar) y quedó aceptado.';

create or replace function public.fn_compras_propuesta_aceptar(p_documento bigint)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  d record;
  v_estado text;
  v_dec jsonb;
  v_c jsonb;
  v_sin_decidir int;
  v_quitadas int := 0;
  v_cambiadas int := 0;
  v_reclamadas int := 0;
  r record;
  v_cant numeric; v_precio numeric; v_dto numeric;
  m jsonb; p jsonb; aj jsonb; dl jsonb; tm text;
  v_quien text := coalesce((select nombre from empleado where auth_user_id = auth.uid() limit 1), 'ERP');
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select * into d from correo_proveedor_documento where id = p_documento;
  if not found then raise exception 'No existe el documento %.', p_documento; end if;
  if d.tipo <> 'propuesta' then raise exception 'Solo se aplica una propuesta o confirmación del proveedor.'; end if;
  if d.pedido_origen is distinct from 'ERP' or d.pedido_numero is null then
    raise exception 'Esta propuesta no es de un pedido hecho en el ERP.';
  end if;
  if d.comprobacion is null then raise exception 'La propuesta todavía no está cruzada con el pedido.'; end if;
  if d.propuesta_aplicada_en is not null then raise exception 'Esta propuesta ya se aplicó al pedido.'; end if;

  select estado into v_estado from pedido_proveedor
   where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero for update;
  if v_estado is null then raise exception 'No encuentro el pedido %.', d.pedido_numero; end if;
  if v_estado not in ('pendiente', 'confirmado') then
    raise exception 'El pedido está «%»: ya no se cambia.', v_estado;
  end if;

  v_c := d.comprobacion;
  v_dec := coalesce(d.decisiones, '{}'::jsonb);
  select count(*) into v_sin_decidir from (
    select t, (x->>'n') n from (values ('faltan'), ('menos'), ('mas'), ('precio')) v(t),
           jsonb_array_elements(coalesce(v_c->t, '[]'::jsonb)) x) q
   where not v_dec ? (q.t || ':' || q.n);
  if v_sin_decidir > 0 then
    raise exception 'Quedan % diferencias sin decidir (reclamar, aceptar o excluir).', v_sin_decidir;
  end if;

  for r in
    select 'L' tipo, l.linea, l.cantidad, l.precio_compra precio, coalesce(l.descuento_pct, 0) dto,
           row_number() over (order by l.linea) n
      from pedido_proveedor_linea l
     where l.tienda_terminal_codigo = d.pedido_tienda and l.numero = d.pedido_numero
    union all
    select 'S', s.linea, s.cantidad, s.precio, coalesce(s.descuento_pct, 0),
           (select count(*) from pedido_proveedor_linea l2
             where l2.tienda_terminal_codigo = d.pedido_tienda and l2.numero = d.pedido_numero)
           + row_number() over (order by s.linea)
      from pedido_proveedor_linea_sin_alta s
     where s.tienda_terminal_codigo = d.pedido_tienda and s.numero = d.pedido_numero
  loop
    v_cant := r.cantidad; v_precio := r.precio; v_dto := r.dto;
    if exists (select 1 from (values ('faltan'), ('menos'), ('mas'), ('precio')) v(t) where v_dec->>(t || ':' || r.n) = 'excluir')
       or v_dec->>('faltan:' || r.n) = 'aceptar' then
      if r.tipo = 'L' then
        delete from pedido_proveedor_linea where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      else
        delete from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      end if;
      v_quitadas := v_quitadas + 1;
      continue;
    end if;
    if exists (select 1 from jsonb_each_text(v_dec) e where e.key like '%:' || r.n and e.value = 'reclamar') then
      v_reclamadas := v_reclamadas + 1;
    end if;
    dl := v_c->'dto_lineas'->(r.n::text);
    if dl is not null then v_dto := (dl->>1)::numeric; end if;
    select x into m from jsonb_array_elements(coalesce(v_c->'menos', '[]')) x where (x->>'n')::int = r.n limit 1;
    tm := 'menos';
    if m is null then
      select x into m from jsonb_array_elements(coalesce(v_c->'mas', '[]')) x where (x->>'n')::int = r.n limit 1;
      tm := 'mas';
    end if;
    if m is not null and v_dec->>(tm || ':' || r.n) = 'aceptar' and m->>'servido' is not null then
      v_cant := (m->>'servido')::numeric;
    end if;
    select x into p from jsonb_array_elements(coalesce(v_c->'precio', '[]')) x where (x->>'n')::int = r.n limit 1;
    select x into aj from jsonb_array_elements(coalesce(v_c->'ajustes', '[]')) x where (x->>'n')::int = r.n limit 1;
    if p is not null and v_dec->>('precio:' || r.n) = 'aceptar' and p->>'precio_documento' is not null then
      v_precio := coalesce((p->>'precio_bruto_documento')::numeric, (p->>'precio_documento')::numeric);
      v_dto := case when p->>'precio_bruto_documento' is not null then coalesce((p->>'descuento_documento')::numeric, 0) else 0 end;
    elsif p is null and aj is not null then
      v_precio := coalesce((aj->>'precio_bruto_documento')::numeric, (aj->>'precio_documento')::numeric);
      v_dto := case when aj->>'precio_bruto_documento' is not null then coalesce((aj->>'descuento_documento')::numeric, 0) else 0 end;
    end if;
    if v_cant <= 0 then
      if r.tipo = 'L' then
        delete from pedido_proveedor_linea where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      else
        delete from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      end if;
      v_quitadas := v_quitadas + 1;
      continue;
    end if;
    if v_cant is distinct from r.cantidad or v_precio is distinct from r.precio or v_dto is distinct from r.dto then
      if r.tipo = 'L' then
        update pedido_proveedor_linea
           set cantidad = v_cant,
               total_unidades = case when total_unidades is null or total_unidades = cantidad then v_cant else total_unidades end,
               precio_compra = v_precio, descuento_pct = v_dto
         where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      else
        update pedido_proveedor_linea_sin_alta set cantidad = v_cant, precio = v_precio, descuento_pct = v_dto
         where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero and linea = r.linea;
      end if;
      v_cambiadas := v_cambiadas + 1;
    end if;
  end loop;

  if v_estado = 'pendiente' then
    update pedido_proveedor set estado = 'confirmado'
     where tienda_terminal_codigo = d.pedido_tienda and numero = d.pedido_numero;
  end if;
  update correo_proveedor_documento
     set propuesta_aplicada_en = now(), propuesta_aplicada_por = v_quien,
         ajustes_aplicados_en = coalesce(ajustes_aplicados_en, now()), estado = 'revisado'
   where id = p_documento;

  return jsonb_build_object('tienda', d.pedido_tienda, 'numero', d.pedido_numero,
    'cambiadas', v_cambiadas, 'quitadas', v_quitadas, 'reclamadas', v_reclamadas);
end $$;
revoke all on function public.fn_compras_propuesta_aceptar(bigint) from public, anon;
grant execute on function public.fn_compras_propuesta_aceptar(bigint) to authenticated;
