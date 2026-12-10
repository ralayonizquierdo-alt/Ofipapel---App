-- Expositores Cabero/Finocam 2027 (cargados a mano desde los Excel del proveedor, 10/12/2026): en 5 expositores
-- grandes el Excel trae como primera línea el MUEBLE VACÍO (1 ud a 0 €). No es mercancía: hacía que las unidades no
-- cuadraran con la cabecera y salía como «artículo sin dar de alta». Se quita (referencias del mueble: 9536052,
-- 9536051, 9535004, 9534915, 9410026).
delete from public.compra_expositor_linea l
 using public.compra_expositor e
 where e.id = l.expositor_id and e.proveedor_codigo = '05610'
   and coalesce(l.tarifa, 0) = 0 and l.descripcion ilike '%VACIO%' and l.unidades = 1
   and l.referencia in ('9536052', '9536051', '9535004', '9534915', '9410026');
