// «¿ME VAN A LLEGAR LOS AVISOS AL WHATSAPP YA DE UNA?» (propietario, 4/12/2026).
//
//   GET /.netlify/functions/whatsapp-aviso-prueba            → qué hay configurado y cómo fue la última prueba
//   GET /.netlify/functions/whatsapp-aviso-prueba?enviar=si   → manda el aviso AHORA y dice qué contestó cada parte
//
// Por qué existe: la pregunta se ha contestado tres veces mirando el código y
// tres veces ha salido mal, porque el código no es donde falla. Falla en lo que
// Meta y Resend ACEPTAN y luego descartan, que es justo lo que desde dentro se
// ve igual que un envío bueno. Así que esto no razona: manda el aviso de verdad
// por los dos caminos y repite literalmente lo que contesta cada uno.
//
// Y la entrega no la dice el envío (es el error de esta casa: ACEPTADO NO ES
// ENTREGADO): se guarda la hora de la prueba y, al volver a abrir el enlace un
// minuto después, se compara con la marca de entrega que haya mandado Meta por
// el webhook. Si es posterior, el aviso llegó al teléfono. Eso ya no es una
// opinión mía.
//
// PRECAUCIONES, porque esto manda mensajes y está abierto:
//   · Solo escribe a OWNER_WHATSAPP_NUMBER. No se le puede mandar nada a nadie más.
//   · Hace falta `?enviar=si`. Sin él solo informa — un buscador o un vigilante
//     que abra la URL a secas no le hace sonar el teléfono a nadie.
//   · Una prueba cada 10 minutos como mucho. Insistir contra un número que Meta
//     ha cortado alarga el corte (ver el 131056 del 2 y 4 de diciembre).

const conversationStore = require('./conversation-store');
const { checkAuth } = require('./conversations');
const { sendWhatsappMessage, sendWhatsappTemplate } = require('./whatsapp-send');
const { notifyOwner } = require('./whatsapp-agent-core');

const ESPERA_ENTRE_PRUEBAS_MS = 10 * 60 * 1000;

// EL NÚMERO, PARA PODER MIRARLO (30/12/2026).
//
// Aquí solo se decía `true`: que la variable está puesta. Pero un número bien
// puesto y MAL ESCRITO se ve igual desde dentro —Meta acepta el mensaje y no
// lo entrega nunca—, y es la causa más tonta y más frecuente de que un aviso
// no llegue. Después de un mes de arreglos del código sin que el teléfono
// sonara, eso no se había comprobado ni una vez.
//
// Se enseña enmascarado: hace falta que el dueño reconozca su móvil de un
// vistazo, no publicar el número. Si lo que sale no se parece al suyo, o le
// sobra un «+», un espacio o el país, ahí está el fallo.
function numeroALaVista(numero) {
  const n = String(numero || '').trim();
  if (!n) return null;
  const visible = n.length <= 4 ? n : `${n.slice(0, 2)}${'·'.repeat(Math.max(0, n.length - 5))}${n.slice(-3)}`;
  const pegas = [];
  if (/[^0-9]/.test(n)) pegas.push('tiene algo que no es un número (un «+», un espacio o un guion): Meta lo quiere solo en cifras');
  if (/^0/.test(n)) pegas.push('empieza por 0');
  if (n.replace(/[^0-9]/g, '').length < 9) pegas.push('parece corto para llevar el prefijo del país');
  if (/^[67]\d{8}$/.test(n)) pegas.push('parece un móvil español SIN el 34 delante');
  return { numero: visible, cifras: n.length, pegas: pegas.length ? pegas : ['ninguna pega a la vista'] };
}

function configuracion() {
  const plantilla = process.env.OWNER_ALERT_TEMPLATE;
  return {
    whatsapp: {
      numero_del_dueno: numeroALaVista(process.env.OWNER_WHATSAPP_NUMBER),
      plantilla: plantilla || null,
      idioma_plantilla: process.env.OWNER_ALERT_TEMPLATE_LANG || 'es_ES',
      // Sin plantilla, un aviso solo llega si el dueño le ha escrito al bot en
      // las últimas 24 h — y un escalado salta precisamente cuando no lo está
      // haciendo. O sea: casi nunca.
      llega_fuera_de_24h: Boolean(plantilla),
    },
    correo: {
      resend: Boolean(process.env.RESEND_API_KEY),
      destinatario: Boolean(process.env.OWNER_EMAIL),
      remitente: 'onboarding@resend.dev (el de pruebas de Resend: solo entrega en el correo con el que se abrió la cuenta)',
    },
  };
}

// Lo que diría un aviso de escalado real, con un cliente de pinta evidente.
const TELEFONO_DE_PRUEBA = '000000000';
const MENSAJE_DE_PRUEBA = 'PRUEBA del aviso de escalado (no es un cliente real)';

async function comoFueLaUltima(prueba) {
  if (!prueba) return { hubo: false };
  const owner = process.env.OWNER_WHATSAPP_NUMBER;
  let entregado = 0;
  let leido = 0;
  if (owner && conversationStore.isConfigured()) {
    const estado = await conversationStore.getEstadoEntrega(owner);
    entregado = Number(estado?.entregado) || 0;
    leido = Number(estado?.leido) || 0;
  }
  // CUIDADO CON LA UNIDAD, QUE AQUÍ YA SE EQUIVOCÓ UNA VEZ (4/12/2026).
  //
  // Meta manda sus acuses en SEGUNDOS, pero el webhook los pasa a
  // milisegundos antes de guardarlos (`marcarEntrega`), que es como trabaja el
  // resto del sistema. La primera versión de esto comparaba la marca guardada
  // (ms) con la hora de la prueba dividida entre mil (s): un número mil veces
  // mayor siempre es mayor, así que `entregado_por_meta` salía `true` pasara lo
  // que pasara. Un falso positivo — exactamente el fallo que este endpoint
  // existe para no cometer. Se vio porque `marca_de_entrega` daba el año 58895.
  //
  // Se normaliza en vez de confiar: por debajo de 1e11 es una fecha en
  // segundos (año 1973 en ms, imposible aquí), así que se multiplica.
  const aMs = (v) => (v > 0 && v < 1e11 ? v * 1000 : v);
  const entregadoMs = aMs(entregado);
  const leidoMs = aMs(leido);
  const desde = Number(prueba.cuando || 0);
  return {
    hubo: true,
    cuando: new Date(desde).toISOString(),
    whatsapp_dijo: prueba.whatsapp || null,
    correo_dijo: prueba.correo || null,
    // Esto es lo único que prueba que te llegó al teléfono.
    entregado_por_meta: entregadoMs > 0 && entregadoMs >= desde,
    leido_por_ti: leidoMs > 0 && leidoMs >= desde,
    marca_de_entrega: entregadoMs ? new Date(entregadoMs).toISOString() : null,
  };
}

async function mandarElAviso() {
  const owner = process.env.OWNER_WHATSAPP_NUMBER;
  const resultado = {};

  const plantilla = process.env.OWNER_ALERT_TEMPLATE;
  if (plantilla) {
    const r = await sendWhatsappTemplate(
      owner,
      plantilla,
      [TELEFONO_DE_PRUEBA, MENSAJE_DE_PRUEBA],
      process.env.OWNER_ALERT_TEMPLATE_LANG || 'es_ES'
    );
    resultado.plantilla = r.ok
      ? 'Meta la ACEPTÓ (que no es lo mismo que entregarla: mira entregado_por_meta al volver a abrir esto)'
      : `falló: ${String(r.error || 'sin detalle').slice(0, 300)}`;
  } else {
    resultado.plantilla = 'no hay OWNER_ALERT_TEMPLATE configurada, así que no se puede avisar fuera de la ventana de 24 h';
  }

  // El texto libre se prueba SIEMPRE, aunque la plantilla haya salido bien: es
  // el camino de respaldo y hay que saber si también está disponible.
  const libre = await sendWhatsappMessage(
    owner,
    `🔔 *Ofipapel Bot* — ${MENSAJE_DE_PRUEBA}.\n\nSi lees esto, el aviso en texto libre te llega.`
  );
  resultado.texto_libre = libre?.ok
    ? 'Meta lo ACEPTÓ'
    : `falló: ${String(libre?.error || 'sin detalle').slice(0, 300)}`;

  return resultado;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'Método no permitido' };

  // Solo con la sesión del panel (auditoría 15/12/2026). Antes estaba abierto:
  // cualquiera con la dirección podía hacer sonar el teléfono del dueño, gastar
  // en Meta y Resend y leer qué hay configurado. Se entra igual que al panel:
  // con el panel abierto en el mismo navegador (cookie) o con su contraseña.
  const acceso = await checkAuth(event);
  if (acceso !== true) {
    return {
      statusCode: acceso && acceso.bloqueado ? 429 : 401,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(acceso && acceso.bloqueado ? { 'Retry-After': String(acceso.bloqueado) } : { 'WWW-Authenticate': 'Basic realm="Panel del bot"' }),
      },
      body: 'Entra antes en el panel del bot en este navegador.',
    };
  }

  const respuesta = (datos) => ({
    statusCode: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(datos, null, 2),
  });

  const config = configuracion();
  const previa = conversationStore.isConfigured() ? await conversationStore.getAvisoPrueba() : null;
  const quiereEnviar = String(event.queryStringParameters?.enviar || '').toLowerCase() === 'si';

  if (!quiereEnviar) {
    return respuesta({
      que_es: 'Añade ?enviar=si a esta dirección para que el bot te mande el aviso de escalado ahora mismo.',
      configurado: config,
      ultima_prueba: await comoFueLaUltima(previa),
    });
  }

  if (!process.env.OWNER_WHATSAPP_NUMBER) {
    return respuesta({
      enviado: false,
      por_que: 'Falta OWNER_WHATSAPP_NUMBER en este sitio: no hay a quién avisar.',
      configurado: config,
    });
  }

  const faltan = Number(previa?.cuando || 0) + ESPERA_ENTRE_PRUEBAS_MS - Date.now();
  if (faltan > 0) {
    return respuesta({
      enviado: false,
      por_que: `Ya se mandó una prueba hace poco. Espera ${Math.ceil(faltan / 60000)} min:`
        + ' insistir contra un número que Meta ha cortado alarga el corte.',
      ultima_prueba: await comoFueLaUltima(previa),
    });
  }

  const whatsapp = await mandarElAviso();
  await notifyOwner({
    channel: 'prueba',
    from: TELEFONO_DE_PRUEBA,
    customerMessage: MENSAJE_DE_PRUEBA,
    botReply: '(prueba del aviso al dueño)',
  });
  const correo = config.correo.resend && config.correo.destinatario
    ? 'se mandó a Resend (si no llega, mira el panel de Resend: con su remitente de pruebas solo entrega en el correo de la cuenta)'
    : `no se pudo: falta ${!config.correo.resend ? 'RESEND_API_KEY' : 'OWNER_EMAIL'}`;

  await conversationStore.guardarAvisoPrueba({ whatsapp, correo });

  // Un fallo de la prueba es un fallo de verdad: que salga en rojo en el panel
  // como cualquier otro, marcado como prueba para no confundirlo con un cliente.
  const falló = Object.values(whatsapp).some((v) => String(v).startsWith('falló'));
  if (falló) {
    try {
      await conversationStore.registrarFalloDelBot(
        `(prueba) El aviso al dueño no salió: plantilla → ${whatsapp.plantilla} · texto libre → ${whatsapp.texto_libre}`
      );
    } catch { /* Apuntar el fallo no puede provocar otro. */ }
  }

  return respuesta({
    enviado: true,
    whatsapp,
    correo,
    ahora: 'Mira el teléfono. Vuelve a abrir esta dirección SIN ?enviar=si en un minuto:'
      + ' «entregado_por_meta» dice si Meta lo entregó de verdad, que es lo único que cuenta.',
    configurado: config,
  });
};
