-- Rober, 17/12/2026 (Esselte, pedido GW 95747): una factura que coincide línea a línea con el pedido de GeminisWin
-- (nada falta, nada de más, ningún precio) no es una diferencia aunque su total no sea el de la propuesta antigua
-- (la propuesta traía menos líneas). Sin líneas distintas no hay nada que corregir: 0 diferencias.
create or replace function public.fn_correo_total_sin_lineas() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $$
declare c jsonb := new.comprobacion;
begin
  if c is not null and c->>'total_de' = 'propuesta'
     and coalesce(jsonb_array_length(c->'faltan'), 0) + coalesce(jsonb_array_length(c->'menos'), 0)
       + coalesce(jsonb_array_length(c->'mas'), 0) + coalesce(jsonb_array_length(c->'precio'), 0)
       + coalesce(jsonb_array_length(c->'anadidos'), 0) = 0 then
    new.diferencias := 0;
    new.comprobacion := c || jsonb_build_object('total_pedido', null, 'diferencia_total', null, 'total_de', 'pedido');
  end if;
  return new;
end $$;
drop trigger if exists trg_correo_total_sin_lineas on public.correo_proveedor_documento;
create trigger trg_correo_total_sin_lineas before insert or update of comprobacion on public.correo_proveedor_documento
  for each row execute function public.fn_correo_total_sin_lineas();
