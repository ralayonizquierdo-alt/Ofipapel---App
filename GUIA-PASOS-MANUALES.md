# Guía: lo que tienes que hacer tú (Ofipapel)

Auditoría del 15/12/2026. Los cambios de código se hicieron sobre la copia del
zip, en la rama `seguridad/auditoria-2026-12`, y van juntos en el fichero
`arreglos-seguridad-ofipapel.patch`. Aquí va lo que solo se puede hacer desde las
consolas, **en este orden**. No pegues ninguna clave en chats ni correos.

Cada paso dice cómo comprobar que ha salido bien. Si algo falla, para y
avísame antes de seguir: el orden importa.

---

## Paso 1 — Supabase: cerrar el alta de usuarios (Finanzas)

Es lo primero porque hoy cualquiera puede crearse una cuenta y leer los saldos
de los bancos.

1. Entra en supabase.com → proyecto **App Bancos**.
2. **Authentication → Sign In / Providers → Email**.
3. Desactiva **«Allow new users to sign up»**. Guarda.
4. Comprueba que **Anonymous** sigue desactivado.

Las cuentas que ya existen siguen entrando igual.

## Paso 2 — Supabase: ejecutar el script de Finanzas

1. En el mismo proyecto, **SQL Editor → New query**.
2. Pega el fichero `finanzas-rls.sql` entero y pulsa **Run**.
3. Mira las tablas de resultados del final:
   - La primera debe tener **2 filas** (`registros` y `app_sync`), las dos con
     `{authenticated}`.
   - La segunda lista las tablas. Si aparece alguna que no sea `registros`,
     `app_sync`, `usuarios` ni las `cp_…` de Compras, avísame.
   - La última lista **todas las cuentas**. Borra en *Authentication → Users*
     las que no reconozcas o que no sean `@ofipapel.internal`.
4. Prueba: entra en Finanzas con tu usuario y comprueba que carga todo.

## Paso 3 — Cambiar las contraseñas de la tabla `usuarios`

Esa tabla guarda contraseñas en claro. El script la ha cerrado, pero no la ha
borrado. Cambia la contraseña de cada persona que estuviera en ella (desde el
panel de gestión de usuarios de Finanzas o desde *Authentication → Users*).
Cuando estés seguro de que nada la usa, me lo dices y preparamos el borrado.

## Paso 4 — Netlify: comprobar variables ANTES de desplegar

En app.netlify.com → sitio **ofipapel** → *Site configuration → Environment
variables*, comprueba que existen (sin copiar su valor a ningún sitio):

- `ANTHROPIC_API_KEY`
- `MARKETING_ENGINE_TOKEN` — si falta, el motor de marketing dejará de
  funcionar (ahora responde «no configurado» en vez de quedarse abierto).
- `DASHBOARD_PASSWORD` y las dos de Upstash (`UPSTASH_REDIS_REST_URL`,
  `UPSTASH_REDIS_REST_TOKEN`) — el freno de contraseñas del panel del bot
  usa Upstash.

## Paso 5 — Desplegar el código

Los cambios tienen que llegar a tu repositorio de GitHub. Lo más fácil: dime
dónde está tu copia del repositorio en este ordenador (o dame acceso a GitHub)
y aplico yo `arreglos-seguridad-ofipapel.patch` en una rama para que la
revises. Cuando la fusiones, Netlify despliega solo.
Después, prueba con tu sesión abierta:

| Qué | Cómo se prueba | Debe salir |
|---|---|---|
| Chat de Finanzas | Pregunta algo en Chat IA | Contesta |
| Lectura con IA de Compras | Sube una foto o PDF en Control de Pedidos | Lee las líneas |
| PDF a Excel → «Leer con IA» | Con la sesión de Compras abierta | Lee la factura |
| Alquileres → Subir captura de Airbnb | Con tu usuario | Lee la reserva |
| Alquileres → Preguntar a la aplicación | Luis o Rober | Contesta |
| Panel del bot | Entra con la contraseña | Entra |
| Aviso de prueba de WhatsApp | Abre la dirección **en el mismo navegador que el panel** | Funciona como antes |

Y sin sesión (en una ventana de incógnito):

- `/.netlify/functions/whatsapp-aviso-prueba` → «Entra antes en el panel».
- El chat y la lectura con IA → error de sesión, sin gastar nada.

Si alguien tenía la página abierta desde antes, puede ver un error de sesión
hasta que recargue. Es normal.

## Paso 6 — Firebase de Alquileres: publicar las reglas

Justo después del despliegue (las pantallas nuevas ya cuentan con ellas):

1. console.firebase.google.com → proyecto **ofipapelvv** → *Firestore
   Database → Rules*.
2. Pega el contenido de `alquileres/firestore.rules` y pulsa **Publish**.
3. Prueba:
   - **Luis o Rober**: ven todo, incluidas Reparaciones.
   - **Mónica o Cande**: pueden subir gastos, pegar reservas e importar el
     Excel. Si les sale el aviso rojo «No se han podido cargar todos los
     datos», avísame con lo que pone entre paréntesis.

   - **Vacaciones** (Luis, Rober y Herminia): usa esta misma base de datos.
     Abre, cambia algo y comprueba que guarda (☁️, no ⚠️). Si en
     *Authentication → Users* hay otra cuenta `@ofipapelvv.internal` en uso,
     hay que añadirla a las reglas **antes** de publicar.

## Paso 7 — Firebase de Fichaje: cerrarlo

1. Proyecto **ofipapel-fichaje-63ced** → *Firestore Database → Rules*.
2. Pega `fichaje-firestore.rules` y **Publish**.
3. *Authentication → Sign-in method*: desactiva **Anonymous** y el alta de
   usuarios.

Nadie lo usa desde el 23/11 (el hub abre el fichaje del ERP). Los datos no se
borran.

## Paso 8 — Netlify: borrar las variables viejas

**Solo después** de comprobar el paso 5 (si las borras antes, el código viejo
quedaría roto):

- `OCR_TOKEN`
- `VITE_OCR_TOKEN`
- `CHAT_ASSISTANT_TOKEN`

## Paso 9 — Límites de gasto

- **Anthropic** (console.anthropic.com → *Billing → Limits*): pon un límite
  mensual razonable.
- **OpenAI**, si se usa para el motor de marketing: lo mismo.

## Paso 10 — Rotar el token de marketing (cuando puedas)

El valor viejo estaba escrito en el repositorio, que es público. Genera uno
nuevo, cámbialo en Netlify (`MARKETING_ENGINE_TOKEN`) y dímelo para cambiar
el de `app.html` en el **mismo** despliegue (si cambias uno sin el otro, el
motor deja de funcionar).

---

### Lo que queda pendiente en el código

- RAX-OS: no se ha tocado todavía. Tiene críticos de dependencias (Next,
  React, sharp) y el fallo del sondeo de vídeo.
- Las auditorías de Codex que se cortaron se relanzan solas a las 2:13 del
  16/12; después se consolidan los hallazgos nuevos.
- `npm audit` de Alquileres marca 4 avisos altos en `@grpc/grpc-js` (viene de
  Firebase). Arreglarlo exige subir de versión mayor; queda para revisar.
- Medios y bajos del informe de Meta (fotos sin caducidad, CORS abierto,
  librerías sin SRI, CSP…): segunda tanda.
