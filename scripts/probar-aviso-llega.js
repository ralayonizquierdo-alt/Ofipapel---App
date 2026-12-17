// «¿ME VAN A LLEGAR LOS AVISOS AL WHATSAPP YA DE UNA?» (propietario, 4/12/2026).
//
//   node scripts/probar-aviso-llega.js
//
// La pregunta se ha dado por contestada tres veces —20/11, 26/11 y 4/12— y las
// tres veces siguió sin llegar. El patrón es siempre el mismo y es el de esta
// casa: ACEPTADO NO ES ENTREGADO. Meta devuelve 200 cuando admite el mensaje,
// Resend también, y desde dentro eso se ve exactamente igual que un aviso que
// ha sonado en el teléfono.
//
// Y había un silencio más abajo todavía: `notifyOwner`, el aviso por CORREO,
// que es el que un comentario del propio código llamaba «el que hay que
// considerar fiable». Sin RESEND_API_KEY o sin OWNER_EMAIL se volvía SIN HACER
// NADA Y SIN APUNTAR NADA, y un error de Resend acababa en unos logs que nadie
// mira. O sea que el segundo camino podía no existir y nadie se enteraría.
//
// Lo que se mide aquí es el EFECTO, con su otra mitad en cada caso:
//
//   · El enlace de prueba manda el aviso DE VERDAD al dueño, y a nadie más.
//   · «Aceptado» NO se puede leer como «entregado»: solo cuenta la marca de
//     entrega que mande Meta después, y solo si es posterior a la prueba.
//   · Un aviso que no sale QUEDA APUNTADO, venga de WhatsApp o del correo.
//   · Y abrir el enlace sin pedirlo no le hace sonar el teléfono a nadie.
const path = require('path');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
const DUENO = '34600999888';

let fallos = 0;
let enviados = [];
let plantillas = [];
let apuntados = [];
let guardado = null;
// Lo que contesta Meta a cada envío, y lo que contesta Resend.
let plantillaFalla = null;
let libreFalla = null;
let resendResponde = { ok: true, status: 200 };
// La marca de entrega que haya mandado Meta por el webhook. EN MILISEGUNDOS,
// que es como la guarda `marcarEntrega`: Meta la manda en segundos y el webhook
// la multiplica antes de guardarla. La primera versión de esta batería la puso
// en segundos, igual que el endpoint, y por eso le dio el visto bueno a un
// falso positivo (ver `comoFueLaUltima`). Una prueba escrita con la misma
// suposición equivocada que el código no comprueba nada.
let entregadoEn = 0;
// Desde el 15/12/2026 el enlace exige la sesión del panel.
let conSesion = true;

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === '@netlify/blobs') {
    return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  }
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (to, m) => {
        enviados.push({ to, m });
        return libreFalla ? { ok: false, error: libreFalla } : { ok: true };
      },
      sendWhatsappTemplate: async (to, nombre, vars, idioma) => {
        plantillas.push({ to, nombre, vars, idioma });
        return plantillaFalla ? { ok: false, error: plantillaFalla } : { ok: true };
      },
      uploadWhatsappMedia: async () => ({}), sendWhatsappMedia: async () => ({}),
    };
  }
  if (p === './conversations') {
    return { checkAuth: async () => conSesion };
  }
  const m = orig.apply(this, arguments);
  if (p === './conversation-store') {
    return {
      ...m,
      isConfigured: () => true,
      registrarFalloDelBot: async (texto, tel) => { apuntados.push({ texto, tel }); },
      guardarAvisoPrueba: async (datos) => { guardado = { cuando: Date.now(), ...datos }; },
      getAvisoPrueba: async () => guardado,
      getEstadoEntrega: async () => ({ entregado: entregadoEn, leido: 0 }),
    };
  }
  return m;
};
const prueba = require(path.join(RAIZ, 'netlify/functions/whatsapp-aviso-prueba.js'));
const core = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-core.js'));
Module.prototype.require = orig;

global.fetch = async () => ({
  ok: resendResponde.ok,
  status: resendResponde.status,
  json: async () => ({}),
  text: async () => resendResponde.cuerpo || '{}',
});

const abrir = async (params) => {
  const r = await prueba.handler({ httpMethod: 'GET', queryStringParameters: params || {} });
  return JSON.parse(r.body);
};

const limpiar = () => {
  enviados = []; plantillas = []; apuntados = []; guardado = null;
  plantillaFalla = null; libreFalla = null; resendResponde = { ok: true, status: 200 };
  entregadoEn = 0;
  process.env.OWNER_WHATSAPP_NUMBER = DUENO;
  process.env.OWNER_ALERT_TEMPLATE = 'aviso_escalado';
  process.env.OWNER_ALERT_TEMPLATE_LANG = 'es_ES';
  process.env.RESEND_API_KEY = 'k';
  process.env.OWNER_EMAIL = 'dueno@ejemplo.com';
};

const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `  — ${extra}`}`);
  if (!cond) fallos += 1;
};

(async () => {
  console.log('\n=== Sin sesión del panel no se manda ni se enseña nada\n');
  limpiar();
  conSesion = false;
  const sin = await prueba.handler({ httpMethod: 'GET', queryStringParameters: { enviar: 'si' } });
  ok(sin.statusCode === 401, 'sin sesión contesta 401', String(sin.statusCode));
  ok(enviados.length === 0 && plantillas.length === 0, 'sin sesión no se manda nada');
  ok(!/configurado|OWNER|plantilla/i.test(sin.body), 'sin sesión no enseña la configuración', sin.body);
  conSesion = { bloqueado: 600 };
  const bloq = await prueba.handler({ httpMethod: 'GET', queryStringParameters: {} });
  ok(bloq.statusCode === 429, 'con la IP bloqueada contesta 429', String(bloq.statusCode));
  conSesion = true;

  console.log('\n=== Abrir el enlace a secas no le hace sonar el teléfono a nadie\n');
  limpiar();
  const info = await abrir({});
  ok(enviados.length === 0 && plantillas.length === 0,
    'no se manda nada sin pedirlo', JSON.stringify({ enviados, plantillas }));
  ok(info.configurado?.whatsapp?.llega_fuera_de_24h === true,
    'y dice que con plantilla el aviso llega fuera de la ventana de 24 h');
  ok(info.ultima_prueba?.hubo === false, 'sin pruebas previas, lo dice');

  console.log('\n=== Con ?enviar=si el aviso sale de verdad\n');
  limpiar();
  const r = await abrir({ enviar: 'si' });
  ok(r.enviado === true, 'se manda', JSON.stringify(r));
  ok(plantillas.length === 1 && plantillas[0].nombre === 'aviso_escalado',
    'por la plantilla que está configurada', JSON.stringify(plantillas));
  ok(plantillas[0]?.idioma === 'es_ES',
    'con es_ES, que para Meta es una plantilla DISTINTA de «es»', plantillas[0]?.idioma);
  ok(enviados.length === 1, 'y también se prueba el texto libre, que es el respaldo');
  ok([...plantillas, ...enviados].every((e) => e.to === DUENO),
    'y TODO va al número del dueño: esto no puede escribirle a nadie más',
    JSON.stringify([...plantillas, ...enviados].map((e) => e.to)));

  // LO QUE IMPORTA DE TODO ESTO.
  ok(/ACEPT/.test(r.whatsapp?.plantilla || ''),
    'el 200 de Meta se llama «aceptó», nunca «entregado»', r.whatsapp?.plantilla);

  console.log('\n=== Y «aceptado» no se puede leer como «entregado»\n');
  // La prueba acaba de mandarse y Meta no ha mandado ninguna marca de entrega.
  let estado = (await abrir({})).ultima_prueba;
  ok(estado.hubo === true, 'la prueba queda guardada');
  ok(estado.entregado_por_meta === false,
    'sin marca de entrega, NO se da por entregado', JSON.stringify(estado));

  // Ahora llega la marca de Meta, posterior a la prueba (en ms, como se guarda).
  entregadoEn = Date.now() + 1000;
  estado = (await abrir({})).ultima_prueba;
  ok(estado.entregado_por_meta === true,
    'con la marca posterior a la prueba, SÍ: eso es que te sonó el teléfono',
    JSON.stringify(estado));
  // Y la fecha tiene que ser una fecha de verdad. Es lo que delató el falso
  // positivo: la marca salía con el año 58895 porque se multiplicaba por mil
  // algo que ya estaba en milisegundos.
  ok(new Date(estado.marca_de_entrega).getUTCFullYear() === new Date().getUTCFullYear(),
    'y la marca es de este año, no del 58895', estado.marca_de_entrega);

  // Y una marca VIEJA no vale: es la entrega de otro mensaje de hace días, que
  // es exactamente lo que confundió el diagnóstico del 26/11.
  entregadoEn = Date.now() - 7 * 24 * 3600 * 1000;
  estado = (await abrir({})).ultima_prueba;
  ok(estado.entregado_por_meta === false,
    'y una entrega de hace días no cuenta como la de esta prueba',
    JSON.stringify(estado));

  // LA MITAD QUE FALTABA: si un día alguien cambia `marcarEntrega` y vuelve a
  // guardar los segundos que manda Meta, esto no puede volver a mentir.
  entregadoEn = Math.floor((Date.now() + 1000) / 1000);
  estado = (await abrir({})).ultima_prueba;
  ok(estado.entregado_por_meta === true,
    'una marca guardada en segundos se entiende igual', JSON.stringify(estado));
  entregadoEn = Math.floor((Date.now() - 7 * 24 * 3600 * 1000) / 1000);
  estado = (await abrir({})).ultima_prueba;
  ok(estado.entregado_por_meta === false,
    'y en segundos una vieja sigue sin contar', JSON.stringify(estado));

  console.log('\n=== Una prueba cada diez minutos, no más\n');
  limpiar();
  await abrir({ enviar: 'si' });
  const antes = plantillas.length + enviados.length;
  const segunda = await abrir({ enviar: 'si' });
  ok(segunda.enviado === false, 'la segunda seguida no se manda', JSON.stringify(segunda));
  ok(plantillas.length + enviados.length === antes,
    'y no sale ni un mensaje más: insistir alarga el corte de Meta');

  console.log('\n=== Si la plantilla falla, se dice con el motivo de Meta\n');
  limpiar();
  plantillaFalla = '{"error":{"message":"(#131042) Business eligibility payment issue","code":131042}}';
  const malo = await abrir({ enviar: 'si' });
  ok(/131042/.test(malo.whatsapp?.plantilla || ''),
    'con su código, no un «error desconocido»', malo.whatsapp?.plantilla);
  ok(apuntados.some((a) => /131042/.test(a.texto) && /prueba/i.test(a.texto)),
    'y queda en rojo en el panel, marcado como prueba',
    JSON.stringify(apuntados.map((a) => a.texto.slice(0, 90))));

  console.log('\n=== Sin plantilla configurada se dice lo que eso significa\n');
  limpiar();
  delete process.env.OWNER_ALERT_TEMPLATE;
  const sinPlantilla = await abrir({ enviar: 'si' });
  ok(plantillas.length === 0, 'no se intenta ninguna plantilla');
  ok(/24 h/.test(sinPlantilla.whatsapp?.plantilla || ''),
    'y se avisa de que entonces solo llega dentro de la ventana de 24 h',
    sinPlantilla.whatsapp?.plantilla);

  // ———————————————————————————————————————————————————————————————
  // EL SEGUNDO CAMINO, QUE ES EL QUE NADIE HABÍA COMPROBADO NUNCA.
  console.log('\n=== El aviso por CORREO ya no falla en silencio\n');
  limpiar();
  delete process.env.RESEND_API_KEY;
  await core.notifyOwner({ channel: 'Meta', from: '34611222333', customerMessage: 'hola', botReply: 'hola' });
  ok(apuntados.length === 1,
    'sin RESEND_API_KEY se APUNTA, no se vuelve en silencio', JSON.stringify(apuntados));
  ok(/RESEND_API_KEY/.test(apuntados[0]?.texto || ''),
    'diciendo exactamente qué falta', apuntados[0]?.texto);

  limpiar();
  delete process.env.OWNER_EMAIL;
  await core.notifyOwner({ channel: 'Meta', from: '34611222333', customerMessage: 'hola', botReply: 'hola' });
  ok(/OWNER_EMAIL/.test(apuntados[0]?.texto || ''),
    'y lo mismo si lo que falta es a quién mandarlo', apuntados[0]?.texto);

  limpiar();
  resendResponde = { ok: false, status: 403, cuerpo: '{"message":"You can only send testing emails to your own address"}' };
  await core.notifyOwner({ channel: 'Meta', from: '34611222333', customerMessage: 'hola', botReply: 'hola' });
  ok(apuntados.length === 1, 'un error de Resend también se apunta', JSON.stringify(apuntados));
  ok(/403/.test(apuntados[0]?.texto || ''),
    'con lo que contestó, que es el caso real del remitente de pruebas',
    apuntados[0]?.texto);

  console.log('\n--- y un correo que sale bien no apunta nada\n');
  limpiar();
  await core.notifyOwner({ channel: 'Meta', from: '34611222333', customerMessage: 'hola', botReply: 'hola' });
  ok(apuntados.length === 0,
    'el rojo del panel solo sirve si significa algo', JSON.stringify(apuntados));

  console.log('\n=== Y sin número del dueño se dice, no se finge\n');
  limpiar();
  delete process.env.OWNER_WHATSAPP_NUMBER;
  const sinDueno = await abrir({ enviar: 'si' });
  ok(sinDueno.enviado === false && /OWNER_WHATSAPP_NUMBER/.test(sinDueno.por_que || ''),
    'lo dice con nombre y apellidos', JSON.stringify(sinDueno));
  ok(enviados.length === 0 && plantillas.length === 0, 'y no manda nada a ninguna parte');

  console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
