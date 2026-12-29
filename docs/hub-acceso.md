# Hub con clave y Pipo — guía de puesta en marcha

Desde este cambio, el hub (`inicio.html`) pide una clave por persona antes de
enseñar el mapa de aplicaciones. Las aplicaciones conservan su propia
contraseña: no cambia nada dentro de ellas. Abajo a la izquierda aparece
**Pipo**, el asistente de Roberto para todo el equipo, con el estado del día.

## Cómo funciona (en corto)

| Pieza | Qué hace |
|---|---|
| `netlify/edge-functions/hub-puerta.js` | Corre **antes** de servir el hub, solo en `/`, `/index.html`, `/inicio` y `/inicio.html` (letra a letra: `/Index.html` es Finanzas y no se toca). Sin sesión válida devuelve el formulario; el mapa ni se envía. |
| `netlify/functions/hub-acceso.js` | Recibe la clave del formulario, la comprueba **en el servidor** (hash PBKDF2, como el panel), frena tras **10 fallos en 15 min** por IP y pone una cookie firmada `httpOnly` (30 días con «Recordarme», 12 h si no). `?salir=1` la borra. |
| `netlify/functions/pipo-estado.js` | Guarda y sirve el estado del día de Pipo. Leerlo exige sesión del hub; escribirlo, el token de Pipo. |
| `netlify/functions/_hub/sesion.js` | Lo común (claves, cookie, limpieza de los datos de Pipo). |
| `scripts/hub-clave.js` | Genera las entradas de clave y los secretos. |
| `scripts/probar-hub-puerta.js` | La batería de pruebas (corre en CI con las demás). |

**No queda detrás de la clave**: ninguna función de `/.netlify/functions/*` (el
webhook de Meta, el panel del bot, las funciones de las apps), ni ninguna
aplicación, ni `sw.js` o el manifiesto. Solo el hub.

## Lo más fácil: una sola clave para todos, sin scripts

(Decisión del propietario, 21/12/2026: la misma clave para los tres.)

1. Abrir el hub sin configurar (o, ya configurado, `/?preparar=1`). Sale
   **«Preparar la clave»**.
2. Escribir la clave dos veces y pulsar **Preparar**. Se calcula en ese mismo
   navegador: la clave no se envía a ningún sitio. Salen dos líneas:
   `HUB_CLAVES = …` y `HUB_SESION_SECRETO = …`.
3. En Netlify, crear esas dos variables (secretas) con lo que va detrás de
   cada «=». Todos entran con esa clave.

### Probarlo antes de fusionar (vista previa del PR)

1. Abrir la vista previa: `https://deploy-preview-575--ofipapel.netlify.app/`
   → sale «no configurado» con «Preparar la clave». Preparar la clave ahí.
2. Netlify → sitio `ofipapel` → *Site configuration → Environment variables*
   → crear `HUB_CLAVES` y `HUB_SESION_SECRETO`, marcadas como secretas y solo
   para el contexto **Deploy Previews** (así producción no cambia nada).
3. Netlify → *Deploys* → el despliegue del PR #575 → **Retry deploy** (las
   variables se leen al desplegar).
4. Volver a abrir la vista previa y entrar con la clave. Probar el hub, Pipo,
   «Salir» y que las aplicaciones abren como siempre.
5. Si convence: poner las mismas variables para **Production** en `ofipapel` y
   en el sitio del bot, y fusionar. Si no, borrar esas dos variables y cerrar
   el PR: no queda nada tocado.

## Pasos manuales para Roberto, en orden

> Hasta que no estén las variables, la puerta se queda **cerrada** con el
> aviso «El acceso al hub todavía no está configurado» (nunca abierta). Por
> eso las variables van **antes** de fusionar.

1. **Generar una clave por persona** (en un ordenador con el repo):

   ```bash
   node scripts/hub-clave.js --nueva roberto
   node scripts/hub-clave.js --nueva luis
   node scripts/hub-clave.js --nueva <nombre-de-tu-hermano>
   ```

   Cada orden enseña la **clave** (para dársela a esa persona en mano) y una
   **entrada** `nombre:salt:hash`. Si alguien prefiere elegir su clave:
   `node scripts/hub-clave.js luis` (la pide sin verla, dos veces; mínimo 10
   caracteres). La clave no se guarda en ningún sitio: apúntala solo donde la
   vaya a guardar esa persona.

2. **Generar los secretos**:

   ```bash
   node scripts/hub-clave.js --secreto   # → HUB_SESION_SECRETO
   node scripts/hub-clave.js --secreto   # → PIPO_TOKEN (otro distinto)
   ```

3. **En Netlify, sitio `ofipapel`** → *Site configuration → Environment
   variables* → añadir, todas marcadas como **secretas** y para **todos los
   contextos** (así funciona también la vista previa del PR):

   | Variable | Valor |
   |---|---|
   | `HUB_CLAVES` | Las tres entradas del paso 1, separadas por `;` |
   | `HUB_SESION_SECRETO` | Uno de los valores del paso 2 |
   | `PIPO_TOKEN` | El otro valor del paso 2 (es lo que usará Pipo para escribir) |
   | `PIPO_WHATSAPP` | El número de WhatsApp de Pipo, con prefijo (`34…`) |

4. **En Netlify, sitio `spontaneous-lebkuchen-60fa41`** (el del bot): ese
   sitio sirve el mismo hub, así que necesita **también** `HUB_CLAVES` y
   `HUB_SESION_SECRETO` (pueden ser los mismos valores). `PIPO_*` no hace falta
   ahí: Pipo escribe en `ofipapel`. Si no se ponen, el hub de ese sitio se
   queda cerrado con el aviso, y **el bot y el panel siguen funcionando igual**.

5. **Comprobar la vista previa del PR** (botón «Deploy Preview» del PR; si se
   creó antes de poner las variables, *Trigger deploy* en Netlify), con la
   lista de abajo. Si todo va bien, **fusionar**.

6. Pasarle a Pipo el token y el formato de abajo para su revisión diaria.

## Comprobar que todo sigue funcionando

En el sitio `ofipapel` (o su vista previa):

- `/` sin haber entrado → formulario «Ofipapel 360°». Con una clave mala →
  «Clave incorrecta». Con la buena → el hub, como siempre.
- «Salir» (abajo a la derecha) → vuelve al formulario.
- Abrir directamente `/finanzas.html`, `/vacaciones.html`, `/fichaje.html`,
  `/control-pedidos.html`, `/alquileres/` → abren como siempre, con **su**
  contraseña (la puerta no las toca).
- Pipo (abajo a la izquierda) → su ficha; «Hablar con Pipo» abre WhatsApp.

En el sitio del bot (`spontaneous-lebkuchen-60fa41`):

- El panel `/.netlify/functions/conversations` → su login de siempre.
- El webhook: mandar un WhatsApp de prueba al número del negocio y ver que el
  bot contesta y la conversación sale en el panel.
- `curl -s -o /dev/null -w '%{http_code}' 'https://spontaneous-lebkuchen-60fa41.netlify.app/.netlify/functions/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1'`
  → **403** (token de verificación incorrecto: es la función respondiendo, no la
  puerta). Si saliera la página de acceso, algo va mal.

Y siempre: `node scripts/probar-hub-puerta.js` → todo en verde.

## Cambiar claves y cerrar sesiones

- **Cambiar la clave de una persona**: generar su entrada nueva
  (`node scripts/hub-clave.js --nueva luis`), sustituir **su** entrada dentro
  de `HUB_CLAVES` y hacer *Deploys → Trigger deploy* (Netlify solo lee las
  variables al desplegar). Se cierran sus sesiones abiertas y las de los demás
  siguen.
- **Quitar a una persona**: borrar su entrada y redesplegar.
- **Cerrar la sesión de todo el mundo** (p. ej. si se pierde un móvil):
  cambiar `HUB_SESION_SECRETO` y redesplegar.
- **Alguien se ha bloqueado** por fallar 10 veces: esperar 15 min (el contador
  es por conexión, no por persona).

## Pipo: cómo escribe su estado del día

Una vez al día, en su revisión:

```bash
curl -X PUT https://ofipapel.netlify.app/.netlify/functions/pipo-estado \
  -H "Authorization: Bearer $PIPO_TOKEN" -H "Content-Type: application/json" \
  -d @estado.json
```

```json
{
  "fecha": "2026-12-21",
  "creditos": { "ayer": 12.4, "ciclo": 318, "limite": 1000 },
  "despliegues_fallidos": [
    { "sitio": "ofipapel", "cuando": "2026-12-20 18:02", "motivo": "build: npm ci" }
  ],
  "clientes_esperando": 2,
  "vencimientos": [ { "que": "IGIC Mod.420 4T", "fecha": "2027-01-20", "importe": 1234.56 } ],
  "avisos": [ "Renovar el dominio en enero" ]
}
```

- Solo se guardan esos campos; cualquier otro se descarta.
- **No van datos personales**: si un texto lleva algo con pinta de teléfono o
  de correo, se rechaza entero (`400`, con la lista de qué campo). De los
  clientes que esperan a una persona va **solo el número**.
- Responde `200` con lo guardado; `401` si el token no vale.
- Pipo vive en `ofipapel`: en el hub del sitio del bot su ficha sale sin datos.

## Fase 2 (pendiente)

Buzón de encargos del equipo para que Pipo los recoja en su revisión diaria.
Hoy los encargos van por «Hablar con Pipo» (WhatsApp).
