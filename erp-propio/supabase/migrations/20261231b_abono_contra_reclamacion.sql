-- Abono de un proveedor (factura o albarán en negativo) que llega por correo (Rober, 31/12/2026: «no es un pedido sin
-- confirmar: hay que crear el abono y contabilizarlo contra la reclamación»):
--  · nunca se compara con el pedido;
--  · se cuadra contra las reclamaciones abiertas del Gestor de Devoluciones, el correo queda atendido y Gemma recibe el
--    encargo de meter la compra negativa en GeminisWin. Todo en la misma operación.

create or replace function public.fn_correo_abono_sin_comparar() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if new.tipo in ('factura', 'albaran') and new.total < 0 then
    new.comprobacion := null;
    new.diferencias := null;
  end if;
  return new;
end $f$;
create or replace trigger trg_correo_y_abono before insert or update of tipo, total, comprobacion, diferencias
  on public.correo_proveedor_documento for each row execute function public.fn_correo_abono_sin_comparar();
update public.correo_proveedor_documento set diferencias = null, comprobacion = null
 where tipo in ('factura', 'albaran') and total < 0 and estado = 'nuevo';

alter table public.rotura_cuadre add column if not exists gemma_orden bigint references public.agente_orden(id);

-- Cuadra (con fn_rotura_cuadrar_app, que hace sus comprobaciones), cierra el correo del abono y encarga la compra negativa.
create or replace function public.fn_rotura_abono_cuadrar(p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare
  v_doc bigint := nullif(p ->> 'documento_correo', '')::bigint;
  d public.correo_proveedor_documento; c public.rotura_cuadre; r jsonb; v_lista text; v_nombre text; v_orden bigint; v_quien text := public.fn_empleado_actual();
begin
  if not public.fn_puede('/gestor-roturas') then raise exception 'Sin permiso para cuadrar abonos.' using errcode = '42501'; end if;
  if v_doc is not null then
    if not public.fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos.' using errcode = '42501'; end if;
    select * into d from public.correo_proveedor_documento where id = v_doc for update;
    if not found then raise exception 'No existe el documento %.', v_doc using errcode = '22023'; end if;
    if d.estado not in ('nuevo', 'error') then raise exception 'Ese abono ya está atendido.' using errcode = '22023'; end if;
    if coalesce(d.total, 0) >= 0 then raise exception 'Ese documento no es un abono.' using errcode = '22023'; end if;
    p := p || jsonb_build_object('documento_numero', d.documento_numero);
  end if;

  r := public.fn_rotura_cuadrar_app(p);
  select * into c from public.rotura_cuadre where id = (r ->> 'cuadre_id')::bigint;

  if v_doc is not null then
    if c.proveedor_codigo is distinct from d.proveedor_codigo then raise exception 'El abono es de otro proveedor.' using errcode = '22023'; end if;
    update public.rotura_cuadre set documento_fecha = d.documento_fecha, total = abs(d.total) where id = c.id;
    update public.correo_proveedor_documento set estado = 'revisado', revisado_en = now(), revisado_por = v_quien where id = v_doc;
  end if;

  select nombre into v_nombre from public.proveedor where codigo = c.proveedor_codigo;
  select string_agg(format(E'\n· artículo %s (ref. %s) %s: cantidad %s, precio %s, almacén %s [%s]', articulo_codigo, coalesce(articulo_referencia, '?'),
                           coalesce(articulo_descripcion, ''), trim_scale(-abs(cantidad)), coalesce(trim_scale(importe_estimado)::text, 'el que ponga el abono'),
                           case when origen_rotura = 'FALTA' then '04' else '06' end, numero), '' order by id)
    into v_lista from public.rotura_expediente where lote_cuadre = c.id and tipo_cuadre = 'ABONO';
  if v_lista is not null then
    insert into public.agente_orden (agente, orden, parametros)
    values ('geminis_pc', 'encargo', jsonb_build_object('tipo', 'abono_rotura', 'cuadre', c.id, 'documento', v_doc, 'texto',
      'ABONO de proveedor ' || c.proveedor_codigo || coalesce(' ' || v_nombre, '') || coalesce(', documento ' || c.documento_numero, '')
      || coalesce(' del ' || to_char(d.documento_fecha, 'DD/MM/YYYY'), '')
      || '. Mete en GeminisWin una compra NEGATIVA nueva a ese proveedor con estas líneas (roturas contra el almacén 06, faltas contra el 04; si hay de las dos, una compra para cada almacén):'
      || v_lista
      || coalesce(E'\nTotal que pone el abono: ' || trim_scale(d.total) || ' €. Si no cuadra al céntimo, no lo fuerces: dilo en el resultado.', '')
      || E'\nNo toques la compra original y no la liquides. Cuando esté guardada, empieza el resultado por «ABONO OK compra NÚMERO»; si no has podido, explica por qué.'))
    returning id into v_orden;
    update public.rotura_cuadre set gemma_orden = v_orden where id = c.id;
  end if;
  return r || jsonb_build_object('gemma_orden', v_orden);
end $f$;
revoke all on function public.fn_rotura_abono_cuadrar(jsonb) from public, anon;
grant execute on function public.fn_rotura_abono_cuadrar(jsonb) to authenticated;

-- Gemma contesta «ABONO OK compra N»: el lote queda registrado en GeminisWin sin que nadie lo marque.
create or replace function public.fn_rotura_abono_registrado_por_gemma() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.estado = 'hecha' and new.parametros ->> 'tipo' = 'abono_rotura' and new.resultado ~* '^\W*ABONO OK' then
    update public.rotura_cuadre set registrado_geminis_en = now(), registrado_geminis_por = 'Gemma'
     where gemma_orden = new.id and registrado_geminis_en is null;
  end if;
  return null;
end $f$;
create or replace trigger trg_rotura_abono_registrado after update of estado, resultado on public.agente_orden
  for each row execute function public.fn_rotura_abono_registrado_por_gemma();

-- El correo «Documento de proveedor cuadrado» ya no manda a hacer el Excel si lo tiene Gemma.
do $mig$
declare v text := pg_get_functiondef('public.fn_rotura_avisar_compras(text,text)'::regprocedure); w text;
begin
  if v like '%gemma_orden%' then return; end if;
  w := replace(v, $a$    if v_cuadre.pdf_ruta is not null and exists$a$,
$b$    if v_cuadre.gemma_orden is not null then
      v_html := left(v_html, strpos(v_html, '<p><b>Falta registrarlo') - 1) || '<p>Gemma tiene el encargo de meter la compra negativa en GeminisWin. No tienes que hacer nada.</p>';
    end if;
    if v_cuadre.pdf_ruta is not null and exists$b$);
  if w = v then raise exception 'fn_rotura_avisar_compras no es la esperada.'; end if;
  execute w;
end $mig$;
