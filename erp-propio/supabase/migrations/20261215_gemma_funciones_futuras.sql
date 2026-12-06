-- GEMMA (geminis_pc): dos funciones apuntadas en su ficha del hub, DESACTIVADAS, para no olvidarlas (Rober, 6/12/2026:
-- «en principio ponerla como desactivada, para no olvidarnos y añadirla en un futuro»).
--   10. Subir a GeminisWin los Excel de pedidos nuevos del Gestor 2.0 (como ya hace con los de informática).
--   11. Dar de alta / completar en GeminisWin los artículos nuevos de esos pedidos, con la ficha que prepara el ERP
--       por reglas y que una persona aprueba antes; Gemma solo la teclea, por el programa (no en sus tablas).
--       Antes de activarla: ver el proceso real de alta (qué crea sola la importación y qué se rellena a mano),
--       sacar las reglas de los datos del espejo y que Rober confirme que Gemma puede hacerlo por el programa.

update public.agente_funcion set orden = 12 where agente = 'geminis_pc' and orden = 10
   and texto like 'Trabajo en el PC de Rober%';

insert into public.agente_funcion (agente, orden, texto, activa, clave)
select 'geminis_pc', 10, '10. Subo a GeminisWin los Excel de los pedidos nuevos del Gestor de Pedidos 2.0, igual que hago con los de informática. Desactivada: pendiente de montar.', false, 'subir_pedidos_gestor'
 where not exists (select 1 from public.agente_funcion where agente = 'geminis_pc' and clave = 'subir_pedidos_gestor');

insert into public.agente_funcion (agente, orden, texto, activa, clave)
select 'geminis_pc', 11, '11. Doy de alta en GeminisWin los artículos nuevos de esos pedidos con la ficha que prepara el ERP (familia, IGIC, precio…) y que vosotros aprobáis antes: yo solo la tecleo. Desactivada: antes hay que ver bien el proceso de alta y sacar las reglas.', false, 'alta_articulos'
 where not exists (select 1 from public.agente_funcion where agente = 'geminis_pc' and clave = 'alta_articulos');

-- Rober lo confirma (6/12/2026): «que Gemma lo haga como si fuera una persona más, no escribir en las tablas, ni mucho
-- menos». Queda dicho en la propia función.
update public.agente_funcion set texto = '11. Doy de alta en GeminisWin los artículos nuevos de esos pedidos con la ficha que prepara el ERP (familia, IGIC, precio…) y que vosotros aprobáis antes: yo solo la tecleo en el programa, como una persona más; nunca escribo en sus tablas. Desactivada: antes hay que ver bien el proceso de alta y sacar las reglas.'
 where agente = 'geminis_pc' and clave = 'alta_articulos';
