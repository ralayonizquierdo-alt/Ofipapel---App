// Las fotos que mandan los clientes: bajarlas de Meta y guardarlas.
//
// Hasta ahora una foto se perdía: el bot decía que no la podía leer y ahí
// acababa todo. Pero "¿tenéis este?" con la foto del cartucho es de las formas
// más comunes de preguntar, y quien la atiende necesita VERLA.
//
// Por qué hay que copiarlas y no basta con guardar el enlace: Meta no da una
// URL pública. Da un identificador con el que se pide una URL temporal, que
// caduca (unos minutos) y que además exige el token para descargarla. Un enlace
// guardado hoy no sirve mañana, así que la única forma de que la foto siga ahí
// cuando alguien abra el panel es traerse el fichero.
//
// Dónde se guardan: Netlify Blobs, no Upstash. Redis es para texto y se paga
// por comando y por ancho de banda; meter ahí fotos en base64 sería caro y
// tonto. Blobs ya se usa en este repo (marketing-engine) y está hecho para esto.

const { connectLambda, getStore } = require('@netlify/blobs');

const GRAPH_API_VERSION = 'v20.0';
const STORE_NAME = 'whatsapp-media';

// Tope de tamaño. WhatsApp ya limita las imágenes a 5 MB, pero un documento
// puede ser mucho mayor y no queremos que una descarga se coma el presupuesto
// de 10 segundos del webhook ni llenar el almacén.
const MAXIMO_BYTES = 5 * 1024 * 1024;

// Cuánto se espera a Meta. Corto a propósito: el webhook entero tiene ~10
// segundos antes de que Meta dé la respuesta por perdida y reenvíe el mensaje.
// Si la descarga no cabe, se prefiere contestar sin la foto a quedarse sin
// contestar — el aviso al equipo sale igual.
const TIMEOUT_MS = 4000;

// LAS NOTAS DE VOZ TAMBIÉN SE GUARDAN (2/11/2026).
//
// «Cuando un cliente envía una nota de voz yo no puedo escucharla, solo llega
// un aviso» (propietario). Era verdad: el audio se registraba como «[El cliente
// envió un audio]» y el fichero se perdía, así que para enterarse había que
// abrir WhatsApp en el móvil.
//
// El bot NO las escucha —no sabe— y eso no cambia: sigue ofreciendo una
// persona. Lo que cambia es que esa persona ahora puede darle al play en el
// panel, que es justo lo que faltaba.
//
// Las notas de voz de WhatsApp llegan como `audio/ogg; codecs=opus` (el tipo se
// parte por el «;» más abajo). El resto son audios reenviados desde otra app.
const TIPOS_ACEPTADOS = [
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/wav', 'audio/webm',
];

// Para decidir cómo pintarlo en el panel: un audio necesita un reproductor, no
// una etiqueta de imagen.
function esAudio(tipo) {
  return String(tipo || '').startsWith('audio/');
}

// QUÉ ES DE VERDAD EL FICHERO, por sus primeros bytes. El tipo que declara Meta
// lo pone el móvil de quien lo manda: una página web disfrazada de «foto.jpg»
// llegaría con tipo de imagen. Devuelve el tipo real o null si no es una foto
// ni un PDF.
function tipoPorContenido(buffer) {
  const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  // La norma del PDF deja que haya algo de basura delante de la firma.
  if (b.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  return null;
}

// Cabeceras para servirlo en el panel sin que el navegador pueda tomarlo por
// una página: ni adivina el tipo, ni ejecuta nada que lleve dentro. Lo que no
// sea de un tipo conocido se descarga, no se abre.
function cabecerasParaServir(tipo) {
  const conocido = TIPOS_ACEPTADOS.includes(tipo);
  const cabeceras = {
    'Content-Type': conocido ? tipo : 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': conocido ? 'inline' : 'attachment',
    // Privado y sin caché compartida: son fotos de clientes.
    'Cache-Control': 'private, max-age=3600',
  };
  // Al PDF no: con «sandbox» el visor de Chrome se queda en blanco.
  if (tipo !== 'application/pdf') cabeceras['Content-Security-Policy'] = "default-src 'none'; sandbox";
  return cabeceras;
}

// Baja un adjunto de Meta. Son DOS pasos, y el segundo también necesita el
// token: la URL que devuelve el primero no es pública.
async function descargarDeMeta(mediaId) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) return { ok: false, error: 'Falta WHATSAPP_TOKEN.' };

  try {
    const meta = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${mediaId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!meta.ok) return { ok: false, error: `Meta devolvió ${meta.status} al pedir la URL.` };

    const datos = await meta.json();
    if (!datos?.url) return { ok: false, error: 'Meta no devolvió URL de descarga.' };

    const tipo = String(datos.mime_type || '').split(';')[0].trim();
    if (!TIPOS_ACEPTADOS.includes(tipo)) {
      return { ok: false, error: `Tipo no admitido: ${tipo || 'desconocido'}.` };
    }
    if (Number(datos.file_size) > MAXIMO_BYTES) {
      return { ok: false, error: `Pesa ${Math.round(datos.file_size / 1024)} KB, más del máximo.` };
    }

    const bin = await fetch(datos.url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!bin.ok) return { ok: false, error: `Meta devolvió ${bin.status} al descargar.` };

    const buffer = Buffer.from(await bin.arrayBuffer());
    if (buffer.length > MAXIMO_BYTES) return { ok: false, error: 'El fichero pesa más del máximo.' };

    // Los audios no se comprueban: hay muchos formatos, y perder la nota de voz
    // de un cliente sería peor. Se sirven siempre como audio, con «nosniff».
    if (esAudio(tipo)) return { ok: true, buffer, tipo };
    const real = tipoPorContenido(buffer);
    if (!real) return { ok: false, error: `Dice ser ${tipo} y su contenido no lo es.` };
    return { ok: true, buffer, tipo: real };
  } catch (err) {
    const motivo = err.name === 'TimeoutError' ? `tardó más de ${TIMEOUT_MS} ms` : err.message;
    console.error('whatsapp-media: no se pudo bajar el adjunto:', motivo);
    return { ok: false, error: motivo };
  }
}

// La clave con la que se guarda y con la que luego el panel lo pide. Lleva el
// teléfono dentro para poder comprobar, al servirlo, que quien lo pide está
// mirando esa conversación y no adivinando identificadores.
function claveDeMedia(phone, mediaId) {
  return `${String(phone).replace(/\D/g, '')}/${String(mediaId).replace(/[^A-Za-z0-9_-]/g, '')}`;
}

async function guardar(event, phone, mediaId, buffer, tipo) {
  connectLambda(event);
  const store = getStore(STORE_NAME);
  await store.set(claveDeMedia(phone, mediaId), buffer, { metadata: { tipo, phone: String(phone), guardado: Date.now() } });
}

async function leer(event, phone, mediaId) {
  connectLambda(event);
  const store = getStore(STORE_NAME);
  const res = await store.getWithMetadata(claveDeMedia(phone, mediaId), { type: 'arrayBuffer' });
  if (!res) return null;
  return { buffer: Buffer.from(res.data), tipo: res.metadata?.tipo || 'application/octet-stream' };
}

// LAS FOTOS SE BORRAN A LOS 5 DÍAS (decisión del propietario, 20/12/2026).
//
// Solo las imágenes: las notas de voz y los PDF se quedan. El almacén no dice
// cuándo se guardó cada cosa, así que la fecha va en los metadatos. Las fotos
// de antes de este cambio no la llevan: para ellas los 5 días empiezan a contar
// la primera vez que pasa la limpieza (`inicio`, en un almacén aparte).
//
// Ante la duda no se borra: sin tipo, con una fecha rara o si algo falla, se
// deja para la vuelta siguiente.
const DIAS_FOTOS = 5;
const STORE_LIMPIEZA = 'whatsapp-media-limpieza';

async function limpiarFotosViejas({ store, marcas, ahora = Date.now(), tope = 20000 }) {
  const acaba = Date.now() + tope;
  const { blobs } = await store.list();
  const r = { total: blobs.length, revisadas: 0, borradas: 0, fallos: 0 };
  if (!blobs.length) return r;

  let inicio = Number(await marcas.get('inicio'));
  if (!(inicio > 0)) {
    inicio = ahora;
    await marcas.set('inicio', String(inicio));
  }

  // Se empieza cada vez por un sitio distinto: si un día no da tiempo a verlas
  // todas, las del final no se quedan siempre sin mirar.
  const desde = Math.floor(Math.random() * blobs.length);
  const cola = [...blobs.slice(desde), ...blobs.slice(0, desde)];
  const limite = ahora - DIAS_FOTOS * 24 * 3600 * 1000;
  const trabajar = async () => {
    while (cola.length && Date.now() < acaba) {
      const { key } = cola.pop();
      try {
        const metadata = (await store.getMetadata(key))?.metadata || {};
        r.revisadas++;
        if (!String(metadata.tipo || '').startsWith('image/')) continue;
        const guardado = metadata.guardado === undefined ? inicio : Number(metadata.guardado);
        if (!(guardado > 0) || guardado > limite) continue;
        await store.delete(key);
        r.borradas++;
      } catch (err) {
        r.fallos++;
        // Sin la clave: lleva dentro el teléfono del cliente.
        console.error('whatsapp-media: no se pudo limpiar una foto:', err.message);
      }
    }
  };
  await Promise.all(Array.from({ length: 10 }, trabajar));
  return r;
}

// Baja y guarda de una vez. Devuelve el id con el que el panel podrá pedirlo, o
// null si algo falló — y que falle NO es grave: el mensaje se registra igual y
// el aviso al equipo sale igual, solo que sin la foto.
//
// Devuelve TAMBIÉN el contenido (`buffer`), porque el que acaba de bajar la foto
// es el único que la tiene en la mano: leerla (whatsapp-vision.js) ocurre en el
// mismo turno, y volver a pedírsela a Netlify Blobs sería una ida y vuelta de
// más dentro de los ~10 segundos que da Meta. Si el guardado falla pero la
// descarga fue bien se devuelve igual, sin `mediaId`: en el panel no se verá la
// foto, pero el bot sí puede contestar lo que hay en ella, que es lo que el
// cliente está esperando.
async function guardarAdjuntoDeCliente(event, phone, mediaId) {
  const bajado = await descargarDeMeta(mediaId);
  if (!bajado.ok) return null;
  const datos = { tipo: bajado.tipo, bytes: bajado.buffer.length, buffer: bajado.buffer };
  try {
    await guardar(event, phone, mediaId, bajado.buffer, bajado.tipo);
    return { ...datos, mediaId };
  } catch (err) {
    console.error('whatsapp-media: no se pudo guardar en Blobs:', err.message);
    return { ...datos, mediaId: null };
  }
}

// Cómo queda marcado en el historial que un mensaje trae foto. El panel busca
// esta marca para pintar la imagen; el webhook la escribe. Vive aquí, en un solo
// sitio, para que los dos no se desincronicen.
// La clase va detrás de un «|» y es OPCIONAL a propósito: los miles de
// mensajes ya guardados no la llevan, y tienen que seguir pintándose como
// hasta ahora. Sin clase = imagen, que es lo que eran todos.
const MARCA_ADJUNTO = '[ADJUNTO:';
const RE_ADJUNTO = /^\[ADJUNTO:([A-Za-z0-9_-]+)(?:\|([a-z]+))?\]/;

// Devuelve { mediaId, clase, texto } si el mensaje del historial trae adjunto,
// o null. `clase` es 'audio' o 'imagen'.
function adjuntoDelHistorial(contenido) {
  const m = RE_ADJUNTO.exec(String(contenido || ''));
  if (!m) return null;
  return {
    mediaId: m[1],
    clase: m[2] === 'audio' ? 'audio' : 'imagen',
    texto: String(contenido).replace(RE_ADJUNTO, '').trim(),
  };
}

// Cómo se escribe la marca al guardar. En un solo sitio, para que quien la
// escribe y quien la lee no se desincronicen.
function marcaDeAdjunto(mediaId, tipo) {
  return `${MARCA_ADJUNTO}${mediaId}${esAudio(tipo) ? '|audio' : ''}]`;
}

module.exports = {
  guardarAdjuntoDeCliente,
  guardar,
  limpiarFotosViejas,
  STORE_NAME,
  STORE_LIMPIEZA,
  DIAS_FOTOS,
  MARCA_ADJUNTO,
  marcaDeAdjunto,
  esAudio,
  adjuntoDelHistorial,
  leer,
  claveDeMedia,
  MAXIMO_BYTES,
  TIPOS_ACEPTADOS,
  tipoPorContenido,
  cabecerasParaServir,
};
