-- La contabilidad del ERP se rellena sola con el espejo de ContaNet (Rober, 17/12/2026).
--
-- fn_cn_volcar_erp() compara la última carga completa del espejo (cn_apunte) con los asientos de la empresa de pruebas
-- de ContaNet en el ERP (empresa 2, «OFIPAPEL 2026 - PRUEBA CONTANET»; nunca la oficial) y deja el ERP igual que
-- ContaNet tocando solo lo que ha cambiado:
--   · clave de cada asiento: número de ContaNet + fecha. ContaNet mete a veces líneas de días distintos bajo un mismo
--     número (19 casos en 2026); el ERP tiene una fecha por asiento, así que se separan (cada parte cuadra sola). Como
--     el ERP no repite número, la parte que no lo lleva va con numero vacío y el de ContaNet en origen_numero.
--     origen_numero guarda siempre el número de ContaNet en lo que crea este volcado.
--   · firma: cuenta, debe, haber y concepto de cada línea, en orden. Si coincide, el asiento no se toca (conserva su
--     id y su documento). Si no, se borra y se vuelve a crear; los que ya no están en ContaNet se borran.
--   · cuentas nuevas del plan de ContaNet → cuenta_contable.
-- Como la carga inicial (fn_contanet_carga_tmp), va sin los disparadores de usuario de asiento/apunte/cuenta_contable:
-- la empresa 2 es una copia de ContaNet, no lleva huellas ni auditoría por fila (ContaNet es el original).
-- Solo trabaja con asientos creados por 'CONTANET'; se niega a tocar la empresa principal.
--
-- Lo lanza pg_cron cada 30 minutos: si hay una carga completa sin volcar, la vuelca y apunta el resultado en
-- cn_carga.volcado. Así la carga del PC de Mónica (20:00) no espera al volcado.

alter table cn_apunte add column if not exists tienda text, add column if not exists documento text;
alter table cn_carga add column if not exists volcado jsonb;

create or replace function fn_cn_volcar_erp(p_empresa text default '22', p_empresa_erp smallint default 2, p_ejercicio int default 2026)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' set statement_timeout to '600s' as $$
declare v_carga bigint; v_borr int := 0; v_ins int := 0; v_ap int := 0; v_cta int := 0; v_res jsonb;
begin
  if exists (select 1 from empresa_contable where id = p_empresa_erp and principal) then
    raise exception 'La empresa % es la contabilidad oficial: el espejo solo vuelca en la copia de ContaNet.', p_empresa_erp;
  end if;
  select id into v_carga from cn_carga where empresa = p_empresa and estado = 'completa' order by id desc limit 1;
  if v_carga is null then raise exception 'No hay ninguna carga completa del espejo de ContaNet.'; end if;
  perform pg_advisory_xact_lock(hashtext('fn_cn_volcar_erp'));

  drop table if exists _cn_g, _erp_g, _borrar, _nuevos;
  create temp table _cn_g on commit drop as
    select asiento as numero, fecha, min(n) as min_n,
           md5(string_agg(concat_ws(';', coalesce(cuenta, ''), debe, haber, btrim(coalesce(concepto, ''))), '#' order by n)) as firma
      from cn_apunte where carga_id = v_carga group by asiento, fecha;
  create temp table _erp_g on commit drop as
    select s.id, coalesce(s.origen_numero::int, s.numero) as numero, s.fecha,
           md5(string_agg(concat_ws(';', coalesce(p.cuenta, ''), p.debe, p.haber, btrim(coalesce(p.concepto, ''))), '#' order by p.linea, p.id)) as firma
      from asiento s left join apunte p on p.asiento_id = s.id
     where s.empresa_id = p_empresa_erp and s.ejercicio = p_ejercicio and s.creado_por = 'CONTANET' and s.anulado_en is null
     group by s.id;

  alter table cuenta_contable disable trigger user; alter table asiento disable trigger user; alter table apunte disable trigger user;

  insert into cuenta_contable (empresa_id, codigo, descripcion)
  select p_empresa_erp, c.codigo, coalesce(nullif(c.nombre, ''), '(sin título)')
    from cn_cuenta c where c.carga_id = v_carga and c.codigo ~ '^[0-9]{1,10}$'
  on conflict (empresa_id, codigo) do nothing;
  get diagnostics v_cta = row_count;

  -- Fuera lo que ya no coincide con ContaNet.
  create temp table _borrar on commit drop as
    select e.id from _erp_g e where not exists (select 1 from _cn_g c where c.numero = e.numero and c.fecha = e.fecha and c.firma = e.firma);
  delete from apunte where asiento_id in (select id from _borrar);
  delete from asiento where id in (select id from _borrar);
  get diagnostics v_borr = row_count;

  -- Dentro lo nuevo o cambiado (lo que coincide no se ha borrado y se queda como está).
  create temp table _nuevos on commit drop as
    select c.numero, c.fecha, c.primera, c.partes
      from (select g.*, g.min_n = min(g.min_n) over (partition by g.numero) as primera,
                   count(*) over (partition by g.numero) as partes from _cn_g g) c
     where not exists (select 1 from _erp_g e where e.numero = c.numero and e.fecha = c.fecha and e.firma = c.firma);
  select count(*) into v_ins from _nuevos;
  with cab as (
    select a.asiento as numero, a.fecha,
           (array_agg(btrim(a.concepto) order by a.n))[1] as concepto,
           case when bool_or(a.tipo = 'A') then 'apertura' when min(a.diario) = '98' then 'contanet' else 'manual' end as origen,
           (array_agg(a.tienda order by a.n))[1] as tienda,
           sum(a.debe) as td, sum(a.haber) as th, bool_and(n.primera) as primera, max(n.partes) as partes
      from cn_apunte a join _nuevos n on n.numero = a.asiento and n.fecha = a.fecha
     where a.carga_id = v_carga group by a.asiento, a.fecha
  ), ins as (
    insert into asiento (empresa_id, ejercicio, numero, fecha, concepto, origen_tipo, origen_tienda_codigo, origen_numero, origen_referencia,
                         estado, total_debe, total_haber, creado_por)
    select p_empresa_erp, p_ejercicio,
           -- el número solo si nadie lo lleva ya en el ERP y es la primera parte (o la única) de ese asiento de ContaNet
           case when primera and not exists (select 1 from asiento x where x.empresa_id = p_empresa_erp and x.ejercicio = p_ejercicio
                                                and x.numero = cab.numero and x.estado <> 'anulado') then numero end,
           fecha, coalesce(concepto, ''), origen, tienda, numero,
           case when partes > 1 then format('Asiento %s de ContaNet: parte del %s', numero, to_char(fecha, 'DD/MM/YYYY')) end,
           'correcto', td, th, 'CONTANET' from cab
    returning id, origen_numero as numero, fecha
  )
  insert into apunte (empresa_id, asiento_id, linea, cuenta, debe, haber, concepto, documento)
  select p_empresa_erp, i.id, (row_number() over (partition by i.id order by a.n))::smallint, a.cuenta, a.debe, a.haber,
         nullif(btrim(a.concepto), ''), nullif(btrim(a.documento), '')
    from ins i join cn_apunte a on a.carga_id = v_carga and a.asiento = i.numero::int and a.fecha = i.fecha;
  get diagnostics v_ap = row_count;

  alter table cuenta_contable enable trigger user; alter table asiento enable trigger user; alter table apunte enable trigger user;

  v_res := jsonb_build_object('ok', true, 'carga', v_carga, 'asientos_borrados', v_borr, 'asientos_creados', v_ins,
                              'apuntes_creados', v_ap, 'cuentas_nuevas', v_cta, 'en', now());
  update cn_carga set volcado = v_res where id = v_carga;
  return v_res;
end $$;
revoke all on function fn_cn_volcar_erp(text, smallint, int) from public, anon, authenticated;

-- fn_cn_ingesta acepta dos campos más por apunte (tienda y documento, posiciones 11 y 12), para cuando el programa los mande.
do $p$ declare d text; begin
  d := pg_get_functiondef('fn_cn_ingesta(jsonb,text)'::regprocedure);
  if position('/* tienda_documento */' in d) > 0 then return; end if;
  if position('debe, haber, importe_pesetas, fecha_alta)' in d) = 0 then raise exception 'fn_cn_ingesta: patrón no encontrado'; end if;
  d := replace(d, 'debe, haber, importe_pesetas, fecha_alta)', 'debe, haber, importe_pesetas, fecha_alta, tienda, documento) /* tienda_documento */');
  d := replace(d, '(f ->> 9)::numeric, (f ->> 10)::date', '(f ->> 9)::numeric, (f ->> 10)::date, nullif(f ->> 11, ''''), nullif(f ->> 12, '''')');
  execute d;
end $p$;

-- Lo que lanza pg_cron: vuelca la última carga completa si aún no se ha volcado. Un fallo queda apuntado, no se repite
-- hasta la carga siguiente.
create or replace function fn_cn_volcar_pendiente()
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint;
begin
  select id into v_id from cn_carga where empresa = '22' and estado = 'completa' and volcado is null order by id desc limit 1;
  if v_id is null then return; end if;
  begin
    perform fn_cn_volcar_erp();
  exception when others then
    update cn_carga set volcado = jsonb_build_object('ok', false, 'error', sqlerrm, 'en', now()) where id = v_id;
  end;
end $$;
revoke all on function fn_cn_volcar_pendiente() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'espejo-contanet-volcar-erp';
select cron.schedule('espejo-contanet-volcar-erp', '*/30 * * * *', 'select public.fn_cn_volcar_pendiente()');
