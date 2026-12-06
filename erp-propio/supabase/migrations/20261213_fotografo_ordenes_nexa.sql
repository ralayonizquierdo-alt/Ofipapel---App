-- FOTÓGRAFO ← NEXA (Rober, 6/12/2026: «Y NEXA es quien manda al Fotógrafo también»).
--
-- NEXA da las órdenes con fn_agente_ordenar (nivel 2: propone y la persona dice «sí»), igual que a E-milio y a Virgilio:
--   · pasar_ahora                                   → hace una tanda ya (y sigue solo si queda trabajo).
--   · buscar {"articulo"|"referencia", "como"}      → vuelve a buscar la foto de ese artículo con ese texto (como se
--                                                     hizo con los pendrives Kingston/SanDisk) y la busca ya.
--   · pausar / reanudar                             → parado de verdad: hasta ahora «pausar» lo marcaba parado pero los
--                                                     pedidos lo seguían despertando. Ya no.
-- Una foto que ya está en la carpeta (escrita) no se toca. La orden queda en agente_orden (con auditoría) y la cierra
-- la propia Edge Function al terminar la tanda, con lo que hizo.

update public.agente set ordenes = array['pasar_ahora', 'buscar', 'pausar', 'reanudar'] where codigo = 'fotografo';

-- Parado = no hay trabajo: ni pedidos, ni filas nuevas, ni la pasada de la noche lo despiertan.
create or replace function public.fn_fotografo_hay_trabajo()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from agente where codigo = 'fotografo' and activo)
     and exists (
    select 1 from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_mes() < 200))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and not (f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null))
$$;

-- fn_fotografo_tomar: parado, el agente (sin sesión) no reserva nada.
do $$
declare d text := pg_get_functiondef('public.fn_fotografo_tomar(int,boolean)'::regprocedure);
        ancla text := E'  if auth.uid() is not null and not fn_puede(''/gestor-pedidos-proveedor'') then raise exception ''Sin permiso.''; end if;\n';
begin
  if position('Parado: no reservo' in d) > 0 then return; end if;
  if position(ancla in d) = 0 then raise exception 'fn_fotografo_tomar ha cambiado: revisar a mano.'; end if;
  d := replace(d, ancla, ancla
    || E'  -- Parado: no reservo nada.\n'
    || E'  if auth.uid() is null and not exists (select 1 from agente a where a.codigo = ''fotografo'' and a.activo) then return; end if;\n');
  execute d;
end $$;

-- Antes de apuntar una orden al Fotógrafo: «buscar» prepara la fila; con el agente parado, ni buscar ni pasar.
create or replace function public.fn_fotografo_orden_preparar()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_que text := btrim(coalesce(new.parametros->>'articulo', new.parametros->>'referencia', ''));
        v_como text := btrim(coalesce(new.parametros->>'como', ''));
        n int;
begin
  if new.agente <> 'fotografo' or new.orden not in ('pasar_ahora', 'buscar') then return new; end if;
  if not exists (select 1 from agente where codigo = 'fotografo' and activo) then
    raise exception 'El Fotógrafo está parado: dile primero «reanudar».';
  end if;
  if new.orden = 'pasar_ahora' then return new; end if;

  if v_que = '' or length(v_como) < 4 then
    raise exception 'Para «buscar» hace falta el artículo (o la referencia del proveedor) y cómo buscarlo: {"articulo": "132755", "como": "Kingston pendrive 512GB"}.';
  end if;
  update foto_articulo_nuevo f set
         estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null, foto_ancho = null, foto_alto = null,
         revision = null, aprobada_por = null, aprobada_en = null,
         buscar_como = left(v_como, 200), icecat_buscado_en = null, google_buscado_en = null, tomada_en = null,
         aviso = null, actualizado_en = now()
   where (f.articulo_codigo = v_que or f.ref_normal = fn_ref_normal(v_que))
     and f.estado in ('sin_foto', 'revisar', 'descartada', 'aprobada', 'emparejada');
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from foto_articulo_nuevo f where (f.articulo_codigo = v_que or f.ref_normal = fn_ref_normal(v_que))) then
      raise exception 'La foto de «%» ya está en la carpeta: esa no la cambio por orden.', v_que;
    end if;
    raise exception 'No tengo «%» en mi lista de fotos (Gestor de Pedidos 2.0 → Fotos).', v_que;
  end if;
  new.parametros := new.parametros || jsonb_build_object('fotos', n);
  return new;
end $$;
revoke all on function public.fn_fotografo_orden_preparar() from public, anon, authenticated;

drop trigger if exists trg_fotografo_orden on public.agente_orden;
create trigger trg_fotografo_orden before insert on public.agente_orden
  for each row when (new.agente = 'fotografo') execute function public.fn_fotografo_orden_preparar();

-- Lo que NEXA sabe de cada agente.
update public.nexa_operacion set notas = 'NEXA es la encargada de los agentes: propone la orden y la persona dice «sí». '
  || 'Fotógrafo (fotografo): pasar_ahora · buscar {"articulo": "<código o referencia>", "como": "<texto para buscar su foto>"} · pausar · reanudar.'
 where codigo = 'funcion:fn_agente_ordenar';
update public.nexa_operacion set notas = 'p_agente: correo_proveedores (E-milio), whatsapp_bot (Whacimara), vigilante (Virgilio), geminis_pc (Geminio), fotografo (Fotógrafo); p_orden: el número de la función en la ficha.'
 where codigo = 'funcion:fn_agente_funcion_activar';

-- Ficha del hub.
update public.agente_funcion set texto = 'Lo dejo todo en el Gestor de Pedidos 2.0 → «Fotos». Guardo de dónde salió cada foto y quién la aprobó. Me manda NEXA: le podéis pedir que me diga «pasa ahora», «busca otra vez la foto de tal artículo como…», «para» o «sigue». Encargo puntual: cambiar las 232 fotos malas de la web; la vieja nunca se borra, se guarda como .anterior.'
 where agente = 'fotografo' and clave is null;

-- Lo que NEXA manda buscar va primero en la cola (si no, esperaría detrás de todos los artículos nuevos).
do $$
declare d text := pg_get_functiondef('public.fn_fotografo_tomar(int,boolean)'::regprocedure);
        antes text := 'order by (f.tipo = ''nuevo'') desc, f.id';
begin
  if position('(f.buscar_como is not null and f.google_buscado_en is null) desc' in d) > 0 then return; end if;
  if position(antes in d) = 0 then raise exception 'fn_fotografo_tomar ha cambiado: revisar a mano.'; end if;
  d := replace(d, antes, 'order by (f.buscar_como is not null and f.google_buscado_en is null) desc, (f.tipo = ''nuevo'') desc, f.id');
  execute d;
end $$;
