// Almacén de conversaciones archivadas del bot de WhatsApp, usando Upstash Redis
// a través de su API REST (sin SDK, sin dependencias npm nuevas — solo fetch).
//
// Si UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN no están configuradas,
// todas las funciones devuelven valores vacíos sin lanzar error, para que el
// resto del bot siga funcionando igual aunque no se haya activado el archivado.

const crypto = require('crypto');

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const MAX_STORED_MESSAGES = 200; // mensajes por conversación que se conservan archivados

function isConfigured() {
  return Boolean(REDIS_URL && REDIS_TOKEN);
}

async function redisCommand(args) {
  if (!isConfigured()) return null;
  try {
    const resp = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    if (!resp.ok) {
      console.error('Error de Upstash Redis:', resp.status, await resp.text());
      return null;
    }
    const data = await resp.json();
    return data.result;
  } catch (err) {
    console.error('Fallo llamando a Upstash Redis:', err);
    return null;
  }
}

async function loadConversation(phone) {
  const raw = await redisCommand(['GET', `conv:${phone}`]);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function pushMessages(phone, newMessages) {
  if (!isConfigured()) return;
  const now = Date.now();
  const messages = await loadConversation(phone);
  for (const m of newMessages) messages.push({ ...m, ts: now });
  const trimmed = messages.slice(-MAX_STORED_MESSAGES);
  await redisCommand(['SET', `conv:${phone}`, JSON.stringify(trimmed)]);
  await redisCommand(['SADD', 'conversations_index', phone]);
}

// El `wamid` es el identificador que le pone Meta al mensaje del cliente. Se
// guarda para poder CITARLO al contestar (el "responder" de WhatsApp, que en la
// API es `context.message_id`). Es opcional: sin él todo sigue igual, solo que
// a ese mensaje no se le puede responder citando.
async function appendMessages(phone, userText, botReply, wamid) {
  await pushMessages(phone, [
    { role: 'user', content: userText, ...(wamid ? { wamid } : {}) },
    { role: 'assistant', content: botReply },
  ]);
}

// Identifica un mensaje por su contenido, no por su posición.
//
// Hace falta para borrar sin equivocarse: el índice de un mensaje en la lista
// cambia si mientras tanto llega otro, o si la conversación se recorta al pasar
// de MAX_STORED_MESSAGES. Borrar "el número 7" a ciegas es borrar cualquier
// cosa. Con la huella, si lo que hay en esa posición no es lo que se estaba
// mirando, no se borra nada.
function huellaDeMensaje(m) {
  return crypto
    .createHash('sha1')
    .update(`${m?.role || ''}|${m?.content || ''}`)
    .digest('hex')
    .slice(0, 12);
}

// Quita UN mensaje del archivo del panel.
//
// OJO CON LO QUE ESTO NO ES: no lo borra del WhatsApp del cliente. La Cloud API
// de Meta no tiene forma de retirar un mensaje ya enviado — no existe ese
// endpoint —, así que lo de "eliminar para todos" de la app de WhatsApp aquí no
// se puede hacer. Esto solo limpia lo que se ve en el panel.
async function borrarMensaje(phone, indice, huella) {
  if (!isConfigured()) return { ok: false, motivo: 'sin-almacen' };

  const messages = await loadConversation(phone);
  const m = messages[indice];
  if (!m) return { ok: false, motivo: 'no-esta' };
  if (huellaDeMensaje(m) !== huella) return { ok: false, motivo: 'cambiado' };

  messages.splice(indice, 1);
  await redisCommand(['SET', `conv:${phone}`, JSON.stringify(messages)]);
  return { ok: true };
}

// Guarda solo el mensaje del cliente, sin respuesta del bot emparejada — se usa
// cuando el bot está en pausa y es una persona quien va a responder desde el panel.
async function appendCustomerMessage(phone, userText, wamid) {
  await pushMessages(phone, [{ role: 'user', content: userText, ...(wamid ? { wamid } : {}) }]);
}

// Guarda SOLO la respuesta del bot, sin mensaje del cliente emparejado. Se usa
// en el reintento en segundo plano: el mensaje del cliente ya se archivó al
// recibirlo (para no perderlo si el reintento falla) y aquí solo falta añadir
// lo que se le acabó contestando.
async function appendBotReply(phone, botText) {
  await pushMessages(phone, [{ role: 'assistant', content: botText }]);
}

// Guarda una respuesta escrita a mano desde el panel de conversaciones (no del bot).
async function appendAgentMessage(phone, agentText, wamid) {
  await pushMessages(phone, [{ role: 'agent', content: agentText, ...(wamid ? { wamid } : {}) }]);
}

// EL ÚLTIMO FALLO DEL BOT, PARA QUE SE VEA.
//
// El bot estuvo una semana sin contestar a nadie (10-17/9/2026) por un
// TypeError en cada mensaje. El error se capturaba, se escribía en unos logs
// que nadie mira, y se le devolvía 200 a Meta — o sea que Meta lo daba por
// entregado y no reintentaba. Desde fuera no se distinguía de "hoy no ha
// escrito nadie". Se descubrió a los siete días, y de casualidad.
//
// Que el bot se rompa alguna vez es inevitable. Que se rompa EN SILENCIO no.
// Aquí se anota el último fallo y el panel lo enseña en rojo, que es donde se
// mira todos los días.
//
// Caduca solo a los 30 días: un fallo de hace un mes ya no dice nada y no debe
// quedarse asustando en el panel para siempre.
const FALLO_TTL_SEGUNDOS = 30 * 24 * 3600;

async function registrarFalloDelBot(mensaje, telefono) {
  if (!isConfigured()) return;
  const dato = {
    cuando: Date.now(),
    mensaje: String(mensaje || 'error desconocido').slice(0, 300),
    telefono: telefono || null,
  };
  await redisCommand(['SET', 'ultimo_fallo', JSON.stringify(dato), 'EX', String(FALLO_TTL_SEGUNDOS)]);
}

async function getUltimoFallo() {
  const raw = await redisCommand(['GET', 'ultimo_fallo']);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// POR QUÉ NO SALIÓ UN MENSAJE QUE SE ESCRIBIÓ A MANO.
//
// Cuando un envío falla, Meta contesta con un motivo concreto (un código y una
// frase). Eso se escribía en los logs y se tiraba: al panel solo llegaba un
// código nuestro por la URL, y si no era uno de los conocidos se enseñaba "puede
// que hayan pasado más de 24 h" — una suposición, que el 17/10/2026 salió
// JUSTO DEBAJO del cartel que decía que la ventana estaba abierta y quedaban
// 13 h 14 min. Las dos cosas no pueden ser ciertas, y con eso delante no hay
// manera de saber qué pasó.
//
// Se guarda lo que dijo Meta, tal cual, para poder enseñarlo. Caduca solo: es
// el fallo de un envío concreto, no un estado.
// LA FOTO QUE ESTÁ ESPERANDO A SU PREGUNTA.
//
// En WhatsApp la foto y la pregunta llegan como dos mensajes: primero la imagen
// y un segundo después "¿y este papel?". Contestar a la foto sola es contestar
// a medias — por la foto no se sabe qué quiere saber el cliente (si la tenemos,
// cuánto vale, si hay otro color), y la pregunta manda sobre la imagen: la foto
// es el contexto. Decisión del propietario, 19/10/2026.
//
// Así que la foto leída se deja aquí en espera, y quien conteste se la lleva.
// La llave es el cliente, no el mensaje, porque puede mandar varias fotos
// seguidas antes de preguntar: se van acumulando y la pregunta se contesta con
// todas.
//
// QUIÉN CONTESTA SE DECIDE AQUÍ, y es la pieza delicada: la pregunta del
// cliente y la función de segundo plano (que despierta por si no llega ninguna
// pregunta) corren a la vez y las dos querrían contestar. `tomarFotosPendientes`
// las saca y las borra en una sola operación, así que solo una se las lleva; la
// otra se encuentra las manos vacías y se calla. Sin eso, el cliente recibiría
// dos respuestas a lo mismo, que es justo lo que se vino a quitar.
const FOTO_PENDIENTE_TTL_SEGUNDOS = 300;
const MAXIMO_FOTOS_EN_ESPERA = 4;

async function guardarFotoPendiente(phone, lectura) {
  if (!isConfigured() || !phone || !lectura) return;
  const clave = `foto_pendiente:${phone}`;
  const crudo = await redisCommand(['GET', clave]);
  let lecturas = [];
  try {
    lecturas = crudo ? JSON.parse(crudo) : [];
  } catch {
    lecturas = [];
  }
  if (!Array.isArray(lecturas)) lecturas = [];
  lecturas.push(lectura);
  await redisCommand([
    'SET',
    clave,
    JSON.stringify(lecturas.slice(-MAXIMO_FOTOS_EN_ESPERA)),
    'EX',
    String(FOTO_PENDIENTE_TTL_SEGUNDOS),
  ]);
}

// Devuelve las fotos en espera y las quita de en medio, en una sola operación.
// Quien reciba algo es el que contesta; quien reciba una lista vacía, se calla.
async function tomarFotosPendientes(phone) {
  if (!isConfigured() || !phone) return [];
  const crudo = await redisCommand(['GETDEL', `foto_pendiente:${phone}`]);
  if (!crudo) return [];
  try {
    const lecturas = JSON.parse(crudo);
    return Array.isArray(lecturas) ? lecturas : [];
  } catch {
    return [];
  }
}

const FALLO_ENVIO_TTL_SEGUNDOS = 24 * 3600;

async function guardarFalloDeEnvio(phone, detalle) {
  if (!isConfigured() || !phone) return;
  await redisCommand([
    'SET',
    `fallo_envio:${phone}`,
    JSON.stringify({ cuando: Date.now(), detalle: String(detalle || '').slice(0, 600) }),
    'EX',
    String(FALLO_ENVIO_TTL_SEGUNDOS),
  ]);
}

async function getFalloDeEnvio(phone) {
  const raw = await redisCommand(['GET', `fallo_envio:${phone}`]);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function borrarUltimoFallo() {
  if (!isConfigured()) return;
  await redisCommand(['DEL', 'ultimo_fallo']);
}

// LA PRUEBA DEL AVISO AL DUEÑO (4/12/2026).
//
// Guarda cuándo se mandó el último aviso de prueba, para dos cosas a la vez:
// comparar después con el acuse de entrega de Meta (si la marca de «entregado»
// del número del dueño es posterior a esto, el aviso LLEGÓ), y no dejar que
// nadie lo dispare más de una vez cada diez minutos. Una clave, los dos usos.
const AVISO_PRUEBA_TTL_S = 24 * 3600;

async function guardarAvisoPrueba(datos) {
  if (!isConfigured()) return;
  await redisCommand([
    'SET',
    'aviso_prueba',
    JSON.stringify({ cuando: Date.now(), ...datos }),
    'EX',
    String(AVISO_PRUEBA_TTL_S),
  ]);
}

async function getAvisoPrueba() {
  const raw = await redisCommand(['GET', 'aviso_prueba']);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// CLIENTES QUE ESCRIBIERON Y SE PERDIERON.
//
// Del 10 al 17 de septiembre de 2026 el bot reventaba en cada mensaje (ver
// scripts/probar-arranque-real.js). No se guardó ninguna conversación ni se
// contestó a nadie... con una excepción afortunada: guardarNombreWhatsapp se
// ejecuta en la PRIMERA línea del webhook, antes del punto donde reventaba, y
// escribe la ficha del cliente con su nombre y la fecha del primer contacto.
//
// Así que de quien escribió por primera vez esos días queda su número y su
// nombre, aunque no lo que dijo. De quien ya había escrito antes no queda
// nada: guardarNombreWhatsapp no reescribe la ficha si el nombre no ha
// cambiado, así que ni siquiera se actualizó la fecha.
//
// Se recorre con SCAN y no con KEYS: KEYS bloquea el servidor entero mientras
// recorre, y esto se lanza desde el panel a demanda. Cada vuelta del cursor es
// un comando, y los valores se piden en bloques con MGET (un comando por
// bloque, no por clave).
const FICHAS_POR_BLOQUE = 200;
const MAX_VUELTAS_SCAN = 100; // tope de seguridad: 20.000 fichas

// Recorre TODAS las fichas de cliente. Es una operación cara (un SCAN entero
// más varios MGET), así que solo la usan páginas del panel que se abren a mano
// — nunca el bot al contestar.
async function escanearFichas() {
  if (!isConfigured()) return [];

  const claves = [];
  let cursor = '0';
  let vueltas = 0;
  do {
    const res = await redisCommand(['SCAN', cursor, 'MATCH', 'cliente:*', 'COUNT', String(FICHAS_POR_BLOQUE)]);
    if (!Array.isArray(res)) break;
    cursor = String(res[0]);
    if (Array.isArray(res[1])) claves.push(...res[1]);
  } while (cursor !== '0' && ++vueltas < MAX_VUELTAS_SCAN);

  const fichas = [];
  for (let i = 0; i < claves.length; i += FICHAS_POR_BLOQUE) {
    const bloque = claves.slice(i, i + FICHAS_POR_BLOQUE);
    const valores = (await redisCommand(['MGET', ...bloque])) || [];
    bloque.forEach((clave, j) => {
      let ficha = null;
      try {
        ficha = valores[j] ? JSON.parse(valores[j]) : null;
      } catch {
        return; // una ficha corrupta no debe tumbar el listado entero
      }
      if (ficha) fichas.push({ phone: clave.replace(/^cliente:/, ''), ficha });
    });
  }
  return fichas;
}

// Lo que el equipo ha escrito a mano sobre clientes concretos, todo junto.
// Hasta ahora una nota solo se veía abriendo la conversación de esa persona: si
// no te acordabas de a quién se la pusiste, era como si no existiera.
async function listarNotasDeClientes() {
  const fichas = await escanearFichas();
  return fichas
    .filter(({ ficha }) => String(ficha.notas || '').trim())
    .map(({ phone, ficha }) => ({
      phone,
      nombre: ficha.nombre || ficha.nombreWhatsapp || '',
      notas: String(ficha.notas).trim(),
      ultimoContacto: Number(ficha.ultimoContacto) || 0,
    }))
    .sort((a, b) => b.ultimoContacto - a.ultimoContacto);
}

async function listarFichasPorPrimerContacto(desde, hasta) {
  if (!isConfigured()) return [];

  const claves = [];
  let cursor = '0';
  let vueltas = 0;
  do {
    const res = await redisCommand(['SCAN', cursor, 'MATCH', 'cliente:*', 'COUNT', String(FICHAS_POR_BLOQUE)]);
    if (!Array.isArray(res)) break;
    cursor = String(res[0]);
    if (Array.isArray(res[1])) claves.push(...res[1]);
  } while (cursor !== '0' && ++vueltas < MAX_VUELTAS_SCAN);

  const encontradas = [];
  for (let i = 0; i < claves.length; i += FICHAS_POR_BLOQUE) {
    const bloque = claves.slice(i, i + FICHAS_POR_BLOQUE);
    const valores = (await redisCommand(['MGET', ...bloque])) || [];
    bloque.forEach((clave, j) => {
      let ficha = null;
      try {
        ficha = valores[j] ? JSON.parse(valores[j]) : null;
      } catch {
        return; // una ficha corrupta no debe tumbar el listado entero
      }
      if (!ficha) return;
      const cuando = Number(ficha.primerContacto);
      if (!cuando || cuando < desde || cuando > hasta) return;
      encontradas.push({
        phone: clave.replace(/^cliente:/, ''),
        nombre: ficha.nombreWhatsapp || '',
        primerContacto: cuando,
        ultimoContacto: Number(ficha.ultimoContacto) || cuando,
      });
    });
  }

  // Del más reciente al más antiguo: el que escribió ayer sigue caliente, el
  // de hace una semana ya se ha ido a otro sitio.
  return encontradas.sort((a, b) => b.primerContacto - a.primerContacto);
}

async function listConversationPhones() {
  return (await redisCommand(['SMEMBERS', 'conversations_index'])) || [];
}

// Todo lo que la LISTA del panel necesita de cada conversación, en 4 comandos
// en total en vez de 4 POR CONVERSACIÓN.
//
// Esto no es una optimización de lujo, es lo que reventó la cuenta: con 40
// conversaciones eran 160 comandos por carga de la lista, y el panel se
// recargaba solo cada 30 segundos. Salen ~487.000 comandos al día — el cupo
// mensual entero de Upstash (500.000) consumido por UNA pestaña abierta en un
// día. Pasó de verdad el 8/9/2026: el bot se quedó sin poder guardar nada.
//
// MGET pide N claves y cuenta como UN comando, así que el coste deja de
// depender del número de conversaciones. Se usan solo claves de texto plano
// (conv:, viewed:, paused:, cliente:), que es lo que MGET admite.
async function loadListaConversaciones(phones) {
  if (!phones.length) return [];

  const [convs, vistas, pausas, fichas] = await Promise.all([
    redisCommand(['MGET', ...phones.map((p) => `conv:${p}`)]),
    redisCommand(['MGET', ...phones.map((p) => `viewed:${p}`)]),
    redisCommand(['MGET', ...phones.map((p) => `paused:${p}`)]),
    redisCommand(['MGET', ...phones.map((p) => `cliente:${p}`)]),
  ]);

  const json = (raw) => {
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  return phones.map((phone, i) => ({
    phone,
    messages: json(convs?.[i]) || [],
    lastViewed: Number(vistas?.[i]) || 0,
    pausado: pausas?.[i] === '1',
    ficha: json(fichas?.[i]),
  }));
}

// Borra por completo el historial archivado de un número (usado desde el panel,
// sobre todo para limpiar números de prueba). No se puede deshacer.
async function clearConversation(phone) {
  await redisCommand(['DEL', `conv:${phone}`]);
  await redisCommand(['SREM', 'conversations_index', phone]);
  // Y lo que cuelga de esa conversación, para no dejar restos que reaparezcan
  // si el mismo número vuelve a escribir: cuándo se leyó por última vez en el
  // panel y hasta dónde llegaban los acuses de WhatsApp.
  await redisCommand(['DEL', `viewed:${phone}`]);
  await redisCommand(['DEL', `entregado:${phone}`]);
  await redisCommand(['DEL', `leido:${phone}`]);
}

// Pausa las respuestas automáticas del bot para un número durante N horas (por
// defecto 24, alineado con la ventana de mensajería de WhatsApp), para que no se
// crucen con las respuestas manuales de una persona desde el panel.
async function pauseBot(phone, hours = 24) {
  await redisCommand(['SET', `paused:${phone}`, '1', 'EX', String(Math.round(hours * 3600))]);
}

async function isBotPaused(phone) {
  return (await redisCommand(['GET', `paused:${phone}`])) === '1';
}

async function resumeBot(phone) {
  await redisCommand(['DEL', `paused:${phone}`]);
}

// CUÁNTAS VECES LLEVA EL BOT CONTESTÁNDOLE A ESTE NÚMERO (2/12/2026).
//
// De dónde sale: Meta devolvió `131056` —«Business Account, Consumer pair rate
// limit hit: too many messages sent from this phone number to the same
// recipient in a short period of time»— y en los registros de Netlify se vio
// una sola conversación con **66 llamadas al webhook en cinco minutos**, a un
// ritmo regular de una cada segundo y medio, con el resto del día entero a
// cero. Eso no lo escribe una persona.
//
// Hasta ahora el bot no tenía ningún freno: contestaba a todo lo que entrara,
// las veces que hiciera falta. Un contestador automático al otro lado, o un
// sistema que reenvíe, basta para que los dos se hablen solos hasta que Meta
// corta el número — y el corte lo paga el cliente siguiente, que se queda sin
// respuesta.
//
// Ventana fija, no deslizante: la cuenta arranca con el primer turno y caduca
// sola. Así una conversación larga y normal (uno cada pocos minutos) nunca
// acumula, y una ráfaga sí.
const RITMO_VENTANA_S = 300;

async function contarTurnoDelBot(phone) {
  const clave = `ritmo:${phone}`;
  const n = Number(await redisCommand(['INCR', clave]));

  // Sin Upstash, o si Redis no contesta, `redisCommand` devuelve null. Entonces
  // esto devuelve 0 y el freno NO salta: falla ABIERTO, como el turno y como
  // claimMessage. Dejar a un cliente mudo es peor que contestarle de más.
  if (!Number.isFinite(n) || n <= 0) return 0;

  if (n === 1) {
    await redisCommand(['EXPIRE', clave, String(RITMO_VENTANA_S)]);
  } else if (n > 5) {
    // Si aquel EXPIRE se perdió (Redis tropezó justo ahí), la clave se queda
    // SIN caducidad y el freno no se soltaría nunca: el bot quedaría mudo con
    // ese cliente para siempre. Se comprueba solo cuando ya hay varios, que es
    // raro, para no gastar una llamada en cada turno normal.
    const ttl = Number(await redisCommand(['TTL', clave]));
    if (Number.isFinite(ttl) && ttl < 0) {
      await redisCommand(['EXPIRE', clave, String(RITMO_VENTANA_S)]);
    }
  }

  return n;
}

async function olvidarRitmo(phone) {
  await redisCommand(['DEL', `ritmo:${phone}`]);
}

// EL REINTENTO DEL AVISO AL DUEÑO NO PUEDE ENGENDRAR OTRO (4/12/2026).
//
// El aviso al dueño que falla se reintenta en texto libre. Pero Meta devuelve
// 200 cuando ACEPTA ese texto libre, no cuando lo entrega — lo mismo que ya
// nos enseñó la plantilla el 26/11—, así que fuera de la ventana de 24 h el
// reintento también acaba en un `failed`… que volvía a entrar por el mismo
// sitio y mandaba otro reintento. Y como Netlify atiende varias llamadas a la
// vez, no era un bucle plano: se multiplicaba (7, 11, 30 y 35 llamadas por
// minuto en los registros del 4/12) hasta que Meta cortaba el número del
// dueño por ritmo. O sea que el mecanismo puesto para que el aviso llegara
// era justo lo que lo impedía.
//
// Dos marcas. La primera es exacta: el `wamid` de cada reintento, para
// reconocer su propio fallo cuando vuelva. La segunda es la red de abajo, un
// tope por ventana, porque si un día no hay wamid que apuntar la primera no
// sirve de nada.
const REINTENTO_TTL_S = 3600;
const AVISOS_VENTANA_S = 600;

async function marcarReintentoAlDueno(wamid) {
  if (!wamid) return;
  await redisCommand(['SET', `reintento:${wamid}`, '1', 'EX', String(REINTENTO_TTL_S)]);
}

// DE CUÁL DE LOS DOS CAMINOS ES EL FALLO (30/12/2026).
//
// El aviso al dueño sale primero por PLANTILLA y, si esa falla, por texto
// libre. Como Meta devuelve 200 al aceptar y el fallo llega después por el
// webhook, al llegar un «failed» no había forma de saber cuál de los dos era:
// el aviso rojo del panel decía «WhatsApp aceptó el aviso y luego no lo
// entregó» a secas. Con eso se diagnosticó mal tres veces en un mes (20/11,
// 26/11, 4/12), porque los dos fallan de maneras distintas y se arreglan en
// sitios distintos: la plantilla, en la cuenta de WhatsApp Business; el texto
// libre, no se arregla — fuera de la ventana de 24 h no entrega nunca.
async function marcarPlantillaAlDueno(wamid) {
  if (!wamid) return;
  await redisCommand(['SET', `plantilla:${wamid}`, '1', 'EX', String(REINTENTO_TTL_S)]);
}

// Aquí se falla hacia «no lo sé»: un texto del panel que mienta sobre cuál
// falló es peor que uno que no lo diga, que es de donde venimos.
async function fuePlantillaAlDueno(wamid) {
  if (!wamid) return false;
  try {
    return (await redisCommand(['GET', `plantilla:${wamid}`])) !== null;
  } catch {
    return false;
  }
}

// Ojo: aquí se falla CERRADO, al revés que el turno o el freno de ritmo.
// Allí lo peor era dejar mudo a un cliente; aquí lo peor es un bucle que
// quema el número con el que hablamos con TODOS los clientes. Si no se puede
// comprobar, no se reintenta: se pierde un aviso, que es justo lo que ya
// pasaba, en vez de bloquear el número entero.
async function fueUnReintentoAlDueno(wamid) {
  if (!wamid) return true;
  return (await redisCommand(['GET', `reintento:${wamid}`])) !== null;
}

async function contarReintentoAlDueno() {
  const clave = 'reintentos:dueno';
  const n = Number(await redisCommand(['INCR', clave]));
  if (!Number.isFinite(n) || n <= 0) return Infinity; // sin Redis, no se reintenta
  if (n === 1) await redisCommand(['EXPIRE', clave, String(AVISOS_VENTANA_S)]);
  else if (n > 2) {
    const ttl = Number(await redisCommand(['TTL', clave]));
    if (Number.isFinite(ttl) && ttl < 0) await redisCommand(['EXPIRE', clave, String(AVISOS_VENTANA_S)]);
  }
  return n;
}

// ── Contraseña del panel ─────────────────────────────────────────────────────
// Guardada aquí para poder cambiarla desde el propio panel, sin entrar en
// Netlify ni desplegar. Se guarda el HASH, nunca la contraseña.
//
// DASHBOARD_PASSWORD sigue existiendo y es la de partida: vale mientras no se
// haya cambiado ninguna vez, y es la vía de recuperación si alguien olvida la
// nueva (se borra la clave de aquí y vuelve a mandar la del entorno).
// ─── Freno a la fuerza bruta en el acceso al panel ─────────────────────────
// Auditoría 15/12/2026: el panel tiene UNA contraseña compartida que da acceso
// a todas las conversaciones y a contestar como el negocio, y se podía probar
// sin límite. Ahora: 10 fallos en 15 min por IP y se cierra el acceso por
// contraseña desde esa IP hasta que pase la ventana. La IP se guarda resumida
// (hash), no en claro. Sin Upstash, cuenta en memoria del contenedor: peor que
// nada no es. Una sesión ya abierta (cookie) no se ve afectada nunca.
const ACCESO_MAX_FALLOS = 10;
const ACCESO_VENTANA_S = 15 * 60;
const fallosEnMemoria = new Map();

function claveAcceso(ip) {
  return `acceso:${crypto.createHash('sha256').update(String(ip || 'sin-ip')).digest('hex').slice(0, 24)}`;
}

/** Segundos que le quedan de bloqueo a esa IP, o 0 si puede intentarlo. */
async function accesoBloqueado(ip) {
  const clave = claveAcceso(ip);
  const n = Number(await redisCommand(['GET', clave]));
  if (Number.isFinite(n) && n > 0) {
    if (n < ACCESO_MAX_FALLOS) return 0;
    const ttl = Number(await redisCommand(['TTL', clave]));
    return Number.isFinite(ttl) && ttl > 0 ? ttl : ACCESO_VENTANA_S;
  }
  const m = fallosEnMemoria.get(clave);
  if (!m || m.hasta < Date.now()) return 0;
  return m.n >= ACCESO_MAX_FALLOS ? Math.ceil((m.hasta - Date.now()) / 1000) : 0;
}

async function anotarFalloDeAcceso(ip) {
  const clave = claveAcceso(ip);
  const n = Number(await redisCommand(['INCR', clave]));
  if (Number.isFinite(n) && n > 0) {
    if (n === 1) await redisCommand(['EXPIRE', clave, String(ACCESO_VENTANA_S)]);
    else {
      const ttl = Number(await redisCommand(['TTL', clave]));
      if (Number.isFinite(ttl) && ttl < 0) await redisCommand(['EXPIRE', clave, String(ACCESO_VENTANA_S)]);
    }
    return;
  }
  const m = fallosEnMemoria.get(clave);
  if (!m || m.hasta < Date.now()) fallosEnMemoria.set(clave, { n: 1, hasta: Date.now() + ACCESO_VENTANA_S * 1000 });
  else m.n += 1;
}

async function limpiarFallosDeAcceso(ip) {
  const clave = claveAcceso(ip);
  fallosEnMemoria.delete(clave);
  await redisCommand(['DEL', clave]);
}

async function getPanelPassword() {
  const raw = await redisCommand(['GET', 'panel:password']);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function setPanelPassword(record) {
  await redisCommand(['SET', 'panel:password', JSON.stringify(record)]);
}

// ── Interruptor general del bot ──────────────────────────────────────────────
// Distinto de pauseBot(phone), que silencia UNA conversación porque una persona
// la ha cogido: esto silencia el bot ENTERO, para todos los clientes a la vez.
// Es la palanca de "algo va mal, para ya" — el bot deja de responder solo, los
// mensajes de los clientes se siguen archivando en el panel, y se contesta a
// mano hasta reanudarlo.
//
// No lleva caducidad a propósito: una pausa de emergencia que se levanta sola
// sin que nadie se entere es peor que no tenerla. Se reanuda a mano.
const CLAVE_PAUSA_GLOBAL = 'bot:pausado';

async function getPausaGlobal() {
  const raw = await redisCommand(['GET', CLAVE_PAUSA_GLOBAL]);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // Con que exista la clave ya está pausado; si el contenido está corrupto,
    // se pausa igual. Ante la duda, callar es lo seguro.
    return { desde: 0, motivo: '' };
  }
}

async function pausarBotGlobal(motivo = '') {
  const estado = { desde: Date.now(), motivo: String(motivo).slice(0, 200) };
  await redisCommand(['SET', CLAVE_PAUSA_GLOBAL, JSON.stringify(estado)]);
  return estado;
}

async function reanudarBotGlobal() {
  await redisCommand(['DEL', CLAVE_PAUSA_GLOBAL]);
}

// Cuándo se le avisó a este cliente de que el bot está en pausa, guardado como
// el instante en que empezó ESA pausa. Así se le avisa una sola vez por pausa
// (no en cada mensaje que mande, que sería un bombardeo), pero si más adelante
// se vuelve a pausar, se le vuelve a avisar.
async function getAvisoPausa(phone) {
  const raw = await redisCommand(['GET', `avisopausa:${phone}`]);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function marcarAvisoPausa(phone, desde) {
  await redisCommand(['SET', `avisopausa:${phone}`, String(desde), 'EX', String(30 * 24 * 3600)]);
}

// Marca de "última vez que se abrió esta conversación en el panel", para poder
// contar cuántos mensajes del cliente han llegado desde entonces (mensajes sin
// leer) en el listado. Se actualiza cada vez que se abre el hilo de un número.
// ── Acuses de recibo de WhatsApp ─────────────────────────────────────────────
// Meta avisa por el mismo webhook de cuándo se ENTREGÓ y cuándo se LEYÓ cada
// mensaje que mandamos. En vez de guardar el estado de cada mensaje uno a uno
// (habría que ir apuntando el identificador que devuelve Meta al enviar), se
// guarda "hasta qué momento" está entregado y leído: los acuses llegan en orden
// y leer un mensaje implica haber leído los anteriores, así que con una fecha
// por conversación se sabe el estado de todos.
//
// Ojo: si el cliente tiene desactivadas las confirmaciones de lectura en su
// WhatsApp, el acuse de "leído" NO llega nunca — se quedará en "entregado"
// aunque lo haya leído. Eso es cosa suya, no del bot.
async function marcarEntrega(phone, estado, ts) {
  const clave = estado === 'read' ? `leido:${phone}` : `entregado:${phone}`;
  const previo = Number(await redisCommand(['GET', clave])) || 0;
  if (ts > previo) await redisCommand(['SET', clave, String(ts)]);
}

async function getEstadoEntrega(phone) {
  const [entregado, leido] = await Promise.all([
    redisCommand(['GET', `entregado:${phone}`]),
    redisCommand(['GET', `leido:${phone}`]),
  ]);
  return { entregado: Number(entregado) || 0, leido: Number(leido) || 0 };
}

async function markAsViewed(phone) {
  await redisCommand(['SET', `viewed:${phone}`, String(Date.now())]);
}

async function getLastViewed(phone) {
  const raw = await redisCommand(['GET', `viewed:${phone}`]);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ── Memoria del bot ──────────────────────────────────────────────────────────
// Dos cosas distintas, ambas guardadas aquí porque ya hay almacén compartido:
//
//  1. Caché de búsquedas: la web tarda varios segundos en responder cada
//     búsqueda (medido: 3,5-6 s, a veces más), así que se guarda el resultado un
//     rato. Si varios clientes preguntan por lo mismo el mismo día, solo el
//     primero espera. El plazo es corto a propósito: el precio y el stock
//     cambian, y es preferible repetir la consulta que dar un dato viejo.
//
//  2. Términos que los clientes buscaron y no encontramos, con su número de
//     veces, para poder revisarlos en el panel y enseñarle al bot a qué
//     corresponden (ver aliases más abajo).

async function getCachedSearch(key) {
  const raw = await redisCommand(['GET', `busqueda:${key}`]);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function setCachedSearch(key, value, ttlSeconds = 3600) {
  await redisCommand(['SET', `busqueda:${key}`, JSON.stringify(value), 'EX', String(ttlSeconds)]);
}

// LO QUE HABÍA AQUÍ: "búsquedas sin resultado".
//
// Cada vez que una búsqueda en el catálogo volvía vacía se apuntaba la frase
// del cliente, ya troceada y normalizada, para revisarla luego en el panel y
// decir a qué correspondía. La idea era buena; el resultado, no: lo que salía
// en la lista eran trozos de frase inconexos que casi nunca se parecían a lo
// que la persona había preguntado, así que no había forma de saber qué
// enseñarle. Quitado el 23/9/2026 a petición del propietario, junto con la
// escritura en cada búsqueda vacía (una petición menos a Upstash).
//
// Lo que se enseña ahora son NOTAS (ver whatsapp-notas.js): una frase escrita
// por una persona, con sentido, en vez de un trozo de búsqueda fallida.

// Aliases aprendidos: "lo que escribe el cliente" -> "como se llama de verdad en
// el catálogo" (folios -> papel fotocopia). Ya no se crean nuevos desde el panel
// (se creaban desde la lista de arriba, que ya no existe); los que haya
// guardados de antes se siguen aplicando y se pueden quitar. Para casos nuevos,
// o una nota, o la lista fija de `FRASES_ALIAS` en woocommerce-client.js.
async function getAliasesBusqueda() {
  const raw = await redisCommand(['HGETALL', 'alias_busqueda']);
  if (!raw) return {};
  // Upstash devuelve HGETALL como lista plana [campo, valor, campo, valor...]
  if (Array.isArray(raw)) {
    const obj = {};
    for (let i = 0; i < raw.length; i += 2) obj[raw[i]] = raw[i + 1];
    return obj;
  }
  return typeof raw === 'object' ? raw : {};
}

async function borrarAliasBusqueda(termino) {
  await redisCommand(['HDEL', 'alias_busqueda', (termino || '').trim().toLowerCase()]);
}

// ── Notas: lo que el equipo le enseña al bot ─────────────────────────────────
// Un alias arregla una búsqueda; una nota le enseña un HECHO ("las cajas
// registradoras de siempre ya no son legales"). Ver whatsapp-notas.js para el
// porqué y para las que van escritas en el propio código.
//
// Guardadas como un hash: campo = id, valor = JSON {tema, texto, ts}. Así
// quitar una no depende de reescribir la lista entera, que es donde se pierden
// cosas cuando dos personas tocan el panel a la vez.
const NOTAS_CLAVE = 'notas_negocio';

// Se leen en CADA mensaje que atiende el bot, y las cambia una persona a mano
// una vez cada mucho: no tiene sentido preguntarle a Upstash cada vez. Un
// minuto es el compromiso — lo bastante corto para que quien acaba de escribir
// una nota la vea funcionar enseguida, y lo bastante largo para que no cuente
// como una petición más por mensaje.
const NOTAS_MEMORIA_MS = 60 * 1000;
let notasEnMemoria = { datos: null, ts: 0 };

function olvidarNotasEnMemoria() {
  notasEnMemoria = { datos: null, ts: 0 };
}

async function listarNotasNegocio({ frescas = false } = {}) {
  if (!isConfigured()) return [];
  if (!frescas && notasEnMemoria.datos && Date.now() - notasEnMemoria.ts < NOTAS_MEMORIA_MS) {
    return notasEnMemoria.datos;
  }
  const raw = await redisCommand(['HGETALL', NOTAS_CLAVE]);
  const pares = [];
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i += 2) pares.push([raw[i], raw[i + 1]]);
  } else if (raw && typeof raw === 'object') {
    pares.push(...Object.entries(raw));
  }

  const notas = [];
  for (const [id, valor] of pares) {
    try {
      const { tema, texto, ts } = JSON.parse(valor);
      if (texto) notas.push({ id, tema: tema || '', texto, ts: ts || 0 });
    } catch {
      // Una nota ilegible no debe tumbar a las demás.
    }
  }
  notas.sort((a, b) => b.ts - a.ts);

  // El vacío también se recuerda: si no, un bot sin ninguna nota preguntaría a
  // Upstash en cada mensaje para que le dijeran otra vez que no hay ninguna.
  notasEnMemoria = { datos: notas, ts: Date.now() };
  return notas;
}

async function guardarNotaNegocio(tema, texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  const id = crypto.randomBytes(6).toString('hex');
  await redisCommand([
    'HSET',
    NOTAS_CLAVE,
    id,
    JSON.stringify({ tema: String(tema || '').trim(), texto: t, ts: Date.now() }),
  ]);
  olvidarNotasEnMemoria();
  return id;
}

async function borrarNotaNegocio(id) {
  if (!id) return;
  await redisCommand(['HDEL', NOTAS_CLAVE, String(id)]);
  olvidarNotasEnMemoria();
}

// ── Ficha del cliente ────────────────────────────────────────────────────────
// Lo que sabemos de quien escribe, para que el bot no trate a un cliente
// habitual como si fuera la primera vez. A propósito solo guarda DATOS DUROS:
// el nombre sale de un pedido ya verificado contra WooCommerce, los pedidos son
// los que él mismo ha consultado y los productos son lo que escribió. Nada de
// resúmenes generados por la IA — un error suyo se quedaría fijado en la ficha y
// contaminaría todas las conversaciones futuras con esa persona. Las notas las
// escribe el equipo a mano desde el panel.
const CLIENTE_MAX_PRODUCTOS = 8;
const CLIENTE_MAX_PEDIDOS = 5;

async function getFichaCliente(phone) {
  const raw = await redisCommand(['GET', `cliente:${phone}`]);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function actualizarFichaCliente(phone, cambios) {
  const actual = (await getFichaCliente(phone)) || { primerContacto: Date.now() };
  const ficha = { ...actual, ...cambios, ultimoContacto: Date.now() };
  await redisCommand(['SET', `cliente:${phone}`, JSON.stringify(ficha)]);
  return ficha;
}

// Se llama solo cuando el pedido ya se ha verificado como suyo (por teléfono o
// por nombre), así que el nombre/empresa vienen de WooCommerce, no del chat.
async function registrarPedidoVerificado(phone, order) {
  const ficha = (await getFichaCliente(phone)) || {};
  const pedidos = Array.isArray(ficha.pedidos) ? ficha.pedidos : [];
  const yaEsta = pedidos.some((p) => String(p.id) === String(order.id));
  const nuevos = yaEsta
    ? pedidos
    : [...pedidos, { id: order.id, fecha: order.date_created || null }].slice(-CLIENTE_MAX_PEDIDOS);

  const nombre = `${order?.billing?.first_name || ''} ${order?.billing?.last_name || ''}`.trim();
  await actualizarFichaCliente(phone, {
    pedidos: nuevos,
    ...(nombre ? { nombre } : {}),
    ...(order?.billing?.company ? { empresa: order.billing.company } : {}),
  });
}

// El nombre que el cliente tiene puesto en su WhatsApp. Meta lo manda en cada
// mensaje entrante y hasta ahora se tiraba.
//
// Es lo más parecido a la foto de perfil que se puede tener: la API de Meta NO
// da la foto de los clientes (solo la del propio negocio), pero el nombre sí, y
// es justo lo que hace falta para reconocer una conversación sin abrirla.
//
// Se guarda aparte de "nombre", que viene de un pedido verificado contra
// WooCommerce y es el bueno para facturar. Este se lo pone el cliente y puede
// ser cualquier cosa ("Andy 🌴"), así que no debe pisar al otro.
//
// Solo se escribe cuando cambia: llega en CADA mensaje y no tiene sentido
// reescribir la ficha entera cada vez.
async function guardarNombreWhatsapp(phone, nombre) {
  const limpio = (nombre || '').trim().slice(0, 60);
  if (!limpio) return;
  const ficha = await getFichaCliente(phone);
  if (ficha?.nombreWhatsapp === limpio) return;
  await actualizarFichaCliente(phone, { nombreWhatsapp: limpio });
}

async function registrarProductoPreguntado(phone, termino) {
  const limpio = (termino || '').trim().slice(0, 80);
  if (!limpio) return;
  const ficha = (await getFichaCliente(phone)) || {};
  const previos = Array.isArray(ficha.productos) ? ficha.productos : [];
  if (previos[previos.length - 1] === limpio) return; // no repetir el mismo seguido
  const productos = [...previos.filter((p) => p !== limpio), limpio].slice(-CLIENTE_MAX_PRODUCTOS);
  await actualizarFichaCliente(phone, { productos });
}

// El bot se presenta una sola vez a cada cliente; esta marca es la que evita
// que se repita. Va en la ficha (no en el historial) para que siga valiendo
// aunque se borre la conversación desde el panel.
async function marcarPresentado(phone) {
  await actualizarFichaCliente(phone, { presentado: true });
}

async function guardarNotasCliente(phone, notas) {
  await actualizarFichaCliente(phone, { notas: (notas || '').trim().slice(0, 500) });
}

// Reserva un id de mensaje entrante para procesarlo UNA sola vez. Devuelve true
// si nadie lo había cogido antes (hay que procesarlo) y false si ya estaba
// cogido (es un reenvío de Meta y hay que ignorarlo).
//
// Va aquí, en el almacén compartido, y no en memoria del proceso: Meta reintenta
// el envío si la función tarda en contestar, y ese reintento puede caer en otra
// instancia distinta de la función, que no comparte memoria con la primera — el
// cliente recibía entonces dos respuestas al mismo mensaje (visto en real). El
// "NX" hace que la reserva sea atómica: aunque las dos instancias entren a la
// vez, solo una recibe OK. El "EX" limpia la marca sola pasado un rato.
async function claimMessage(messageId, ttlSeconds = 600) {
  if (!isConfigured()) return true; // sin almacén compartido, decide el respaldo en memoria

  // Se usa un contador (INCR) y no un "SET ... NX": ese devuelve null tanto
  // cuando la reserva ya existía como cuando Redis no responde, y esos dos casos
  // exigen decisiones opuestas. INCR sí los distingue — devuelve 1 la primera
  // vez, 2 o más en los reenvíos, y null solo si hay un fallo real.
  const key = `msg:${messageId}`;
  const veces = await redisCommand(['INCR', key]);

  // Fallo de Redis: se procesa igualmente. Es peor dejar a un cliente sin
  // respuesta que arriesgar un duplicado ocasional.
  if (veces === null) return true;

  if (Number(veces) === 1) {
    await redisCommand(['EXPIRE', key, String(ttlSeconds)]);
    return true;
  }
  return false;
}

// UN CLIENTE, UNA CONVERSACIÓN A LA VEZ (16/11/2026).
//
// La gente escribe en dos globos: primero «Hola quería preguntarles por un
// pedido» y, un segundo después, el número. Meta manda cada globo en su propia
// petición, y Netlify las atiende en DOS instancias distintas a la vez. Cada
// una contestaba por su cuenta, sin saber de la otra. Visto en real esa
// madrugada (los tiempos salen de los registros de Netlify):
//
//   02:25:12,6  «Hola quería preguntarles por un pedido»   → tardó 19,0 s
//   02:25:13,9  «685025»                                   → tardó  8,5 s
//
// Así que al cliente le llegó primero la respuesta al SEGUNDO mensaje y nueve
// segundos después la del primero:
//
//   bot: «Ahora mismo no puedo comprobar tu pedido...»
//   bot: «¡Hola! Claro, ¿cuál es el número de pedido?»
//
// Un sinsentido: le pide el número que acababa de darle, y en ese orden. Y hay
// un daño peor que el desorden — el turno del número corrió ANTES de que el bot
// hubiera preguntado nada, así que no era la respuesta a ninguna pregunta y se
// perdió el hilo del pedido.
//
// El turno se toma y se suelta. Quien llega segundo espera a que el primero
// termine, y entonces trabaja con la conversación ya actualizada.
//
// TODO ESTO FALLA ABIERTO, a propósito: sin Upstash, si Redis no contesta, o si
// la espera se agota, se sigue adelante como hasta ahora. Dejar a un cliente
// sin respuesta es peor que contestarle a destiempo, que es lo que pasaba.
const TURNO_TTL_S = 30;          // si una instancia muere, el turno se libera solo
const TURNO_ESPERA_MS = 8000;    // lo que como mucho espera el que llega segundo
const TURNO_SONDEO_MS = 400;

async function tomarTurno(phone, { esperaMs = TURNO_ESPERA_MS } = {}) {
  if (!isConfigured()) return null;

  const key = `turno:${phone}`;
  const token = crypto.randomUUID();
  const hasta = Date.now() + esperaMs;

  for (;;) {
    const res = await redisCommand(['SET', key, token, 'NX', 'EX', String(TURNO_TTL_S)]);
    if (res === 'OK') return token;

    // «SET ... NX» devuelve null por DOS motivos opuestos: porque el turno ya
    // estaba cogido y porque Redis no ha contestado. Es la misma trampa que
    // documenta `claimMessage` unas líneas más arriba, y ahí se esquivó con un
    // contador. Aquí hace falta el token para no soltar el turno de otro, así
    // que se distingue preguntando por la clave: si se puede leer y hay algo,
    // el turno está cogido de verdad y toca esperar; si no, se sigue adelante.
    const quien = await redisCommand(['GET', key]);
    if (quien == null) return null; // null o undefined: no se bloquea a nadie

    if (Date.now() >= hasta) {
      // El turno de delante se está eternizando (una web lenta, un arranque en
      // frío). Se sigue igual: se vuelve al comportamiento de siempre.
      console.error(`El turno de ${phone} sigue ocupado tras ${esperaMs} ms; se contesta igualmente.`);
      return null;
    }
    await new Promise((r) => setTimeout(r, TURNO_SONDEO_MS));
  }
}

async function soltarTurno(phone, token) {
  if (!token) return;
  const key = `turno:${phone}`;
  // Solo se suelta el turno propio: si el nuestro ya había caducado y otro lo
  // tomó, borrarlo lo dejaría trabajando sin turno.
  const actual = await redisCommand(['GET', key]);
  if (actual === token) await redisCommand(['DEL', key]);
}

// Prueba de escritura + lectura contra Upstash, devolviendo el error real (código HTTP
// y cuerpo de la respuesta) tal cual lo manda Upstash, para poder mostrarlo en el panel
// sin tener que ir a mirar los logs de Netlify ni la consola de Upstash a mano.
async function diagnose() {
  if (!isConfigured()) {
    return { ok: false, stage: 'configuracion', detail: 'Faltan UPSTASH_REDIS_REST_URL o UPSTASH_REDIS_REST_TOKEN.' };
  }

  const testKey = 'ofipapel:diagnostico';
  const testValue = `ok-${Date.now()}`;

  let resp;
  try {
    resp = await fetch(REDIS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['SET', testKey, testValue]),
    });
  } catch (err) {
    return { ok: false, stage: 'escritura', detail: `No se pudo contactar con Upstash: ${err.message}` };
  }
  const writeText = await resp.text();
  if (!resp.ok) {
    return { ok: false, stage: 'escritura', detail: `HTTP ${resp.status}: ${writeText}` };
  }

  let readResp;
  try {
    readResp = await fetch(REDIS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(['GET', testKey]),
    });
  } catch (err) {
    return { ok: false, stage: 'lectura', detail: `No se pudo contactar con Upstash: ${err.message}` };
  }
  const readText = await readResp.text();
  if (!readResp.ok) {
    return { ok: false, stage: 'lectura', detail: `HTTP ${readResp.status}: ${readText}` };
  }

  let parsed;
  try {
    parsed = JSON.parse(readText);
  } catch {
    return { ok: false, stage: 'lectura', detail: `Respuesta inesperada de Upstash: ${readText}` };
  }
  if (parsed.result !== testValue) {
    return { ok: false, stage: 'lectura', detail: `Se guardó "${testValue}" pero se leyó "${parsed.result}".` };
  }

  return { ok: true };
}

module.exports = {
  isConfigured,
  accesoBloqueado,
  anotarFalloDeAcceso,
  limpiarFallosDeAcceso,
  loadConversation,
  loadListaConversaciones,
  appendMessages,
  appendCustomerMessage,
  appendBotReply,
  appendAgentMessage,
  listConversationPhones,
  listarFichasPorPrimerContacto,
  listarNotasDeClientes,
  registrarFalloDelBot,
  getUltimoFallo,
  borrarUltimoFallo,
  guardarAvisoPrueba,
  getAvisoPrueba,
  guardarFotoPendiente,
  tomarFotosPendientes,
  guardarFalloDeEnvio,
  getFalloDeEnvio,
  huellaDeMensaje,
  borrarMensaje,
  pauseBot,
  isBotPaused,
  resumeBot,
  contarTurnoDelBot,
  olvidarRitmo,
  RITMO_VENTANA_S,
  marcarReintentoAlDueno,
  fueUnReintentoAlDueno,
  marcarPlantillaAlDueno,
  fuePlantillaAlDueno,
  contarReintentoAlDueno,
  getPanelPassword,
  setPanelPassword,
  getPausaGlobal,
  pausarBotGlobal,
  reanudarBotGlobal,
  getAvisoPausa,
  marcarAvisoPausa,
  clearConversation,
  diagnose,
  markAsViewed,
  getLastViewed,
  marcarEntrega,
  getEstadoEntrega,
  claimMessage,
  tomarTurno,
  soltarTurno,
  getCachedSearch,
  setCachedSearch,
  getAliasesBusqueda,
  borrarAliasBusqueda,
  listarNotasNegocio,
  guardarNotaNegocio,
  borrarNotaNegocio,
  getFichaCliente,
  // Se quedó sin exportar al añadir el idioma del cliente (10/9/2026) y tumbó
  // el bot entero durante una semana: el webhook la llamaba en CADA mensaje,
  // saltaba un TypeError antes de contestar, y como el error se captura y se
  // devuelve 200, Meta lo daba por entregado. Ni respuesta al cliente, ni
  // registro en el panel, ni un solo aviso. Ver scripts/probar-arranque-real.js.
  actualizarFichaCliente,
  registrarPedidoVerificado,
  registrarProductoPreguntado,
  guardarNombreWhatsapp,
  marcarPresentado,
  guardarNotasCliente,
};
