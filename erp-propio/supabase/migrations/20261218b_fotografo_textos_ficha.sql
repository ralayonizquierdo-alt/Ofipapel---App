-- Ficha del Fotógrafo en el hub: textos al día con lo de hoy (6/12/2026): orden fabricante → distribuidor → resto,
-- marcas de agua, «rechazar = busca otra una vez» y la pantalla del móvil. Además el punto 6 decía que la vieja se
-- guarda como «.anterior», que ya no es así desde la fase 3 (se guarda una copia en el ERP, como dice el punto 4).

update public.agente_funcion set texto =
  'Me pongo a trabajar en cuanto entra un pedido a proveedor con artículos nuevos (o cuando me añadís uno a mano), y sigo '
  || 'hasta acabar. Busco la foto en este orden: 1) Icecat, el catálogo de los fabricantes, por el código de barras; 2) Google '
  || '(Lens o Imágenes), probando primero nuestra web, la del fabricante y la de distribuidores conocidos, y solo si no hay otra, '
  || 'Amazon o tiendas; 3) si tampoco sale, os dejo los enlaces para buscarla a mano. El Excel para GeminisWin dice qué fotos faltan.'
 where agente = 'fotografo' and clave = 'buscar';

update public.agente_funcion set texto =
  'Reviso cada foto con IA: que sea el mismo artículo (marca, modelo, color), una foto limpia de al menos 600 px y SIN marca de '
  || 'agua (las que la llevan las tiro, aunque sea tenue o esté en una esquina). Si está bien, la apruebo yo; si dudo, os la dejo '
  || 'para revisar. Si rechazáis una, busco otra una vez sin repetir la mala, y esa ya no la apruebo yo: os la enseño.'
 where agente = 'fotografo' and clave = 'revisar';

update public.agente_funcion set texto =
  'Lo dejo todo en el Gestor de Pedidos 2.0 → «Fotos», y las que dudo también en el móvil («Aprobar fotos»: aceptar, rechazar '
  || 'o saltar con el dedo). Guardo de dónde salió cada foto y quién la aprobó. Me manda NEXA: le podéis pedir que me diga '
  || '«pasa ahora», «busca otra vez la foto de tal artículo como…», «para» o «sigue». Encargo puntual: cambiar las 232 fotos '
  || 'malas de la web.'
 where agente = 'fotografo' and clave is null;
