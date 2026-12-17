-- Espejo de ContaNet (notas 614, 623, 628 y 644; Rober, 17/12/2026: «copiamos todo»).
--
-- ContaNet guarda la contabilidad en ficheros propios (no en SQL). scripts/contanet/espejo_contanet.py, en el PC de
-- Mónica, lee SOLO LECTURA el diario (EXTRAnn.NSd, registro de 405 bytes) y el plan de cuentas (PLANCnn.NSd, 653 bytes)
-- de la empresa, los descifra y los manda por la función espejo-cn-ingesta. Cada pasada es una CARGA COMPLETA: entra
-- entera en cn_apunte / cn_cuenta con su carga_id y, solo si llega completa, sustituye a la anterior. Así nunca queda a
-- medias y un asiento borrado o renumerado en ContaNet desaparece también aquí.
--
-- Mapa del diario (offsets desde 0, ASCII salvo los «double» little-endian de 8 bytes), comprobado contra el CSV que
-- exportó ContaNet en noviembre (538 de 540 líneas cruzadas idénticas; las 2 restantes no estaban en el trozo del CSV):
--   0-5 fecha («C» = década 2020 + último dígito del año + MMDD) · 6-13 cuenta · 16-17 diario (00 normal, 98 ventas GW)
--   18 punteo · 19 tipo (1 normal, A apertura, 2…) · 20-25 nº de asiento · 26-60 concepto · 61 D/H (1 debe, 2 haber)
--   62 importe con signo (haber en negativo) · 70 factor pesetas · 78 importe en pesetas · 95 importe en divisa
--   126-131 fecha de alta (mismo formato que la fecha)
-- Plan: 0-9 código · 10-44 nombre · 45 nivel.
--
-- Solo los administradores (gerencia) leen estas tablas. Son una copia que se rehace cada noche, como gw_venta: no
-- llevan auditoría por fila (serían ~280.000 filas cada noche en el registro); la lleva cn_carga, que dice quién,
-- cuándo, cuántas y con qué resultado.

create table if not exists cn_carga (
  id bigint generated always as identity primary key,
  empresa text not null,                       -- número de empresa en ContaNet (22 = Ofipapel 2026)
  ejercicio integer,
  equipo text,
  fichero_modificado text,                     -- fecha del EXTRAnn.NSd en el PC
  empezada_en timestamptz not null default now(),
  terminada_en timestamptz,
  estado text not null default 'cargando' check (estado in ('cargando', 'completa', 'sustituida', 'fallida')),
  registros_leidos integer,                    -- registros del fichero
  registros_raros integer,                     -- registros que no pasan la validación (no se cargan)
  apuntes integer not null default 0,
  cuentas integer not null default 0,
  suma_importes numeric(16,2),                 -- debe − haber de todo el diario: tiene que ser 0
  error text
);
create index if not exists cn_carga_empresa_idx on cn_carga (empresa, id desc);

create table if not exists cn_apunte (
  carga_id bigint not null references cn_carga (id) on delete cascade,
  n integer not null,                          -- posición del registro en el fichero
  fecha date not null,
  cuenta text not null,
  diario text,
  punteo text,
  tipo text,
  asiento integer not null,
  concepto text,
  debe numeric(14,2) not null default 0,
  haber numeric(14,2) not null default 0,
  importe_pesetas numeric(16,2),
  fecha_alta date,
  primary key (carga_id, n)
);
create index if not exists cn_apunte_cuenta_idx on cn_apunte (carga_id, cuenta, fecha);
create index if not exists cn_apunte_asiento_idx on cn_apunte (carga_id, asiento);

create table if not exists cn_cuenta (
  carga_id bigint not null references cn_carga (id) on delete cascade,
  codigo text not null,
  nombre text,
  nivel smallint,
  primary key (carga_id, codigo)
);

alter table cn_carga enable row level security;
alter table cn_apunte enable row level security;
alter table cn_cuenta enable row level security;
drop policy if exists cn_carga_lee on cn_carga;
create policy cn_carga_lee on cn_carga for select to authenticated using ((select fn_es_administrador()));
drop policy if exists cn_apunte_lee on cn_apunte;
create policy cn_apunte_lee on cn_apunte for select to authenticated using ((select fn_es_administrador()));
drop policy if exists cn_cuenta_lee on cn_cuenta;
create policy cn_cuenta_lee on cn_cuenta for select to authenticated using ((select fn_es_administrador()));
revoke all on cn_carga, cn_apunte, cn_cuenta from anon;

drop trigger if exists trg_auditoria_cn_carga on cn_carga;
create trigger trg_auditoria_cn_carga after insert or delete or update on cn_carga for each row execute function fn_auditoria_trigger();

-- Ingesta: la llama solo la función espejo-cn-ingesta (service_role).
--   {inicio: {empresa, ejercicio, fichero_modificado, registros_leidos, registros_raros}} → {carga}
--   {apuntes: {carga, filas: [[n, 'AAAA-MM-DD', cuenta, diario, punteo, tipo, asiento, concepto, importe, pesetas, 'AAAA-MM-DD'|null], …]}}
--   {cuentas: {carga, filas: [[codigo, nombre, nivel], …]}}
--   {fin: {carga, apuntes, cuentas}} → comprueba los totales y, si cuadran, sustituye a la carga anterior
create or replace function fn_cn_ingesta(p jsonb, p_equipo text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint; v_n int; v_c int; v_suma numeric;
begin
  if p ? 'inicio' then
    insert into cn_carga (empresa, ejercicio, equipo, fichero_modificado, registros_leidos, registros_raros)
    values (left(p #>> '{inicio,empresa}', 10), (p #>> '{inicio,ejercicio}')::int, left(p_equipo, 60),
            left(p #>> '{inicio,fichero_modificado}', 40), (p #>> '{inicio,registros_leidos}')::int, (p #>> '{inicio,registros_raros}')::int)
    returning id into v_id;
    -- Cargas que se quedaron a medias (el PC se apagó…): fuera.
    update cn_carga set estado = 'fallida', error = coalesce(error, 'No terminó'), terminada_en = now()
     where empresa = p #>> '{inicio,empresa}' and estado = 'cargando' and id <> v_id and empezada_en < now() - interval '2 hours';
    delete from cn_apunte where carga_id in (select id from cn_carga where estado = 'fallida');
    delete from cn_cuenta where carga_id in (select id from cn_carga where estado = 'fallida');
    return jsonb_build_object('ok', true, 'carga', v_id);
  end if;

  if p ? 'apuntes' then
    v_id := (p #>> '{apuntes,carga}')::bigint;
    if not exists (select 1 from cn_carga where id = v_id and estado = 'cargando') then raise exception 'Carga % no está abierta.', v_id; end if;
    insert into cn_apunte (carga_id, n, fecha, cuenta, diario, punteo, tipo, asiento, concepto, debe, haber, importe_pesetas, fecha_alta)
    select v_id, (f ->> 0)::int, (f ->> 1)::date, f ->> 2, nullif(f ->> 3, ''), nullif(f ->> 4, ''), nullif(f ->> 5, ''), (f ->> 6)::int, f ->> 7,
           greatest((f ->> 8)::numeric, 0), greatest(-(f ->> 8)::numeric, 0), (f ->> 9)::numeric, (f ->> 10)::date
      from jsonb_array_elements(p #> '{apuntes,filas}') f
    on conflict do nothing;
    get diagnostics v_n = row_count;
    return jsonb_build_object('ok', true, 'insertados', v_n);
  end if;

  if p ? 'cuentas' then
    v_id := (p #>> '{cuentas,carga}')::bigint;
    if not exists (select 1 from cn_carga where id = v_id and estado = 'cargando') then raise exception 'Carga % no está abierta.', v_id; end if;
    insert into cn_cuenta (carga_id, codigo, nombre, nivel)
    select v_id, f ->> 0, f ->> 1, (f ->> 2)::smallint from jsonb_array_elements(p #> '{cuentas,filas}') f
    on conflict do nothing;
    get diagnostics v_n = row_count;
    return jsonb_build_object('ok', true, 'insertadas', v_n);
  end if;

  if p ? 'fin' then
    v_id := (p #>> '{fin,carga}')::bigint;
    select count(*), coalesce(sum(debe - haber), 0) into v_n, v_suma from cn_apunte where carga_id = v_id;
    select count(*) into v_c from cn_cuenta where carga_id = v_id;
    if v_n <> (p #>> '{fin,apuntes}')::int or v_c <> (p #>> '{fin,cuentas}')::int then
      update cn_carga set estado = 'fallida', terminada_en = now(), apuntes = v_n, cuentas = v_c,
             error = format('Llegaron %s apuntes y %s cuentas; el PC mandó %s y %s.', v_n, v_c, p #>> '{fin,apuntes}', p #>> '{fin,cuentas}')
       where id = v_id;
      delete from cn_apunte where carga_id = v_id;
      delete from cn_cuenta where carga_id = v_id;
      return jsonb_build_object('ok', false, 'error', 'La carga llegó incompleta: se descarta y sigue valiendo la anterior.');
    end if;
    update cn_carga set estado = 'completa', terminada_en = now(), apuntes = v_n, cuentas = v_c, suma_importes = v_suma where id = v_id;
    -- La anterior de la misma empresa deja de valer (se borra su copia; queda su ficha en cn_carga).
    update cn_carga set estado = 'sustituida' where empresa = (select empresa from cn_carga where id = v_id) and estado = 'completa' and id <> v_id;
    delete from cn_apunte where carga_id in (select id from cn_carga where estado = 'sustituida');
    delete from cn_cuenta where carga_id in (select id from cn_carga where estado = 'sustituida');
    return jsonb_build_object('ok', true, 'apuntes', v_n, 'cuentas', v_c, 'suma', v_suma);
  end if;
  raise exception 'Petición no reconocida.';
end $$;
revoke all on function fn_cn_ingesta(jsonb, text) from public, anon, authenticated;
grant execute on function fn_cn_ingesta(jsonb, text) to service_role;

-- La carga vigente de una empresa de ContaNet.
create or replace function fn_cn_carga_vigente(p_empresa text default '22')
returns bigint language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select id from cn_carga where empresa = p_empresa and estado = 'completa' order by id desc limit 1
$$;

-- Cuadre ContaNet ↔ módulo de contabilidad del ERP, por mes: apuntes, debe y haber, y cuántas cuentas no cuadran al
-- céntimo. p_empresa_erp: empresa_contable.id (2 = «OFIPAPEL 2026 - PRUEBA CONTANET»).
create or replace function fn_cn_cuadre(p_empresa text default '22', p_empresa_erp smallint default 2)
returns table (mes date, apuntes_cn bigint, apuntes_erp bigint, debe_cn numeric, debe_erp numeric, haber_cn numeric, haber_erp numeric,
               cuentas_descuadradas bigint, diferencia_max numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with cn as (
    select date_trunc('month', fecha)::date mes, cuenta, count(*) n, sum(debe) d, sum(haber) h
      from cn_apunte where carga_id = fn_cn_carga_vigente(p_empresa) group by 1, 2),
  erp as (
    select date_trunc('month', a.fecha)::date mes, p.cuenta, count(*) n, sum(p.debe) d, sum(p.haber) h
      from asiento a join apunte p on p.asiento_id = a.id
     where a.empresa_id = p_empresa_erp and a.anulado_en is null group by 1, 2),
  j as (select coalesce(cn.mes, erp.mes) mes, coalesce(cn.n, 0) ncn, coalesce(erp.n, 0) nerp, coalesce(cn.d, 0) dcn, coalesce(erp.d, 0) derp,
               coalesce(cn.h, 0) hcn, coalesce(erp.h, 0) herp
          from cn full join erp on erp.mes = cn.mes and erp.cuenta = cn.cuenta)
  select mes, sum(ncn), sum(nerp), sum(dcn), sum(derp), sum(hcn), sum(herp),
         count(*) filter (where abs((dcn - hcn) - (derp - herp)) >= 0.005), max(abs((dcn - hcn) - (derp - herp)))
    from j group by mes order by mes
$$;
revoke all on function fn_cn_carga_vigente(text) from public, anon, authenticated;
revoke all on function fn_cn_cuadre(text, smallint) from public, anon, authenticated;
