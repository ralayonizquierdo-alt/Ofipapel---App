-- «No me deja cambiarla a la ruta 3» (Rober, 21/12/2026): pasar un pedido a una ruta ya cerrada prometía «irá al próximo
-- reparto abierto de esa ruta», pero si esa ruta no tenía ninguno abierto (lo normal por la tarde: se cierra al volver el
-- repartidor) daba error. Ahora el cambio queda apuntado en reparto_ruta_siguiente y el próximo reparto que se genere
-- (erp_candidatas) lo mete en esa ruta en vez de en la de su ficha. Hoy sigue donde estaba, con su estado.
-- Un cambio de ruta normal (a un reparto abierto) borra lo apuntado: manda el último.

create table if not exists public.reparto_ruta_siguiente (
  venta_tienda_codigo text not null,
  venta_numero integer not null,
  ruta_codigo text not null,
  quien text not null,
  motivo text not null,
  en timestamptz not null default now(),
  primary key (venta_tienda_codigo, venta_numero)
);
alter table public.reparto_ruta_siguiente enable row level security;
drop policy if exists reparto_ruta_siguiente_leer on public.reparto_ruta_siguiente;
create policy reparto_ruta_siguiente_leer on public.reparto_ruta_siguiente for select to authenticated
  using (fn_puede('/repartos') or fn_es_administrador());
grant select on public.reparto_ruta_siguiente to authenticated;
drop trigger if exists trg_auditoria_reparto_ruta_siguiente on public.reparto_ruta_siguiente;
create trigger trg_auditoria_reparto_ruta_siguiente after insert or update or delete on public.reparto_ruta_siguiente
  for each row execute function fn_auditoria_trigger();

create or replace function reparto_privado.mover_linea(p_tienda text, p_numero integer, p_vt text, p_vn integer, p_dest_tienda text, p_dest_numero integer, p_motivo text, p_quien text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare o reparto; d reparto; c reparto;
begin
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Indica por qué se cambia de ruta.'; end if;
  select * into o from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;
  select * into d from reparto where tienda_terminal_codigo = p_dest_tienda and numero = p_dest_numero;
  if d.estado = 4 then
    c := d;
    select * into d from reparto where ruta_codigo = c.ruta_codigo and estado = 2 order by fecha desc, numero desc limit 1;
    if not found then
      -- Sin reparto abierto en esa ruta: se apunta para el próximo que se genere.
      if o.ruta_codigo is not distinct from c.ruta_codigo then raise exception 'Es la misma ruta.'; end if;
      if not exists (select 1 from reparto_linea where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn) then
        raise exception 'Ese pedido no está en esa ruta.';
      end if;
      insert into reparto_ruta_siguiente (venta_tienda_codigo, venta_numero, ruta_codigo, quien, motivo)
      values (p_vt, p_vn, c.ruta_codigo, p_quien, left(trim(p_motivo), 500))
      on conflict (venta_tienda_codigo, venta_numero) do update set ruta_codigo = excluded.ruta_codigo, quien = excluded.quien, motivo = excluded.motivo, en = now();
      insert into reparto_cambio_ruta (venta_tienda_codigo, venta_numero, de_tienda, de_numero, de_ruta, a_tienda, a_numero, a_ruta, quien, motivo)
      values (p_vt, p_vn, p_tienda, p_numero, o.ruta_codigo, c.tienda_terminal_codigo, c.numero, c.ruta_codigo, p_quien, left('(próximo reparto) ' || trim(p_motivo), 500));
      return jsonb_build_object('ok', true, 'pendiente', true, 'ruta', c.ruta_codigo);
    end if;
    p_dest_tienda := d.tienda_terminal_codigo; p_dest_numero := d.numero;
  end if;
  if o.estado is distinct from 2 or d.estado is distinct from 2 then raise exception 'Los dos repartos tienen que estar abiertos.'; end if;
  if o.tienda_terminal_codigo = d.tienda_terminal_codigo and o.numero = d.numero then raise exception 'Es la misma ruta.'; end if;
  if exists (select 1 from reparto_linea where tienda_terminal_codigo = p_dest_tienda and numero = p_dest_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn) then
    raise exception 'Ese pedido ya está en la ruta de destino.';
  end if;
  update reparto_linea set tienda_terminal_codigo = p_dest_tienda, numero = p_dest_numero, orden = null, comprobado_en = null, asignado_a = null
   where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt and venta_numero = p_vn;
  if not found then raise exception 'Ese pedido no está en esa ruta.'; end if;
  update venta set reparto_tienda_codigo = p_dest_tienda, reparto_numero = p_dest_numero where tienda_terminal_codigo = p_vt and numero = p_vn;
  delete from reparto_ruta_siguiente where venta_tienda_codigo = p_vt and venta_numero = p_vn;
  insert into reparto_cambio_ruta (venta_tienda_codigo, venta_numero, de_tienda, de_numero, de_ruta, a_tienda, a_numero, a_ruta, quien, motivo)
  values (p_vt, p_vn, p_tienda, p_numero, o.ruta_codigo, p_dest_tienda, p_dest_numero, d.ruta_codigo, p_quien, left(trim(p_motivo), 500));
  return jsonb_build_object('ok', true, 'tienda', d.tienda_terminal_codigo, 'numero', d.numero);
end $function$;

-- erp_candidatas: lo apuntado en reparto_ruta_siguiente manda sobre la ruta de la venta y de la ficha (se cuenta como «venta»).
do $$
declare v text; n text;
begin
  v := pg_get_functiondef('reparto_privado.erp_candidatas(date)'::regprocedure);
  if position('reparto_ruta_siguiente' in v) > 0 then return; end if;
  n := replace(v, 'select coalesce(nullif(g.ruta_venta, ''''), nullif(g.ruta_cliente, ''''),',
    'select coalesce((select rs.ruta_codigo from reparto_ruta_siguiente rs where rs.venta_tienda_codigo = g.venta_tienda_codigo and rs.venta_numero = g.venta_numero), nullif(g.ruta_venta, ''''), nullif(g.ruta_cliente, ''''),');
  n := replace(n, 'case when nullif(g.ruta_venta, '''') is not null then ''venta'' else ''ficha'' end de',
    'case when nullif(g.ruta_venta, '''') is not null or exists (select 1 from reparto_ruta_siguiente rs where rs.venta_tienda_codigo = g.venta_tienda_codigo and rs.venta_numero = g.venta_numero) then ''venta'' else ''ficha'' end de');
  if n = v or position('reparto_ruta_siguiente rs where' in n) = 0 then raise exception 'erp_candidatas: no encuentro dónde meter la ruta apuntada'; end if;
  execute n;
end $$;
