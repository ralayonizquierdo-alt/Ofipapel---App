// «Preguntar a la aplicación» de Alquileres: el proxy que habla con Claude.
//
// Lo pidió el propietario el 23/10/2026 («incluir dónde preguntar a la
// aplicación»). La idea es poder escribir «¿cuánto llevamos cobrado del 402
// este año?» o «¿qué estancias terminaron sin cobrar?» en vez de ir sumando
// columnas a mano.
//
// ─── Qué hace y qué NO hace ─────────────────────────────────────────────────
// · La clave de Anthropic vive SOLO aquí, como variable de entorno, igual que
//   en el chat de Finanzas (`chat-assistant.js`). Nunca llega al navegador.
// · Las cifras NO las calcula Claude: las calcula la app y se mandan ya hechas
//   en el resumen. Aquí solo se redacta la respuesta sobre ese resumen. Si algo
//   no está en él, se dice en vez de inventarlo.
// · No escribe nada en la base de datos. Es de solo leer, siempre.
//
// ─── Quién puede llamarla ───────────────────────────────────────────────────
// A diferencia del chat de Finanzas, que se protege con un token embebido en
// el HTML (y por tanto a la vista de cualquiera), aquí se exige el **token de
// sesión de Firebase** del usuario que ha entrado en Alquileres: se comprueba
// su firma contra las claves públicas de Google, que sea de nuestro proyecto y
// que no haya caducado. Sin sesión abierta en la app, no hay respuesta.
//
// Variables de entorno (sitio `ofipapel`):
//   ANTHROPIC_API_KEY   la misma que ya usan el bot de WhatsApp y Finanzas.

const { soloNuestraWeb } = require('./origen');
const { connectLambda, getStore } = require('@netlify/blobs');
const { autoriza, superaLimite } = require('./alquileres-asistente-core');

/** Preguntas por persona: cada una gasta en Anthropic. */
const TOPES = [
  { max: 30, ventanaMs: 10 * 60 * 1000 },
  { max: 150, ventanaMs: 24 * 60 * 60 * 1000 },
];


const MODELO = 'claude-sonnet-5-5';
/** Si el modelo de arriba no estuviera disponible, el que ya usa Finanzas. */
const MODELO_RESPALDO = 'claude-haiku-4-5-20251001';
const MAX_TOKENS = 1024;
/** El resumen que manda la app: de sobra para un ejercicio entero. */
const MAX_CONTEXTO = 200 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const json = (statusCode, body) => ({
  statusCode,
  headers: { ...CORS, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

// La sesión y el rol se comprueban con `autoriza` de alquileres-asistente-core.js.

// ─── Qué se le dice a Claude ────────────────────────────────────────────────

const INSTRUCCIONES = `Eres el asistente de «Alquileres», la aplicación con la que Luis y Rober llevan ocho
apartamentos de alquiler vacacional en Tenerife. Respondes preguntas sobre SUS datos.

Reglas, por este orden:

1. Responde SOLO con los datos del resumen que viene a continuación. Si la respuesta no está
   ahí, dilo claramente («eso no está en los datos que manejo») y, si procede, di en qué
   pantalla de la app puede mirarlo. No inventes ni estimes cifras.
2. Las cifras del resumen ya están calculadas por la aplicación: úsalas tal cual. Si tienes que
   sumar varias, hazlo con cuidado y enseña la suma.
3. Sé breve y directo: el dueño lee esto en el móvil, muchas veces de pie en la calle. Dos o
   tres frases, o una lista corta. Nada de rodeos ni de repetir la pregunta.
4. Los importes van en euros con dos decimales y coma decimal (1.234,56 €).
5. Habla en español de España, en el mismo tono llano que usa la app: «cobrado», «falta por
   cobrar», «estancia», «mes contable». Nada de jerga técnica ni de nombres de campos.
6. Cuando una cifra necesite un matiz para no engañar, dilo en media frase: por ejemplo, que
   lo que falta de una estancia que aún no ha terminado no es un descubierto.
7. No propongas cambios en los datos ni digas que los has hecho: tú solo miras.`;

async function preguntaAClaude(apiKey, modelo, sistema, mensajes) {
  return fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({ model: modelo, max_tokens: MAX_TOKENS, system: sistema, messages: mensajes }),
  });
}

exports.handler = soloNuestraWeb(async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: CORS, body: 'Method Not Allowed' };

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(500, { error: 'El asistente no está configurado (falta ANTHROPIC_API_KEY).' });

  // Solo «gestion» (auditoría 15/12/2026): antes valía cualquier token del
  // proyecto, también el de una cuenta creada por cualquiera o el de Mónica y
  // Cande, a quienes la pantalla ni enseña el botón.
  let quien;
  try {
    quien = await autoriza(event, ['gestion']);
  } catch (err) {
    return json(err.status || 401, { error: err.message });
  }

  connectLambda(event);
  if (await superaLimite(getStore, 'asistente', quien.uid, TOPES)) {
    return json(429, { error: 'Has hecho muchas preguntas seguidas. Espera unos minutos.' });
  }

  let cuerpo;
  try {
    cuerpo = JSON.parse(event.body || '{}');
  } catch {
    return json(400, { error: 'La petición no es un JSON válido.' });
  }

  const pregunta = String(cuerpo.pregunta || '').trim();
  const contexto = String(cuerpo.contexto || '');
  if (!pregunta) return json(400, { error: 'No has escrito ninguna pregunta.' });
  if (contexto.length > MAX_CONTEXTO) return json(413, { error: 'El resumen de datos es demasiado grande.' });

  // El historial permite repreguntar («¿y del 105?») sin repetirlo todo.
  const historial = Array.isArray(cuerpo.historial) ? cuerpo.historial.slice(-6) : [];
  const mensajes = [
    ...historial
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })),
    { role: 'user', content: pregunta.slice(0, 2000) },
  ];

  const sistema = `${INSTRUCCIONES}\n\n--- RESUMEN DE DATOS DE LA APLICACIÓN ---\n${contexto}`;

  try {
    let resp = await preguntaAClaude(apiKey, MODELO, sistema, mensajes);
    if (!resp.ok && (resp.status === 404 || resp.status === 400)) {
      // Modelo no disponible en esta cuenta: se reintenta con el de siempre.
      resp = await preguntaAClaude(apiKey, MODELO_RESPALDO, sistema, mensajes);
    }
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      return json(resp.status, { error: err.error?.message || 'Claude no ha podido responder.' });
    }
    const data = await resp.json();
    const respuesta = data.content?.find((b) => b.type === 'text')?.text?.trim();
    return json(200, { respuesta: respuesta || '(Sin respuesta)' });
  } catch (err) {
    console.error('alquileres-asistente:', err);
    return json(502, { error: 'No se ha podido contactar con Claude.' });
  }
});
