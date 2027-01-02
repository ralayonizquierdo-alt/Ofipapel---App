# Los avisos de WhatsApp al administrador no se entregan

Resumen para quien vaya a mirarlo. Ofipapel S.L. — 30/12/2026.

## El montaje

Un bot de WhatsApp atiende a los clientes. Usa **WhatsApp Cloud API de Meta**
(no Twilio ni ningún intermediario). El código corre en Netlify.

Cuando un cliente pide hablar con una persona —o pasa algo que tiene que ver
alguien: una incidencia, un cliente enfadado, un fallo en la web— el bot avisa
al móvil del administrador por WhatsApp.

Ese aviso sale por dos caminos, en este orden:

1. **Una plantilla aprobada** (`aviso_escalado`, idioma `es_ES`), que es la
   forma correcta de escribirle a alguien fuera de la ventana de 24 horas.
2. Si la plantilla falla, **un mensaje de texto normal**, que solo llega si el
   administrador le ha escrito al bot en las últimas 24 horas.

## El problema

**Al móvil del administrador no llega ningún aviso.** Antes llegaban: la última
entrega que consta a ese número es del **16 de noviembre de 2026**. Desde
entonces, ninguna.

Lo que hace Meta es **aceptar** el mensaje y no entregarlo. La API devuelve
`200 OK` en los dos envíos, y el teléfono no suena.

## Lo que se ha comprobado (no es suposición)

- Se mandaron los dos avisos a la vez con una prueba hecha a propósito.
  **Meta aceptó la plantilla y aceptó el texto libre.** El teléfono no sonó.
- Los fallos de entrega llegan después por el webhook, en los acuses de
  recibo. Los códigos que ha dado Meta:
  - **27/11/2026 → `131042`**, «Business eligibility payment issue».
  - **30/12/2026 → `131047`**, «Re-engagement message — Message failed to send
    because more than 24 hours have passed since the customer last replied to
    this number». Este corresponde al mensaje de texto normal, que es esperable.
- La plantilla **está configurada** en el sistema (`aviso_escalado`, `es_ES`) y
  el envío se hace como `type: template`, no como texto.
- El bot **sí funciona** con los clientes: les contesta y les entrega mensajes
  con normalidad. El problema es solo con el número del administrador.
- El aviso **por correo electrónico sí llega**. Es el único canal que funciona
  hoy.

## Lo que NO se ha podido comprobar (y es donde está la respuesta)

Todo esto se mira en la cuenta de Meta, no en el código:

1. **Estado de la plantilla `aviso_escalado`** en WhatsApp Manager → Plantillas
   de mensajes. ¿Está «Activa»? ¿Pausada por calidad? ¿Rechazada?
2. **Categoría de la plantilla.** Si es MARKETING, Meta puede dejar de
   entregarla; debería ser **UTILITY**.
3. **Estado de la cuenta de WhatsApp Business**: método de pago, verificación
   del negocio, y si hay alguna restricción activa.
4. **Calidad y estado del número** desde el que escribe el bot.
5. Si el número del administrador tiene **bloqueado** el número del bot o lo ha
   marcado como spam alguna vez.

## La pregunta concreta

**¿Por qué una plantilla aprobada, que la API acepta con 200, no se entrega al
número del administrador, cuando a ese mismo número sí se le entregaban avisos
hasta el 16 de noviembre?**

## Lo que no hace falta mirar

El código. Se ha revisado y se ha probado: el aviso se construye y se manda
correctamente, por los dos caminos, y queda registrado cada fallo de entrega
con su código. El problema está entre que Meta acepta el mensaje y el teléfono
lo recibe.
