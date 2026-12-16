-- Pedido a proveedor: el orden en que se ven sus líneas se elige con doble clic en «Referencia» o «Descripción» y se
-- guarda en el pedido, para que el Excel de GeminisWin salga en ese mismo orden (Rober, 16/12/2026).
-- Solo es cómo se ordena al enseñar y al exportar: los números de línea no cambian (E-milio cruza por ellos).
alter table public.pedido_proveedor
  add column if not exists orden_lineas text not null default 'descripcion'
  check (orden_lineas in ('descripcion', 'referencia'));
comment on column public.pedido_proveedor.orden_lineas is
  'Por qué columna se ordenan las líneas en pantalla y en el Excel de GeminisWin: descripcion o referencia.';
