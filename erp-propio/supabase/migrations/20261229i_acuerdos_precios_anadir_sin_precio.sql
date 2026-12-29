-- Acuerdos de precios: añadir un artículo sin precio (Rober, 29/12/2026: «yo lo elijo después aplicando una de las
-- tarifas o el margen que quiera»). Sin precio no sale en el «Excel para GeminisWin» hasta que tenga precio nuevo.
alter table public.acuerdo_precio_linea_extra alter column precio drop not null;

do $$
declare v_def text := pg_get_functiondef('public.fn_acuerdo_precio_anadir(text, text, numeric, text)'::regprocedure);
begin
  v_def := replace(v_def, $a$if p_precio is null or p_precio < 0 then raise exception 'Pon el precio.'; end if;$a$,
                          $a$if p_precio < 0 then raise exception 'El precio no puede ser negativo.'; end if;$a$);
  v_def := replace(v_def, $a$do update set precio = excluded.precio,$a$,
                          $a$do update set precio = coalesce(excluded.precio, acuerdo_precio_linea_extra.precio),$a$);
  if v_def like '%Pon el precio%' or v_def not like '%coalesce(excluded.precio%' then raise exception 'fn_acuerdo_precio_anadir no tiene la forma esperada'; end if;
  execute v_def;
end $$;
