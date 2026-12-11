-- Rober, 2/12/2026: Virgilio 4 (pedidos retrasados) y 5 (documentos de E-milio sin revisar) encendidas y avisan a
-- Compras = Rober. La 2, la 6 y la 7 siguen apagadas.
insert into public.parametro (clave, valor) values ('vigilante.retrasados_para', '"Rober"'::jsonb), ('vigilante.correo_para', '"Rober"'::jsonb)
on conflict (clave) do update set valor = excluded.valor;
update public.agente_funcion set activa = (clave in ('retrasados', 'correo')), actualizado_en = now()
 where agente = 'vigilante' and clave in ('retrasados', 'correo', 'riesgo', 'recibos', 'presupuestos');
