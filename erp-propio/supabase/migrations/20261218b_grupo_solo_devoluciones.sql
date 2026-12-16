-- Grupo de acceso «Solo Devoluciones (almacén)» (16/12/2026)
-- Para quien solo debe usar el Gestor de Devoluciones 2.0 y nada más del ERP: pedir abonos, roturas de
-- transporte, faltas de artículos y confirmar destrucciones. Con este grupo el ERP se abre directamente en
-- Devoluciones, sin menús ni salida al resto (src/components/shell/DevolucionesShell.tsx); las demás pantallas
-- tampoco le darían datos, porque no tiene su permiso en el servidor.
-- El grupo nace sin nadie dentro: a quién se le pone lo decide gerencia en Archivo → Empleados.

insert into public.rol (codigo, nombre, es_administrador)
select 'DEVOLUCIONES', 'Solo Devoluciones (almacén)', false
 where not exists (select 1 from public.rol where codigo = 'DEVOLUCIONES');

insert into public.rol_permiso (rol_id, permiso_codigo)
select r.id, p.codigo
  from public.rol r, (values ('/roturas-peticion'), ('/roturas-destruccion')) as p(codigo)
 where r.codigo = 'DEVOLUCIONES'
   and not exists (select 1 from public.rol_permiso x where x.rol_id = r.id and x.permiso_codigo = p.codigo);
