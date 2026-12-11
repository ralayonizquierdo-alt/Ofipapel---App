-- Lista ordenada (Ctrl+Intro) de PEDIDOS DE CLIENTE y PRESUPUESTOS (2/12/2026, Rober: «si tiene un campo con número se puede desplegar»).
-- Mismo modelo que gw_lista_ordenada_reparto: servida por tramos, SECURITY INVOKER (las RLS de pedido_cliente mandan).
-- p_fuente = 'pedido_cliente' (es_presupuesto = false) o 'presupuesto' (es_presupuesto = true).
create or replace function public.gw_lista_ordenada_pedido_cliente(p_fuente text, p_campo text, p_modo text default 'ge', p_sk text default '', p_k text default '', p_ancla text default null, p_limite integer default 60, p_omitir_vacios boolean default false)
 returns jsonb
 language plpgsql
 stable
 set search_path to 'public'
as $function$
declare
  v_from text := 'pedido_cliente t';
  v_key text := '(t.tienda_terminal_codigo || ''|'' || t.numero)';
  v_cols text; v_expr text; v_k text; v_where text; v_ord text; v_sql text; v_res jsonb;
  v_lim int := least(greatest(coalesce(p_limite, 60), 1), 300);
  v_pres boolean;
begin
  if p_fuente not in ('pedido_cliente', 'presupuesto') then
    raise exception 'Lista ordenada: fuente no permitida (%)', p_fuente;
  end if;
  v_pres := (p_fuente = 'presupuesto');
  if not (p_campo = any (array['numero_ord', 'fecha', 'cliente_codigo', 'nombre_cliente'])) then
    raise exception 'Lista ordenada: campo no permitido (%.%)', p_fuente, p_campo;
  end if;
  v_cols := 'jsonb_build_object(''tienda_terminal_codigo'', t.tienda_terminal_codigo, ''numero'', t.numero, '
    || '''fecha'', to_char(t.fecha, ''DD/MM/YYYY''), ''cliente_codigo'', t.cliente_codigo, ''nombre_cliente'', t.nombre_cliente, '
    || '''total'', t.total, ''estado'', case when t.anulado then ''Anulado'' when coalesce(t.liquidado, 0) <> 0 then ''Liquidado'' when coalesce(t.entregado, false) then ''Entregado'' else ''Pendiente'' end)';

  if p_campo = 'numero_ord' then
    v_expr := '(lpad(t.numero::text, 12, ''0'') collate "C")';
  elsif p_campo = 'fecha' then
    v_expr := '(coalesce(to_char(t.fecha, ''YYYY-MM-DD''), '''') collate "C")';
  else
    v_expr := format('(upper(coalesce(t.%I, '''')) collate "C")', p_campo);
  end if;
  v_k := format('(%s collate "C")', v_key);

  if p_ancla is not null then
    execute format('select %s from %s where %s = $1 limit 1', v_expr, v_from, v_key) into p_sk using p_ancla;
    if p_sk is null then p_sk := ''; p_k := ''; else p_k := p_ancla; end if;
  end if;
  p_sk := coalesce(p_sk, '');
  p_k := coalesce(p_k, '');
  if p_campo = 'numero_ord' and p_sk ~ '^\d{1,12}$' then p_sk := lpad(p_sk, 12, '0'); end if;
  if p_campo = 'fecha' and p_sk ~ '^\d{1,2}/\d{1,2}/\d{2,4}$' then
    p_sk := to_char(to_date(p_sk, case when length(split_part(p_sk, '/', 3)) = 2 then 'DD/MM/YY' else 'DD/MM/YYYY' end), 'YYYY-MM-DD');
  end if;
  if p_campo = 'cliente_codigo' and p_sk ~ '^\d{1,4}$' then p_sk := lpad(p_sk, 5, '0'); end if;

  if p_modo = 'lt' then
    v_where := format('%1$s <= $1 and (%1$s < $1 or %2$s < $2)', v_expr, v_k);
    v_ord := format('%s desc, %s desc', v_expr, v_k);
  elsif p_modo = 'gt' then
    v_where := format('%1$s >= $1 and (%1$s > $1 or %2$s > $2)', v_expr, v_k);
    v_ord := format('%s, %s', v_expr, v_k);
  else
    v_where := format('%1$s >= $1 and (%1$s > $1 or %2$s >= $2)', v_expr, v_k);
    v_ord := format('%s, %s', v_expr, v_k);
  end if;
  v_where := v_where || case when v_pres then ' and coalesce(t.es_presupuesto, false)' else ' and not coalesce(t.es_presupuesto, false)' end;
  if p_omitir_vacios and p_campo <> 'numero_ord' and p_campo <> 'fecha' then
    v_where := v_where || format(' and coalesce(t.%I::text, '''') <> ''''', p_campo);
  end if;

  v_sql := format(
    'select coalesce(jsonb_agg(r.j || jsonb_build_object(''_sk'', r.sk, ''_k'', r.k) order by r.sk, r.k), ''[]''::jsonb) '
    || 'from (select %s as j, %s as sk, %s as k from %s where %s order by %s limit $3) r',
    v_cols, v_expr, v_k, v_from, v_where, v_ord);
  execute v_sql into v_res using p_sk, p_k, v_lim;
  return v_res;
end $function$;

grant execute on function public.gw_lista_ordenada_pedido_cliente(text, text, text, text, text, text, integer, boolean) to authenticated;
