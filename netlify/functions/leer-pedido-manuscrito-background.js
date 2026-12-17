// Lee documentos de pedidos para control-pedidos.html y devuelve sus líneas.
// Dos modos (campo `modo` de la petición):
//   - 'manuscrito' (por defecto): foto de un pedido escrito a mano por el
//     comercial → cantidad, referencia, descripción y precio.
//   - 'documento': PDF (o foto) de un pedido, propuesta, albarán o factura de
//     un proveedor, del formato que sea → además EAN, uds/caja, descuentos
//     encadenados e importe de cada línea, y la base imponible del documento.
//     La página suma las líneas y la compara con esa base: si no cuadra, avisa.
//     Así sirve para cualquier proveedor sin escribir un lector para cada uno.
//
// El nombre del fichero es del primer modo; se mantiene para no romper la
// ruta ya publicada.
//
// Es una Background Function (sufijo -background): Netlify contesta 202 al
// momento y la deja correr hasta 15 min. Hace falta porque una hoja de 15-20
// líneas manuscritas tarda más que el límite de una función normal. El
// resultado se guarda en Netlify Blobs y la página lo recoge con
// leer-pedido-manuscrito-estado.js — el mismo patrón que
// marketing-engine-run-background.js + marketing-engine-status.js (DT-17).
//
// El modelo SOLO transcribe. No compara con la propuesta ni decide nada: eso
// lo hace control-pedidos-logica.js (con pruebas), y el usuario revisa la
// transcripción antes de comparar. La red de seguridad contra una cifra mal
// leída no está aquí sino en la página: cada referencia se contrasta con el
// catálogo del proveedor y la que no existe sale marcada.
//
// Probado a mano el 2026-10-02 con 14 fotos reales de Finocam (8 pedidos,
// 142 líneas): 141 bien leídas; la única errónea no existía en el catálogo y
// se detectó así. Aquellas lecturas no se hicieron con esta función: la
// primera llamada real tiene que revisarse con calma.
//
// Variables de entorno: ANTHROPIC_API_KEY (la de siempre). Desde el 15/12/2026
// exige la sesión de Supabase de una cuenta de la casa (auth-sesion.js); el
// OCR_TOKEN de antes ya no se usa y se puede borrar de Netlify.
//
// fetch directo y no el SDK de Anthropic, como chat-assistant.js y
// leer-reserva-airbnb.js: no añade dependencias al paquete de funciones.

const { connectLambda, getStore } = require('@netlify/blobs');
const { sesionSupabase, reclamaTrabajo } = require('./auth-sesion');

const STORE_NAME = 'pedidos-manuscritos';
const CLAUDE_MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 32000; // una factura larga, con todas sus líneas
const MAX_BASE64 = 24 * 1024 * 1024; // llega en trozos por leer-pedido-manuscrito-subir.js (~18 MB de fichero)
const TIPOS_OK = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const JOB_ID_OK = /^[A-Za-z0-9-]{8,64}$/;

const INSTRUCCIONES = `Esta foto es un pedido escrito a mano por un comercial de papelería en un talonario. Transcribe sus líneas.

Cómo suelen ser estas hojas:
- La foto puede estar girada 90°: léela en la orientación en que el texto tiene sentido.
- Arriba, escrito a mano, suele poner el número de pedido y el proveedor (p. ej. «Pedido Nº 5 · Finocam»); el cliente va en la casilla CLIENTE y la fecha en la de fecha.
- OJO: el talonario trae impreso un recuadro «FACTURA Nº» donde se escribe la HOJA (p. ej. «1/4», «2/4»). Eso va en «hoja», NUNCA en numeroPedido. numeroPedido es solo el número de «Pedido Nº …» (p. ej. «5»); si no aparece, déjalo vacío.
- Columnas: CANTIDAD, CONCEPTO-REFERENCIA y un importe a la derecha. Ese importe es el PRECIO UNITARIO aunque la columna se llame «IMPORTE»: 5 unidades a 4,13 se escriben «4,13», no «20,65».
- En CONCEPTO va primero la referencia (código numérico) y a veces una descripción breve («CALENDARIO», «AG. HAIKU»).
- Un guion, una coma o unas comillas en lugar de la descripción significan «lo mismo que arriba»: repite la descripción de la línea anterior.
- «1 EXP», «1 EXP.» o «1 EX» en la cantidad es un expositor: cantidad 1 y esExpositor = true.
- Puede haber notas sueltas como «Añadir al pedido nº 4»: cópialas en notas.

Reglas:
- Una entrada por cada línea escrita, en el mismo orden. No te saltes ninguna ni inventes ninguna.
- Copia la referencia cifra a cifra, sin completarla ni corregirla aunque te parezca rara. Si una cifra está tachada, repasada o es ambigua, escribe tu mejor lectura y explica la duda en «duda» (p. ej. «la 3ª cifra puede ser 2 o 7»). Si todo está claro, deja «duda» vacío.
- Cantidad y precio tal como están escritos (precio con coma decimal). Si no hay precio, déjalo vacío.
- Los campos de cabecera que no aparezcan, vacíos.`;

const INSTRUCCIONES_DOCUMENTO = `Este documento es un pedido, una propuesta, un albarán o una factura de un proveedor de material de oficina y papelería. Transcribe sus líneas de artículo para compararlas con nuestro pedido.

Para cada línea de artículo (de todas las páginas, y de todos los albaranes si la factura agrupa varios):
- referencia: el código del artículo del proveedor, tal cual (mismos ceros a la izquierda, guiones y letras). Si hay dos códigos, el del proveedor; el código de barras va en «ean».
- ean: el código de barras EAN/ISBN si aparece; si no, vacío.
- descripcion: la descripción tal cual.
- cantidad: unidades servidas o pedidas. Si viene en cajas y también en unidades, las unidades.
- udsCaja: unidades por caja o envase si aparece; si no, vacío.
- precio: el precio unitario ANTES de descuentos (precio de tarifa o bruto).
- descuentos: los descuentos de la línea en porcentaje, en orden y separados por «+» (p. ej. «10+5»). Vacío si no hay.
- importe: el importe de la línea tal como figura, después de sus descuentos y SIN impuestos.
- duda: si algo de la línea no se lee bien o es ambiguo, explícalo; si no, vacío.
- pedido: solo si el documento agrupa VARIOS pedidos nuestros en bloques (p. ej. una factura con «Pedido Cliente: Pedido 5_ B2F», «Pedido Cliente: Pedido 6_B2F»… encabezando cada bloque de líneas), el pedido del bloque al que pertenece esta línea, copiado tal cual; si el documento es de un solo pedido, vacío.

Reglas:
- Copia los números tal como están (coma decimal). No calcules ni corrijas nada: si un importe no cuadra con precio × cantidad, cópialo igualmente.
- No incluyas como líneas los portes, recargos, ecotasas ni totales: anótalos en «notas» con su importe.
- baseImponible: la suma de las líneas o base imponible del documento antes de impuestos (si hay varias bases, su suma), tal como figura. dtoGlobal: un descuento que se aplique a todo el documento («Dto. pronto pago», «Descuento global»), en porcentaje; si no hay, vacío.
- proveedor: la empresa que VENDE el material (Finocam, Miquelrius…). Si el documento es un pedido que hace Ofipapel / Suministros de Oficina Ofipapel, el proveedor es el DESTINATARIO del pedido, nunca Ofipapel.
- pedidoCliente: a qué pedido nuestro corresponde el documento, tal como figure: «su pedido nº 5», «s/ref. PEDIDO Nº3 METALICA», observaciones con el nombre de un cliente final… Copia el texto tal cual; si no aparece, vacío.
- Los campos que no aparezcan, vacíos.`;

const ESQUEMA_DOCUMENTO = {
  type: 'object',
  properties: {
    proveedor: { type: 'string', description: 'quien vende el material; nunca Ofipapel' },
    tipoDocumento: { type: 'string', description: 'pedido, propuesta, albarán, factura u otro' },
    numero: { type: 'string' },
    fecha: { type: 'string' },
    pedidoCliente: { type: 'string', description: 'nº de pedido del cliente y/o nombre del cliente final, tal como figuren' },
    baseImponible: { type: 'string' },
    dtoGlobal: { type: 'string' },
    notas: { type: 'string' },
    lineas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          referencia: { type: 'string' },
          ean: { type: 'string' },
          descripcion: { type: 'string' },
          cantidad: { type: 'string' },
          udsCaja: { type: 'string' },
          precio: { type: 'string' },
          descuentos: { type: 'string' },
          importe: { type: 'string' },
          duda: { type: 'string' },
          pedido: { type: 'string', description: 'pedido nuestro del bloque de esta línea si el documento agrupa varios; si no, vacío' },
        },
        required: ['referencia', 'ean', 'descripcion', 'cantidad', 'udsCaja', 'precio', 'descuentos', 'importe', 'duda', 'pedido'],
        additionalProperties: false,
      },
    },
  },
  required: ['proveedor', 'tipoDocumento', 'numero', 'fecha', 'pedidoCliente', 'baseImponible', 'dtoGlobal', 'notas', 'lineas'],
  additionalProperties: false,
};

const ESQUEMA = {
  type: 'object',
  properties: {
    numeroPedido: { type: 'string', description: 'solo el número de «Pedido Nº …»; nunca la hoja del talonario (1/4)' },
    proveedor: { type: 'string' },
    cliente: { type: 'string' },
    fecha: { type: 'string' },
    hoja: { type: 'string', description: 'p. ej. «2/4» si la hoja está numerada' },
    notas: { type: 'string' },
    lineas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          cantidad: { type: 'string' },
          esExpositor: { type: 'boolean' },
          referencia: { type: 'string' },
          descripcion: { type: 'string' },
          precio: { type: 'string' },
          duda: { type: 'string' },
        },
        required: ['cantidad', 'esExpositor', 'referencia', 'descripcion', 'precio', 'duda'],
        additionalProperties: false,
      },
    },
  },
  required: ['numeroPedido', 'proveedor', 'cliente', 'fecha', 'hoja', 'notas', 'lineas'],
  additionalProperties: false,
};

async function leerConClaude(apiKey, imagenBase64, mediaType, modo) {
  const documento = modo === 'documento';
  const adjunto = mediaType === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: mediaType, data: imagenBase64 } }
    : { type: 'image', source: { type: 'base64', media_type: mediaType, data: imagenBase64 } };
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      // Si un clasificador de seguridad rechazara la petición (no debería con
      // un pedido de papelería), se reintenta en otro modelo en el servidor.
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: MAX_TOKENS,
      fallbacks: 'default',
      // Leer cifras manuscritas dudosas sí merece pensar algo; 'high' sería
      // más lento sin que haga falta para una hoja de talonario.
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: documento ? ESQUEMA_DOCUMENTO : ESQUEMA },
      },
      messages: [{
        role: 'user',
        content: [
          adjunto,
          { type: 'text', text: documento ? INSTRUCCIONES_DOCUMENTO : INSTRUCCIONES },
        ],
      }],
    }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error((data.error && data.error.message) || `Claude respondió ${resp.status}`);
  if (data.stop_reason === 'refusal') throw new Error('El modelo no ha querido procesar la imagen');
  if (data.stop_reason === 'max_tokens') throw new Error('La respuesta se cortó: el documento tiene demasiadas líneas para leerlo de una vez. Pártelo en dos.');

  const texto = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return JSON.parse(texto);
  } catch {
    throw new Error('La lectura no ha devuelto un resultado válido');
  }
}

exports.handler = async (event) => {
  // Sesión de Supabase de una cuenta de la casa (auditoría 15/12/2026).
  let usuario;
  try {
    usuario = await sesionSupabase(event);
  } catch (err) {
    console.error(`leer-pedido-manuscrito: sin sesión válida (${err.message}), petición descartada.`);
    return;
  }

  let payload;
  try {
    payload = JSON.parse(event.body || '{}');
  } catch {
    console.error('leer-pedido-manuscrito: JSON inválido.');
    return;
  }

  // El fichero normalmente NO viene aquí: esta función rechaza cuerpos de más
  // de ~256 KB, así que la página lo sube antes con leer-pedido-manuscrito-subir.js
  // y aquí llega solo el jobId. Se sigue aceptando dentro del cuerpo si cabe.
  let { imagenBase64, mediaType } = payload;
  const { jobId } = payload;
  const modo = payload.modo === 'documento' ? 'documento' : 'manuscrito';
  if (typeof jobId !== 'string' || !JOB_ID_OK.test(jobId)) {
    // Sin jobId válido no hay dónde dejar el resultado: solo queda el log.
    console.error('leer-pedido-manuscrito: falta jobId o no es válido.');
    return;
  }

  connectLambda(event);
  const store = getStore(STORE_NAME);
  try {
    await reclamaTrabajo(store, jobId, usuario);
  } catch (err) {
    console.error(`leer-pedido-manuscrito: ${err.message}`);
    return;
  }
  const fallo = (error) => store.setJSON(jobId, { status: 'error', error, terminado: new Date().toISOString() });

  try {
    await store.setJSON(jobId, { status: 'running', inicio: new Date().toISOString() });
  } catch (err) {
    console.error('leer-pedido-manuscrito: Netlify Blobs no responde:', err.message);
    return;
  }

  if (!imagenBase64) {
    try {
      const entrada = await store.get('entrada-' + jobId, { type: 'json' });
      if (entrada) ({ imagenBase64, mediaType } = entrada);
      // Un fichero grande llega en trozos («entrada-<jobId>-<n>»): se juntan en orden.
      if (entrada && entrada.partes > 1) {
        const trozos = [];
        for (let i = 0; i < entrada.partes; i++) {
          const t = await store.get(`entrada-${jobId}-${i}`, { type: 'json' });
          if (!t || typeof t.trozo !== 'string') return fallo('La subida del fichero no se completó (falta un trozo). Vuelve a intentarlo.');
          trozos.push(t.trozo);
          await store.delete(`entrada-${jobId}-${i}`).catch(() => {});
        }
        imagenBase64 = trozos.join('');
      }
      // Lleva la foto o la factura: no se guarda más de lo necesario.
      await store.delete('entrada-' + jobId).catch(() => {});
    } catch (err) {
      return fallo(`No se pudo recuperar el fichero subido: ${err.message}`);
    }
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fallo('Lector no configurado (falta ANTHROPIC_API_KEY en Netlify)');
  if (typeof imagenBase64 !== 'string' || !imagenBase64) return fallo('No ha llegado el fichero (la subida no se completó)');
  if (!TIPOS_OK.includes(mediaType)) return fallo(`Formato no admitido: ${mediaType || 'desconocido'}`);
  if (imagenBase64.length > MAX_BASE64) return fallo('El fichero es demasiado grande (máximo unos 18 MB). Si es un PDF escaneado, prueba a reducirlo o a hacer una foto de cada página.');

  try {
    const resultado = await leerConClaude(apiKey, imagenBase64, mediaType, modo);
    await store.setJSON(jobId, { status: 'done', resultado, terminado: new Date().toISOString() });
  } catch (err) {
    console.error('leer-pedido-manuscrito:', err.message);
    await fallo(err.message).catch(() => {});
  }
};
