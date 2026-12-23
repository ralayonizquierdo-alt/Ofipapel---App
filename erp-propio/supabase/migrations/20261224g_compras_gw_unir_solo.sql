-- El ERP une solo cada pedido enviado a GeminisWin con su compra en cuanto la ve en la copia (Rober, 23/12/2026),
-- sin esperar el aviso de Gemma. Regla: mismo proveedor, compra posterior al envío, mismo número de líneas, total con
-- IGIC a menos de 1 € (GeminisWin redondea por línea; la copia no trae la base) y UN ÚNICO candidato. Con cero o
-- varios candidatos no hace nada: sigue pendiente. Probada contra los 8 envíos ya subidos: 7 aciertos, 0 errores
-- (el que no casa es un pedido que se cambió en GeminisWin). Cada 10 minutos.
create or replace function public.fn_compras_gw_unir_solo() returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare e record; v_n integer; v_of text; v_num bigint; v_tot numeric; v_hechos integer := 0;
begin
  for e in
    select x.id, x.numero, x.proveedor_codigo, x.lineas, x.creado_en, p.total
      from compra_pedido_gw_envio x
      join pedido_proveedor p on p.tienda_terminal_codigo = x.tienda_terminal_codigo and p.numero = x.numero
     where x.estado in ('pendiente', 'error') and x.creado_en > now() - interval '45 days'
     order by x.id
  loop
    select count(*), min(g.oficina), min(g.numero), min(g.total) into v_n, v_of, v_num, v_tot
      from gw_pedido_proveedor g
     where g.proveedor_codigo = e.proveedor_codigo and g.fecha_hora >= e.creado_en and not coalesce(g.abono, false)
       and abs(g.total - e.total) <= 1
       and (select count(*) from gw_pedido_proveedor_linea l where l.oficina = g.oficina and l.numero = g.numero) = e.lineas
       and not exists (select 1 from compra_pedido_gw_envio o where o.id <> e.id and o.estado = 'subido' and o.compra_gw = g.numero::text);
    if v_n = 1 then
      update compra_pedido_gw_envio
         set estado = 'subido', subido_en = now(), compra_gw = v_num::text,
             resultado = left(format('Unido solo por el ERP con la compra %s-%s de GeminisWin (copia del ERP): mismo proveedor, %s líneas y total con IGIC %s frente a %s del ERP.',
                                     v_of, v_num, e.lineas, to_char(v_tot, 'FM999G999G990D00'), to_char(e.total, 'FM999G999G990D00')), 500)
       where id = e.id and estado in ('pendiente', 'error');
      v_hechos := v_hechos + 1;
    end if;
  end loop;
  return v_hechos;
end $function$;
revoke all on function public.fn_compras_gw_unir_solo() from public, anon, authenticated;
select cron.unschedule('erp_compras_gw_unir_solo') where exists (select 1 from cron.job where jobname = 'erp_compras_gw_unir_solo');
select cron.schedule('erp_compras_gw_unir_solo', '*/10 * * * *', 'select public.fn_compras_gw_unir_solo()');
