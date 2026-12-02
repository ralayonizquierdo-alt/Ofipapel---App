-- PDF de presupuestos para las tabletas de los comerciales (2/12/2026).
-- GeminisWin guarda el PDF en \\SERVER-OFIPAPEL\Aplicaciones\PDF_PRESUPUESTOS\<código del comercial>\ y un programa del PC de oficina
-- (scripts/presupuestos/enviar_presupuestos.py) lo sube aquí; el ERP se lo manda por correo al comercial con el PDF adjunto.
-- El correo del comercial es el de su ficha de empleado, en el departamento «Comerciales» de Fichajes.

insert into storage.buckets (id, name, public) values ('presupuestos_pdf', 'presupuestos_pdf', false) on conflict (id) do nothing;

create table if not exists public.presupuesto_pdf_envio (
  id bigserial primary key,
  comercial_codigo text not null,
  archivo text not null,
  ruta text not null,
  para text not null,
  correo_id bigint,
  creado_en timestamptz not null default now()
);
comment on table public.presupuesto_pdf_envio is 'PDF de presupuestos reenviados a los comerciales (uno por PDF recibido del PC de oficina).';
alter table public.presupuesto_pdf_envio enable row level security;
drop policy if exists presupuesto_pdf_envio_lectura on public.presupuesto_pdf_envio;
create policy presupuesto_pdf_envio_lectura on public.presupuesto_pdf_envio for select to authenticated
  using (fn_puede_alguno('{/pedidos,/presupuestos}'::text[]));

-- Clave del programa del PC (solo la huella; la clave vive en el PC).
create table if not exists reparto_privado.puente_presupuestos (
  id smallserial primary key,
  equipo text not null,
  clave_sha256 text not null unique,
  creado_en timestamptz not null default now()
);
revoke all on reparto_privado.puente_presupuestos from public, anon, authenticated;

create or replace function public.fn_presupuestos_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select length(coalesce(p_clave, '')) >= 32
     and exists (select 1 from reparto_privado.puente_presupuestos c where c.clave_sha256 = encode(sha256(convert_to(p_clave, 'UTF8')), 'hex'))
$$;
revoke all on function public.fn_presupuestos_clave_ok(text) from public, anon, authenticated;

-- Pone en la cola de correo el PDF ya subido al almacén, para el comercial con ese código de empleado.
create or replace function public.fn_presupuesto_pdf_ingesta(p_comercial text, p_archivo text, p_ruta text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_email text; v_nombre text; v_id bigint; v_html text; v_archivo text := left(btrim(coalesce(p_archivo, '')), 120);
begin
  select nullif(btrim(e.email), ''), coalesce(nullif(btrim(e.nombre_corto), ''), e.nombre) into v_email, v_nombre
    from fichaje_empleado f
    join empleado e on e.codigo = f.empleado_codigo
    join fichaje_departamento d on d.codigo = f.departamento_codigo
   where f.empleado_codigo = p_comercial and coalesce(f.activo, true) and d.nombre = 'Comerciales';
  if not found then raise exception 'No hay ningún comercial activo con el código «%».', p_comercial; end if;
  if v_email is null or v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$' then
    raise exception 'El comercial % no tiene un correo válido en su ficha de empleado.', p_comercial;
  end if;
  if v_archivo = '' or p_ruta like '%..%' or p_ruta not like p_comercial || '/%'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'presupuestos_pdf' and o.name = p_ruta) then
    raise exception 'El PDF no está subido.';
  end if;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px">Hola ' || replace(replace(replace(coalesce(v_nombre, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
         || ',<br><br>Te mando el PDF «' || replace(replace(replace(v_archivo, '&', '&amp;'), '<', '&lt;'), '>', '&gt;') || '» desde la oficina.<br><br>Ofipapel</div>';
  insert into correo_pendiente (para, asunto, cuerpo_html, origen, buzon, adjuntos)
  values (v_email, left('Ofipapel · PDF ' || v_archivo, 200), v_html, 'presupuesto_pdf', 'general',
          jsonb_build_array(jsonb_build_object('bucket', 'presupuestos_pdf', 'ruta', p_ruta, 'nombre', v_archivo)))
  returning id into v_id;
  insert into presupuesto_pdf_envio (comercial_codigo, archivo, ruta, para, correo_id) values (p_comercial, v_archivo, p_ruta, v_email, v_id);
  return jsonb_build_object('ok', true, 'correo_id', v_id, 'para', v_email);
end $$;
revoke all on function public.fn_presupuesto_pdf_ingesta(text, text, text) from public, anon, authenticated;

-- Ajuste posterior (mismo día): para poder PROBAR el circuito sin escribir a un comercial, también vale Gerencia (ROBER, DAVID, LUIS).
-- Ver la migración aplicada «presupuestos_pdf_prueba_gerencia»: la función cambia solo en «d.nombre in ('Comerciales', 'Gerencia')».
