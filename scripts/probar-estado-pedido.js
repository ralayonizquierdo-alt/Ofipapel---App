// EL ESTADO REAL DEL PEDIDO (GeminisWin) — cuentas, plazos y seguridad.
//
//   node scripts/probar-estado-pedido.js
//
// Dos mitades:
//
//   1. Las cuentas: días laborables, la hora de corte de las 13:00 y la
//      caducidad del dato. Son de calendario, se equivocan en silencio y se
//      notan tarde — un cliente al que le prometes el lunes algo que llega el
//      martes no te escribe para corregirte, se enfada.
//
//   2. El recorrido entero por el webhook de verdad, que es donde está lo que
//      no puede fallar NUNCA: que no se consulte el estado de nadie sin haber
//      confirmado antes, contra WooCommerce, que el pedido es suyo.
const assert = require('assert');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
const gestion = require(path.join(RAIZ, 'netlify/functions/gestion-pedidos.js'));

let fallos = 0;
const comprobar = (etiqueta, fn) => {
  try {
    fn();
    console.log(`OK   ${etiqueta}`);
  } catch (err) {
    fallos += 1;
    console.log(`MAL  ${etiqueta}\n     ${err.message.split('\n')[0]}`);
  }
};

// Fechas de referencia, en hora de Canarias (que es UTC en invierno).
// 2026-10-19 es LUNES, así que la semana va lunes 19 … viernes 23, sábado 24.
const LUNES = '2026-10-19';
const VIERNES = '2026-10-23';
const SABADO = '2026-10-24';
const DOMINGO = '2026-10-25';

// OJO CON EL CAMBIO DE HORA. En octubre Canarias va en horario de verano
// (UTC+1), así que escribir las horas en UTC las corre sesenta minutos y la
// hora de corte de las 13:00 deja de caer donde uno cree. Aquí se escriben en
// HORA LOCAL de Canarias, que es la que importa: la de la tienda.
const aLas = (dia, hhmm) => new Date(`${dia}T${hhmm}:00+01:00`);   // verano
const aLasInvierno = (dia, hhmm) => new Date(`${dia}T${hhmm}:00Z`); // invierno: Canarias = UTC

console.log('=== Días laborables\n');

comprobar('de lunes a viernes son laborables; el fin de semana no', () => {
  assert.strictEqual(gestion.esLaborable(LUNES), true);
  assert.strictEqual(gestion.esLaborable(VIERNES), true);
  assert.strictEqual(gestion.esLaborable(SABADO), false);
  assert.strictEqual(gestion.esLaborable(DOMINGO), false);
});

comprobar('el siguiente laborable del viernes es el lunes', () => {
  assert.strictEqual(gestion.siguienteLaborable(VIERNES), '2026-10-26');
  assert.strictEqual(gestion.siguienteLaborable(SABADO), '2026-10-26');
  assert.strictEqual(gestion.siguienteLaborable(LUNES), '2026-10-20');
});

comprobar('el laborable anterior al lunes es el viernes', () => {
  assert.strictEqual(gestion.laborableAnterior(LUNES), '2026-10-16');
  assert.strictEqual(gestion.laborableAnterior(SABADO), VIERNES);
  assert.strictEqual(gestion.laborableAnterior('2026-10-21'), '2026-10-20');
});

console.log('\n=== La hora de corte de las 13:00\n');

// "Pedido que llega un día laborable antes de las 13:00 → se factura ese mismo
// día. Después de las 13:00, o en fin de semana → el siguiente día laborable."
comprobar('martes a las 10:00 → se factura ese martes', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas('2026-10-20', '10:00')), '2026-10-20');
});

comprobar('martes a las 14:00 → se factura el miércoles', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas('2026-10-20', '14:00')), '2026-10-21');
});

// El caso que te dejaba en evidencia el fin de semana.
comprobar('viernes a las 12:00 → se factura el viernes (entrega el lunes)', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas(VIERNES, '12:00')), VIERNES);
});

comprobar('viernes a las 14:00 → se factura el LUNES (entrega el martes)', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas(VIERNES, '14:00')), '2026-10-26');
});

comprobar('sábado y domingo → se facturan el lunes', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas(SABADO, '11:00')), '2026-10-26');
  assert.strictEqual(gestion.diaDeFacturacion(aLas(DOMINGO, '20:00')), '2026-10-26');
});

// Las 13:00 clavadas son "después": el corte es antes DE las 13:00.
comprobar('a las 13:00 en punto ya es tarde', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLas('2026-10-20', '13:00')), '2026-10-21');
  assert.strictEqual(gestion.diaDeFacturacion(aLas('2026-10-20', '12:59')), '2026-10-20');
});

// EL CAMBIO DE HORA. Esto se cuenta en hora de Canarias, no en UTC, y en
// invierno coinciden pero en verano no. Si alguien "simplifica" esto a UTC, la
// hora de corte se corre una hora media parte del año y nadie se entera hasta
// que un cliente reclama una entrega que se prometió de más.
comprobar('en invierno (Canarias = UTC) el corte sigue en su sitio', () => {
  assert.strictEqual(gestion.diaDeFacturacion(aLasInvierno('2026-01-20', '12:59')), '2026-01-20');
  assert.strictEqual(gestion.diaDeFacturacion(aLasInvierno('2026-01-20', '13:01')), '2026-01-21');
});

comprobar('en verano manda la hora de Canarias, no la UTC', () => {
  // 12:30 UTC en octubre son las 13:30 en Canarias: pasada la hora de corte.
  assert.strictEqual(gestion.diaDeFacturacion(new Date('2026-10-20T12:30:00Z')), '2026-10-21');
  // Y 11:30 UTC son las 12:30: a tiempo.
  assert.strictEqual(gestion.diaDeFacturacion(new Date('2026-10-20T11:30:00Z')), '2026-10-20');
});

console.log('\n=== Caducidad del dato (en días laborables, no en horas)\n');

// El publicador solo corre de lunes a viernes: un dato del viernes por la tarde
// es perfectamente bueno el lunes por la mañana aunque tenga sesenta horas.
comprobar('el viernes por la tarde sirve el lunes por la mañana', () => {
  assert.strictEqual(gestion.caducado(aLas('2026-10-16', '19:00'), aLas(LUNES, '09:00')), false);
});

comprobar('de ayer (laborable) sirve', () => {
  assert.strictEqual(gestion.caducado(aLas('2026-10-20', '14:30'), aLas('2026-10-21', '10:00')), false);
});

// Saltarse una pasada entera sí se detecta.
comprobar('de anteayer ya no sirve', () => {
  assert.strictEqual(gestion.caducado(aLas('2026-10-19', '14:30'), aLas('2026-10-21', '10:00')), true);
});

comprobar('del jueves no sirve el lunes (se saltó el viernes)', () => {
  assert.strictEqual(gestion.caducado(aLas('2026-10-15', '19:00'), aLas(LUNES, '09:00')), true);
});

comprobar('sin fecha, caducado', () => {
  assert.strictEqual(gestion.caducado(null, aLas(LUNES, '09:00')), true);
});

console.log('\n=== Qué se le dice al cliente en cada estado\n');

const frase = (fila, ahora = aLas('2026-10-21', '10:00')) => gestion.fraseDeEstado(fila, ahora, 'es');

comprobar('facturado → el siguiente día laborable, sin fecha concreta', () => {
  const r = frase({ estado: 'facturado', fecha_factura: '2026-10-20' });
  assert.ok(/ya está facturado/i.test(r.texto));
  assert.ok(/siguiente día laborable/i.test(r.texto));
  assert.ok(!r.ofrecerPersona);
  // Nunca una fecha: no tenemos calendario de festivos.
  assert.ok(!/\d{1,2}\/\d{1,2}/.test(r.texto), `no puede dar fechas: ${r.texto}`);
});

// «FACTURADO» NO PUEDE DECIR LO MISMO ETERNAMENTE (7/12/2026).
//
// Caso real, pedido 708316: facturado el jueves 3 de diciembre. El jueves, el
// viernes y el lunes el cliente preguntó y se llevó LA MISMA frase, «lo
// recibirás el siguiente día laborable», hasta que contestó «ya me ha dicho lo
// mismo el viernes». Se mide el EFECTO: pasado el día en que tenía que llegar,
// este estado deja de prometer plazos y pasa con una persona.
comprobar('facturado el jueves y preguntando el lunes → ya no promete nada', () => {
  // Jueves 2026-12-03 → tenía que llegar el viernes 4. Se pregunta el lunes 7.
  const r = frase({ estado: 'facturado', fecha_factura: '2026-12-03' }, aLas('2026-12-07', '11:31'));
  assert.ok(/tardando más de lo normal/i.test(r.texto), r.texto);
  assert.ok(r.ofrecerPersona, 'un pedido atascado lo mira una persona');
  // Lo que NO puede volver a decir, que es lo que oyó tres veces.
  assert.ok(!/lo recibirás el siguiente día laborable/i.test(r.texto), r.texto);
  // Y la fecha de factura sale de ULTMOD, es una aproximación: sirve para
  // decidir, nunca para enseñarla.
  assert.ok(!/\d{1,2}\/\d{1,2}/.test(r.texto), `no puede dar fechas: ${r.texto}`);
});

// LA OTRA MITAD: el día que toca, la respuesta de siempre. Un aviso de
// «atascado» que salte con un pedido normal es peor que el problema que viene a
// resolver — el cliente se alarma y el equipo recibe trabajo que no existe.
comprobar('facturado ayer y preguntando hoy → la respuesta normal', () => {
  // Facturado el viernes 4; se pregunta el lunes 7, que es cuando toca.
  const r = frase({ estado: 'facturado', fecha_factura: '2026-12-04' }, aLas('2026-12-07', '11:31'));
  assert.ok(/ya está facturado/i.test(r.texto), r.texto);
  assert.ok(!r.ofrecerPersona, 'esto no es un problema, no molesta a nadie');
});

// Y sin fecha de factura no se adivina: la de siempre.
comprobar('facturado sin fecha → la respuesta normal, no se adivina', () => {
  const r = frase({ estado: 'facturado', fecha_factura: null });
  assert.ok(/ya está facturado/i.test(r.texto), r.texto);
  assert.ok(!r.ofrecerPersona);
});

comprobar('en reparto, cargado HOY → sale el próximo día laborable', () => {
  const r = frase({ estado: 'en_reparto', fecha_reparto: '2026-10-21' });
  assert.ok(/sale en reparto el próximo día laborable/i.test(r.texto), r.texto);
});

comprobar('en reparto, cargado AYER → está hoy en reparto', () => {
  const r = frase({ estado: 'en_reparto', fecha_reparto: '2026-10-20' });
  assert.ok(/hoy en reparto/i.test(r.texto), r.texto);
});

// Sin fecha de reparto no se anuncia una entrega para hoy que no se sostenga.
comprobar('en reparto sin fecha → lo prudente', () => {
  const r = frase({ estado: 'en_reparto', fecha_reparto: null });
  assert.ok(/próximo día laborable/i.test(r.texto), r.texto);
});

comprobar('entregado → se dice, y queda marcado', () => {
  const r = frase({ estado: 'entregado' });
  assert.ok(/figura como entregado/i.test(r.texto));
  assert.strictEqual(r.entregado, true, 'sin la marca no se puede reaccionar si dice que no lo tiene');
});

comprobar('no entregado → reprogramado y una persona', () => {
  const r = frase({ estado: 'no_entregado' });
  assert.ok(/siguiente reparto/i.test(r.texto));
  assert.strictEqual(r.ofrecerPersona, true);
});

comprobar('incidencia y anulado → una persona', () => {
  assert.strictEqual(frase({ estado: 'incidencia' }).ofrecerPersona, true);
  assert.strictEqual(frase({ estado: 'anulado' }).ofrecerPersona, true);
});

comprobar('recibido a tiempo → se factura hoy', () => {
  const r = frase({ estado: 'recibido', fecha_hora_pedido: aLas('2026-10-21', '09:00').toISOString() },
    aLas('2026-10-21', '11:00'));
  assert.ok(/se facturará hoy/i.test(r.texto), r.texto);
  assert.ok(!r.ofrecerPersona);
});

comprobar('recibido pasado el corte → el próximo día laborable', () => {
  const r = frase({ estado: 'recibido', fecha_hora_pedido: aLas('2026-10-21', '16:00').toISOString() },
    aLas('2026-10-21', '17:00'));
  assert.ok(/próximo día laborable/i.test(r.texto), r.texto);
  assert.ok(!r.ofrecerPersona);
});

// El caso que pediste: entró a tiempo, ya pasaron las 15:00 y sigue sin
// facturar. Ahí no se promete nada.
comprobar('entró a tiempo y a las 17:00 sigue sin facturar → ni plazo ni promesa', () => {
  const r = frase({ estado: 'recibido', fecha_hora_pedido: aLas('2026-10-21', '09:00').toISOString() },
    aLas('2026-10-21', '17:00'));
  assert.strictEqual(r.ofrecerPersona, true);
  assert.ok(!/se facturará/i.test(r.texto), `no puede prometer plazo: ${r.texto}`);
});

comprobar('un pedido de hace tres días sin facturar tampoco promete', () => {
  const r = frase({ estado: 'recibido', fecha_hora_pedido: aLas('2026-10-19', '09:00').toISOString() },
    aLas('2026-10-22', '10:00'));
  assert.strictEqual(r.ofrecerPersona, true);
});

// Un estado que no conocemos no se le enseña al cliente: manda WooCommerce.
comprobar('un estado desconocido se ignora', () => {
  assert.strictEqual(gestion.fraseDeEstado({ estado: 'liquidado' }, new Date(), 'es'), null,
    'liquidado es de GeminisWin (= cobrado) y el bot NO debe entenderlo');
  assert.strictEqual(gestion.fraseDeEstado({ estado: 'vete_a_saber' }, new Date(), 'es'), null);
  assert.strictEqual(gestion.fraseDeEstado(null, new Date(), 'es'), null);
});

comprobar('en inglés también, y escrito a mano', () => {
  const r = gestion.fraseDeEstado({ estado: 'facturado' }, new Date(), 'en');
  assert.ok(/next working day/i.test(r.texto), r.texto);
});

// ---------------------------------------------------------------------------
// Y lo que se dice MIENTRAS no hay dato de Gestión, que es el estado de
// WooCommerce de siempre. Aquí lo delicado no es el plazo: es el dinero.
// ---------------------------------------------------------------------------

// ———————————————————————————————————————————————————————————————
// LA REGLA DE REPARTO, ESCRITA EN DOS SITIOS, TIENE QUE DECIR LO MISMO.
//
// Visto en real el 16/11/2026 (propietario: «un pedido que se hace el sábado
// no puede entrar en el reparto del lunes, y si se hace el viernes después de
// la 1 tampoco»):
//
//   cliente: «Lo hice el sábado, ¿cuándo lo entregan?»
//   bot:     «Si lo hiciste el sábado, entró en el reparto del lunes.»
//
// La IA NO se lo inventó: lo leyó de nuestro propio texto de envíos, que
// acababa diciendo «un pedido de fin de semana entra en el reparto del lunes»
// — contradiciendo a `gestion-pedidos.js`, que lo calcula bien, y a su propia
// frase anterior.
//
// Por eso se comprueban LOS DOS JUNTOS: la cuenta y lo que se le dice al
// cliente. Que uno de los dos cambie y el otro no es exactamente lo que pasó.
console.log('\n=== Sábado y viernes tarde: el reparto es el martes\n');

{
  const { ISLAND_SHIPPING } = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-config.js'));
  const SABADO = '2026-11-14T12:00:00+00:00';
  const VIERNES_TARDE = '2026-11-13T14:00:00+00:00';
  const VIERNES_MANANA = '2026-11-13T12:00:00+00:00';
  const reparto = (f) => gestion.siguienteLaborable(gestion.diaDeFacturacion(f));

  comprobar('un pedido del SÁBADO se reparte el martes, no el lunes', () => {
    assert.strictEqual(gestion.diaDeFacturacion(SABADO), '2026-11-16'); // lunes
    assert.strictEqual(reparto(SABADO), '2026-11-17');                  // martes
  });
  comprobar('el VIERNES después de las 13:00, también el martes', () => {
    assert.strictEqual(reparto(VIERNES_TARDE), '2026-11-17');
  });
  comprobar('el VIERNES antes de las 13:00 sí llega al lunes', () => {
    assert.strictEqual(reparto(VIERNES_MANANA), '2026-11-16');
  });

  // Y lo que se le DICE al cliente tiene que ser eso mismo.
  const tenerife = ISLAND_SHIPPING.find((i) => i.name === 'Tenerife');
  comprobar('el texto de envíos no promete el reparto del lunes', () => {
    assert.ok(tenerife.cutoffNote, 'Tenerife se quedó sin nota de corte');
    assert.ok(
      !/fin de semana entra en el reparto del lunes/i.test(tenerife.cutoffNote),
      `el texto sigue diciendo lo que no es: ${tenerife.cutoffNote}`
    );
    assert.ok(
      /no entra en el reparto del lunes/i.test(tenerife.cutoffNote),
      'el texto tiene que decir expresamente que NO entra en el del lunes'
    );
  });

  // NUNCA REPARTIMOS EL MISMO DÍA (7/12/2026, propietario: «NUNCA REPARTIMOS EL
  // MISMO DIA,...ALUCINACION»).
  //
  // A «quería hacer una compra pero no sé si me lo repartirían hoy» el bot
  // contestó «si me dices la hora aproximada en que lo harías, te digo si
  // entraría en el reparto de hoy»: le ofreció algo que no existe, y le
  // preguntó dos cosas para decidir algo que tiene una sola respuesta.
  //
  // Dos mitades, y las dos fallaban. (1) El dato: la frase general decía «se
  // gestionan ese mismo día» —que habla de facturar— y en ningún sitio ponía
  // que el reparto nunca es el mismo día, así que la IA lo leyó mal de nuestro
  // propio texto. (2) La puerta: ninguna forma del verbo «repartir» estaba en
  // las palabras de la regla, así que la pregunta se iba a la IA.
  const core = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-core.js'));
  const contesta = (m) => {
    const r = core.matchFaqRule(m);
    if (!r) return null;
    return String(typeof r === 'string' ? r : (r.reply || r));
  };

  // Se comprueba en EL PROMPT DE LA IA, que es donde se leyó mal: la frase
  // ambigua no estaba en ninguna respuesta fija, estaba en lo que el modelo
  // tiene delante cuando le toca redactar.
  comprobar('el prompt de la IA dice que el reparto NUNCA es el mismo día', () => {
    const cfg = require(path.join(RAIZ, 'netlify/functions/whatsapp-agent-config.js'));
    const prompt = cfg.buildAiSystemPrompt({});
    assert.ok(/nunca es el mismo día/i.test(prompt), 'el prompt no lleva el dato');
    // Y ya no puede llevar «se gestionan ese mismo día», que es lo que se leyó
    // como «me lo reparten hoy».
    assert.ok(!/gestionan ese mismo día/i.test(prompt), 'sigue la frase ambigua en el prompt');
  });

  // La regla, no la lista: el tronco «repartir» cubre futuro, condicional e
  // infinitivo, y el presente lleva las suyas.
  for (const m of [
    'Quería hacer una compra pero no sé si me lo repartirían hoy',
    '¿me lo reparten hoy?',
    '¿cuándo me lo repartirán?',
    'cuanto tardan en repartirlo',
    '¿repartís los sábados?',
  ]) {
    comprobar(`«${m}» la contesta la regla, no la IA`, () => {
      const r = contesta(m);
      assert.ok(r, 'se fue a la IA, que es de donde salió la alucinación');
      assert.ok(/nunca es el mismo día/i.test(r), r.slice(0, 200));
    });
  }

  // LA OTRA MITAD: «repartidor» es otra pregunta (quién lo trae, no cuándo), y
  // esta regla no se la puede quedar.
  comprobar('«quién es el repartidor» no se la lleva la regla de envíos', () => {
    const r = contesta('quien es el repartidor');
    assert.ok(!r || !/nunca es el mismo día/i.test(r), `se la quedó envíos: ${r}`);
  });
}

console.log('\n=== El pago: de quién se habla y de quién no\n');

const wc = require(path.join(RAIZ, 'netlify/functions/woocommerce-client.js'));
const enPreparacion = (extra) => wc.formatOrderStatus(
  { id: 663273, status: 'processing', total: '64.72', date_created: '2026-10-23T07:56:00', ...extra },
  'es'
);

comprobar('a un cliente de crédito NUNCA se le dice que falta su pago', () => {
  // El pedido real del 23/10/2026: DONATACO, "Pago Habitual Según Condiciones
  // Pactadas". Paga según lo pactado y no debe nada.
  const msg = enPreparacion({ payment_method: 'condiciones_pactadas', payment_method_title: 'Pago Habitual Según Condiciones Pactadas' });
  assert.ok(!/pendiente de confirmar el pago/i.test(msg), msg);
  assert.ok(/en preparación/i.test(msg), msg);
});

comprobar('una pasarela que no conocemos también se calla', () => {
  // Lo importante del arreglo: lo que no está en la lista cae del lado
  // callado. Una forma de pago nueva no hereda la frase del pago pendiente.
  const msg = enPreparacion({ payment_method: 'pasarela_inventada_manana' });
  assert.ok(!/pago/i.test(msg), msg);
});

comprobar('una transferencia que no ha llegado sí se dice', () => {
  const msg = enPreparacion({ payment_method: 'bacs' });
  assert.ok(/pendiente de confirmar el pago/i.test(msg), msg);
});

comprobar('pagado es pagado, y contra reembolso se explica', () => {
  assert.ok(/pagado y en preparación/i.test(enPreparacion({ payment_method: 'bacs', date_paid: '2026-10-23T08:00:00' })));
  assert.ok(/se paga al recibirlo/i.test(enPreparacion({ payment_method: 'cod' })));
});

comprobar('en inglés, lo mismo', () => {
  const credito = wc.formatOrderStatus({ id: 663273, status: 'processing', total: '64.72', payment_method: 'condiciones_pactadas' }, 'en');
  assert.ok(!/pending payment/i.test(credito), credito);
  const transferencia = wc.formatOrderStatus({ id: 663273, status: 'processing', total: '64.72', payment_method: 'bacs' }, 'en');
  assert.ok(/pending payment confirmation/i.test(transferencia), transferencia);
});

// ---------------------------------------------------------------------------
// El recorrido entero por el webhook.
// ---------------------------------------------------------------------------

const SECRETO = 's';
process.env.WHATSAPP_APP_SECRET = SECRETO;
process.env.SUPABASE_BOT_EMAIL = 'bot@ofipapel.internal';
process.env.SUPABASE_BOT_PASSWORD = 'da-igual-no-se-usa';
process.env.WOOCOMMERCE_CONSUMER_KEY = 'k';
process.env.WOOCOMMERCE_CONSUMER_SECRET = 's';
// Para poder comprobar que el aviso al dueño sale de verdad: sin este número,
// notifyOwnerByWhatsapp se calla y la prueba no vería nada.
const DUENO = '34600999888';
process.env.OWNER_WHATSAPP_NUMBER = DUENO;

let log = [];
let consultasAGestion = [];

const escenario = {
  pedido: { id: 637966, status: 'processing', total: '31.19', date_created: '2026-10-20T09:00:00', date_paid: '2026-10-20T09:00:00',
    billing: { phone: '+34600777222', first_name: 'Ana', last_name: 'Pérez', company: '' } },
  fila: null,
};

const orig = Module.prototype.require;
Module.prototype.require = function (p) {
  if (p === '@netlify/blobs') return { connectLambda: () => {}, getStore: () => ({ set: async () => {}, getWithMetadata: async () => null }) };
  if (p === './whatsapp-send') {
    return {
      sendWhatsappMessage: async (t, m) => { log.push({ t: 'respuesta', m, para: t }); return { ok: true }; },
      sendWhatsappTemplate: async () => ({ ok: true }), uploadWhatsappMedia: async () => ({}), sendWhatsappMedia: async () => ({}),
    };
  }
  const m = orig.apply(this, arguments);
  if (p === './gestion-pedidos') {
    return {
      ...m,
      estadoDeGestion: async (pedido) => { consultasAGestion.push(String(pedido)); return escenario.fila; },
    };
  }
  if (p === './woocommerce-client') {
    return {
      ...m,
      isConfigured: () => true,
      getOrder: async (id) => (String(id) === String(escenario.pedido.id) ? escenario.pedido : null),
      // Desde el 6/11/2026 el webhook pregunta además POR QUÉ no hay pedido:
      // «no existe» (la web lo dice) o «no se pudo comprobar» (la consulta
      // falló). Aquí se simula una web que contesta bien, así que lo que no
      // está es que no existe.
      getOrderConMotivo: async (id) =>
        escenario.fallaLaConsulta
          ? { order: null, motivo: m.MOTIVO.NO_SE_PUDO }
          : String(id) === String(escenario.pedido.id)
          ? { order: escenario.pedido, motivo: m.MOTIVO.OK }
          : { order: null, motivo: m.MOTIVO.NO_EXISTE },
    };
  }
  // La foto no se lee de verdad (eso lo prueba probar-vision.js): aquí lo que
  // se mira es qué hace el webhook con lo que la lectura devuelve. El resto del
  // módulo es el de verdad, `pedidoEnLaLectura` incluida.
  if (p === './whatsapp-vision') {
    return { ...m, leerFoto: async () => escenario.lecturaDeLaFoto || null };
  }
  if (p === './whatsapp-media') {
    return {
      ...m,
      guardarAdjuntoDeCliente: async (ev_, from, mediaId) => ({
        mediaId, tipo: 'image/jpeg', bytes: 1234, buffer: Buffer.from([0]),
      }),
    };
  }
  if (p === './whatsapp-agent-core') {
    return {
      ...m,
      notifyOwner: async () => {},
      getHistory: async () => escenario.historial || [],
      appendToHistory: async (f, u, a) => { log.push({ t: 'guardado', m: a }); },
      appendCustomerMessage: async () => {}, isBotPaused: async () => false, pauseBot: async () => {},
      askClaude: async () => 'respuesta de la IA',
    };
  }
  if (p === './conversation-store') {
    return {
      ...m, isConfigured: () => true, claimMessage: async () => true,
      getFichaCliente: async () => ({ presentado: true }), getPausaGlobal: async () => null,
      marcarPresentado: async () => {}, listarNotasNegocio: async () => [],
      registrarPedidoVerificado: async () => {}, tomarFotosPendientes: async () => [],
      appendCustomerMessage: async () => {},
    };
  }
  return m;
};
const wh = require(path.join(RAIZ, 'netlify/functions/whatsapp-webhook.js'));
Module.prototype.require = orig;

global.fetch = async (url, opts) => {
  try {
    const b = JSON.parse(opts?.body || '{}');
    if (b.type === 'interactive') log.push({ t: 'botones', m: b.interactive?.body?.text });
  } catch { /* no es JSON */ }
  return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
};

// `mensaje` es el texto del cliente o, para una foto, {type:'image', ...}.
const ev = (mensaje, desde = '34600777222') => {
  const contenido = typeof mensaje === 'string'
    ? { type: 'text', text: { body: mensaje } }
    : mensaje;
  const body = JSON.stringify({ entry: [{ changes: [{ value: {
    messages: [{ from: desde, id: `wamid.${Math.random()}`, ...contenido }],
    contacts: [{ profile: { name: 'Cliente' } }],
  } }] }] });
  return { httpMethod: 'POST', headers: { 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', SECRETO).update(Buffer.from(body, 'utf8')).digest('hex')}` }, body };
};

const tiene = (t) => log.some((l) => l.t === t);
const texto = (t) => (log.find((l) => l.t === t) || {}).m || '';

async function caso(etiqueta, mensaje, revisar, desde) {
  log = [];
  consultasAGestion = [];
  await wh.handler(ev(mensaje, desde));
  console.log(`=== ${etiqueta}`);
  log.forEach((l) => console.log(`   [${l.t}] ${String(l.m).replace(/\n/g, ' ⏎ ').slice(0, 150)}`));
  try {
    revisar();
    console.log('    ✔');
  } catch (err) {
    fallos += 1;
    console.log(`    ✗ ${err.message.split('\n')[0]}`);
  }
  console.log();
}

(async () => {
  console.log('\n=== El recorrido entero\n');

  // LO QUE NO PUEDE FALLAR NUNCA.
  //
  // El teléfono desde el que escribe NO es el del pedido, así que la
  // verificación no ha terminado: se le pide el nombre y NO se consulta el
  // estado de nadie. La tabla de Gestión no lleva nombres a propósito, y por
  // eso la identidad se comprueba siempre contra WooCommerce.
  escenario.fila = { estado: 'entregado', actualizado: new Date().toISOString() };
  await caso('Alguien pregunta por un pedido que no es suyo', '¿qué pasa con el pedido 637966?', () => {
    assert.strictEqual(consultasAGestion.length, 0, 'CONSULTÓ EL ESTADO SIN VERIFICAR DE QUIÉN ES EL PEDIDO');
    assert.ok(/nombre/i.test(texto('respuesta')), 'tenía que pedir el nombre');
  }, '34699000111');

  // EL NÚMERO Y EL NOMBRE EN EL MISMO MENSAJE.
  //
  // Visto en real el 23/10/2026: mandó "PEDIDO 658818 LEMON TREE" y el bot le
  // pidió el nombre que acababa de darle. Tuvo que contestar en mayúsculas —
  // "EL NOMBRE COMERCIAL TE LO PUSE JUSTO AL LADO DEL NÚMERO DE PEDIDO"— y
  // repetirlo en dos mensajes sueltos para que lo cogiera.
  escenario.pedido.billing.company = 'LEMON TREE';
  escenario.fila = { estado: 'facturado', actualizado: new Date().toISOString() };
  await caso('Número y nombre comercial en el mismo mensaje', 'PEDIDO 637966 LEMON TREE', () => {
    assert.ok(!/dime el nombre/i.test(texto('respuesta')), 'le pide un nombre que ya le había dado');
    assert.ok(/ya está facturado/i.test(texto('respuesta')), 'no llegó a dar el estado');
    assert.deepStrictEqual(consultasAGestion, ['637966'], 'no verificó, o verificó mal');
  }, '34699000111');
  escenario.pedido.billing.company = '';

  // Pero un mensaje SIN el nombre sigue pidiéndolo: la verificación no se
  // relaja, solo se intenta un paso antes.
  escenario.fila = { estado: 'facturado', actualizado: new Date().toISOString() };
  await caso('Número suelto desde otro teléfono: sigue pidiendo el nombre', 'el pedido 637966', () => {
    assert.ok(/dime el nombre/i.test(texto('respuesta')), 'dejó de verificar');
    assert.strictEqual(consultasAGestion.length, 0, 'consultó sin verificar');
  }, '34699000111');

  // Con el teléfono del pedido, la verificación está hecha: ahora sí.
  //
  // La fecha de factura va calculada desde HOY y no escrita a mano: este caso
  // corre con la hora de verdad, así que un «2026-10-20» fijo envejece solo y,
  // desde que `facturado` mira la fecha (7/12/2026), saldría como atascado y
  // esto dejaría de probar lo que vino a probar.
  const hoyISO = new Date().toISOString().slice(0, 10);
  escenario.fila = { estado: 'facturado', fecha_factura: hoyISO, actualizado: new Date().toISOString() };
  await caso('El dueño del pedido pregunta: contesta con el estado de Gestión', '¿qué pasa con el pedido 637966?', () => {
    assert.deepStrictEqual(consultasAGestion, ['637966']);
    const r = texto('respuesta');
    assert.ok(/#637966/.test(r), 'falta el nº de pedido (de WooCommerce)');
    assert.ok(/31[.,]19/.test(r), 'falta el importe (de WooCommerce)');
    assert.ok(/ya está facturado/i.test(r), 'falta el estado (de Gestión)');
    // Con el estado real ya no hace falta la coletilla de que el dato puede
    // estar atrasado: esa era la disculpa por no saberlo.
    assert.ok(!/puede tardar en reflejarse/i.test(r), 'sigue disculpándose por no saber el estado');
  });

  // Dato viejo: no se inventa nada, se da lo de la web y se ofrece una persona.
  escenario.fila = { estado: 'facturado', actualizado: '2026-01-01T10:00:00Z' };
  await caso('El dato de Gestión está caducado', '¿qué pasa con el pedido 637966?', () => {
    assert.ok(tiene('botones'), 'con el dato caducado hay que ofrecer una persona');
    assert.ok(!/ya está facturado/i.test(texto('botones')), 'no puede usar un estado caducado');
  });

  // Sin fila, el comportamiento de siempre.
  escenario.fila = null;
  await caso('Ese pedido no está en la tabla', '¿qué pasa con el pedido 637966?', () => {
    assert.ok(tiene('respuesta'), 'tenía que contestar con lo de WooCommerce');
    assert.ok(/#637966/.test(texto('respuesta')));
  });

  // Anulado: mensaje y persona.
  escenario.fila = { estado: 'anulado', actualizado: new Date().toISOString() };
  await caso('Pedido anulado', '¿qué pasa con el pedido 637966?', () => {
    assert.ok(tiene('botones'));
    assert.ok(/anulado/i.test(texto('botones')));
  });

  // Y lo más delicado de todo: dice que no lo ha recibido.
  escenario.fila = { estado: 'entregado', actualizado: new Date().toISOString() };
  escenario.historial = [{ role: 'assistant', content: '[PEDIDO:ENTREGADO]Tu pedido #637966 figura como entregado.', ts: Date.now() }];
  await caso('Figura como entregado y dice que no le ha llegado', 'pues no me ha llegado', () => {
    assert.ok(tiene('botones'), 'esto lo tiene que ver una persona');
    assert.ok(
      log.some((l) => l.t === 'respuesta' && l.para === DUENO),
      'y hay que avisar al dueño: un pedido dado por entregado que no está es un problema'
    );
    // Lo que no vale es repetirle el estado como si nada; tiene que reconocer
    // el problema. (La frase menciona "figura como entregado", pero para
    // decirle justo que si es así y no lo tiene, lo mira alguien.)
    assert.ok(/lo siento/i.test(texto('botones')), 'ni se disculpa');
    assert.ok(/mirarlo una persona/i.test(texto('botones')), 'no lo trata como un problema');
  });
  escenario.historial = [];

  // «NO EXISTE» NO ES LO MISMO QUE «NO HE PODIDO MIRARLO» (6/11/2026).
  //
  // Un cliente con el pedido delante escribió «Pedido #674885» y se llevó «I
  // can't find any order with the number 674885». Esa frase salía siempre que
  // la consulta volvía vacía, y volvía vacía también cuando la web no
  // contestaba o cuando el anti-bots del hosting nos cortaba. Decirle que su
  // pedido no consta cuando lo único cierto es que no se pudo mirar es de las
  // mentiras más caras que puede soltar el bot.
  escenario.fallaLaConsulta = true;
  await caso('La web no contesta al buscar el pedido', 'mi pedido es el 674885', () => {
    const dicho = texto('botones') + texto('respuesta');
    assert.ok(!/no encuentro ning[úu]n pedido|can't find any order/i.test(dicho),
      'le está diciendo que su pedido no existe, y eso no se sabe');
    assert.ok(/no puedo comprobar|isn't responding|no me contesta/i.test(dicho),
      'tiene que decir que no ha podido comprobarlo');
    assert.ok(tiene('botones'), 'y ofrecerle una persona igual');
  });
  escenario.fallaLaConsulta = false;

  // Y cuando la web SÍ dice que no está, se le puede decir.
  await caso('La web dice que ese pedido no existe', 'mi pedido es el 999999', () => {
    assert.ok(/no encuentro ning[úu]n pedido|can't find any order/i.test(texto('botones')),
      'aquí sí toca decírselo');
  });

  // EL PEDIDO LLEGA EN UNA FOTO (10/11/2026).
  //
  // Caso real del propietario: el cliente mandó la captura de su pedido
  // —«[Pedido #677260] (06/11/2026)»— preguntando por él, y se llevó «he visto
  // la foto, pero no te puedo confirmar desde aquí» con los botones de hablar
  // con una persona. La foto se había leído bien y el número estaba dentro.
  //
  // Es el mismo razonamiento que con la nota de voz: lo que sale de la foto son
  // palabras, y tienen que entrar por el camino de siempre.
  const capturaDelPedido = (caption) => ({
    type: 'image',
    image: { id: 'media-1', ...(caption ? { caption } : {}) },
  });

  escenario.lecturaDeLaFoto = {
    seVe: 'captura de pantalla de una confirmación de pedido',
    textoLeido: `[Pedido #${escenario.pedido.id}] (06/11/2026)`,
    buscar: false,
  };

  await caso('La captura de su pedido, sin escribir nada', capturaDelPedido(), () => {
    assert.deepStrictEqual(consultasAGestion, [String(escenario.pedido.id)],
      'no consultó el pedido que venía leído en la foto');
    assert.ok(texto('respuesta').includes(String(escenario.pedido.id)),
      `le contestó otra cosa: ${texto('respuesta')}`);
    assert.ok(!tiene('botones'), 'le ofreció una persona teniendo el estado delante');
  });

  // Con pie de foto es lo mismo: la pregunta es justo esa.
  await caso('La captura y «cómo va mi pedido?»', capturaDelPedido('cómo va mi pedido?'), () => {
    assert.deepStrictEqual(consultasAGestion, [String(escenario.pedido.id)], 'no lo consultó');
    assert.ok(texto('respuesta').includes(String(escenario.pedido.id)), texto('respuesta'));
  });

  // LO QUE NO PUEDE FALLAR, OTRA VEZ: el número sale de la foto, pero la
  // identidad se sigue comprobando contra WooCommerce. Desde otro teléfono se
  // le pide el nombre y NO se le dice el estado de nadie.
  await caso('La misma captura, pero desde otro teléfono', capturaDelPedido(), () => {
    assert.deepStrictEqual(consultasAGestion, [], 'consultó el estado sin haber verificado nada');
    assert.ok(/nombre comercial/i.test(texto('respuesta')), 'tenía que pedir el nombre');
  }, '34600111000');

  // Y si el número leído no existe, no se le dice «ese pedido no consta»: lo
  // ha leído una máquina y puede tener una cifra cambiada.
  escenario.lecturaDeLaFoto = {
    seVe: 'captura de un pedido', textoLeido: 'Pedido #999999', buscar: false,
  };
  await caso('El número leído en la foto no existe', capturaDelPedido(), () => {
    const dicho = texto('botones') + texto('respuesta');
    assert.ok(/le[íi]do mal|read it wrong/i.test(dicho),
      `tiene que decir que puede haber leído mal el número: ${dicho}`);
    assert.ok(tiene('botones'), 'y ofrecerle una persona');
  });

  // Y una foto que no habla de ningún pedido sigue su camino de siempre: no se
  // consulta nada.
  escenario.lecturaDeLaFoto = {
    seVe: 'caja de folios A4', textoLeido: 'MATTIO A4 80g', buscar: true,
  };
  await caso('Una foto de un producto no consulta pedidos', capturaDelPedido(), () => {
    assert.deepStrictEqual(consultasAGestion, [], 'se puso a consultar pedidos por una foto de folios');
  });
  escenario.lecturaDeLaFoto = null;

  // EL NOMBRE QUE YA VENÍA EN EL PRIMER MENSAJE (16/11/2026).
  //
  // Esto es el ORIGEN de todo el enredo del pedido #684824:
  //
  //   cliente: «684824 donataco,...quiero saber cuando entregan mi Pedido»
  //   bot:     «Para confirmar que el pedido es tuyo, dime el nombre comercial…»
  //   cliente: «Te lo acabo de decir»
  //
  // Y tenía razón. El pedido es de «DONATACO SLU» y en su mensaje ponía
  // «donataco»; lo que fallaba era comparar la cadena entera, que la coma y el
  // resto de la frase rompen. A partir de ahí se cerró la verificación, la IA
  // cogió el hilo y la conversación se torció entera.
  escenario.pedido = {
    id: 684824, status: 'processing', total: '171.68', date_created: '2026-11-12T09:00:00',
    date_paid: '2026-11-12T09:00:00',
    billing: { phone: '+34600111999', first_name: '', last_name: '', company: 'DONATACO SLU' },
  };
  escenario.fila = null;
  escenario.historial = [];

  await caso(
    'el nombre viene junto al número, en la misma frase',
    '684824 donataco,...quiero saber cuando entregan mi Pedido',
    () => {
      assert.ok(
        !/nombre comercial/i.test(texto('respuesta')),
        'le pidió el nombre que acababa de darle'
      );
      assert.ok(texto('respuesta').includes('684824'), 'tenía que contestar el estado a la primera');
      assert.ok(/171[.,]68/.test(texto('respuesta')), 'con su total real');
    }
  );

  // Y lo que NO puede pasar: que valga cualquier cosa. La verificación sigue
  // siendo una verificación.
  await caso('una frase sin el nombre no vale', 'Te lo acabo de decir', () => {
    assert.deepStrictEqual(consultasAGestion, [], 'dio el estado sin que el nombre coincidiera');
  }, '34600111000');

  // LA VERIFICACIÓN NO SE PIERDE PORQUE EL BOT DIGA OTRA COSA (16/11/2026).
  //
  // Caso real (propietario: «aquí da la respuesta estándar como si no hubiera
  // encontrado el pedido, no entiendo qué está pasando»). El bot había pedido
  // el nombre del pedido #684824, pero entre medias mandó los botones de
  // escalado — y eso borraba el paso, porque solo se miraba el ÚLTIMO mensaje
  // del bot. A partir de ahí la IA llevó la conversación («el pedido no
  // aparece a nombre de Donataco…», texto que no existe en el código) y el
  // siguiente mensaje del cliente se fue a buscar al CATÁLOGO.
  //
  // Lo más sangrante: la comprobación habría dicho que sí. El pedido está a
  // nombre de «DONATACO SLU» y el cliente escribió «Donataco».
  escenario.pedido = {
    id: 684824, status: 'processing', total: '171.68', date_created: '2026-11-12T09:00:00',
    date_paid: '2026-11-12T09:00:00',
    billing: { phone: '+34600111999', first_name: '', last_name: '', company: 'DONATACO SLU' },
  };
  escenario.fila = null;

  escenario.historial = [
    { role: 'user', content: 'estado de mi pedido 684824' },
    { role: 'assistant', content: '[PEDIDO:ESPERANDO_NOMBRE:684824]Para confirmar que el pedido es tuyo, dime el nombre comercial.' },
    // El bot dice otra cosa en medio: ESTO es lo que mataba el flujo.
    { role: 'assistant', content: '[Se ofreció escalar a una persona] ¿Quieres que te pongamos en contacto?' },
  ];
  await caso('«Donataco» después de los botones de escalado', 'Donataco', () => {
    assert.ok(
      texto('respuesta').includes('684824'),
      `se perdió la verificación y no contestó el pedido: ${texto('respuesta') || texto('botones')}`
    );
    assert.ok(/171[.,]68/.test(texto('respuesta')), 'tiene que dar el total real del pedido');
  });

  // Y una verificación YA TERMINADA no se reabre: si el estado se contestó, el
  // siguiente mensaje del cliente es otra cosa.
  escenario.historial = [
    { role: 'assistant', content: '[PEDIDO:ESPERANDO_NOMBRE:684824]Dime el nombre comercial.' },
    { role: 'assistant', content: '[PEDIDO:CONTESTADO]El pedido #684824 está pagado y en preparación.' },
  ];
  await caso('una verificación ya contestada no se reabre', 'gracias, otra cosa: ¿tenéis folios?', () => {
    assert.deepStrictEqual(consultasAGestion, [], 'volvió a consultar el pedido cuando ya estaba contestado');
  });
  escenario.historial = [];

  // ———————————————————————————————————————————————————————————————
  // EL NOMBRE CON UNA ERRATA (16/11/2026, 2:25 de la madrugada).
  //
  //   bot:     «Para confirmar que el pedido es tuyo, dime el nombre
  //             comercial o el nombre y apellidos con los que se hizo.»
  //   cliente: «Laszno bogar»
  //   bot:     «No he podido confirmar que el pedido sea tuyo.»
  //
  // El pedido era suyo. Escribió su nombre entero con una letra cambiada — y
  // decir solo «bogar» le habría valido, porque esa sí encajaba como
  // subcadena. Otra vez: escribirlo mejor salía peor.
  console.log('\n=== El nombre, cuando el cliente teclea regular\n');
  escenario.pedido = {
    id: 685025, status: 'processing', total: '42.90', date_created: '2026-11-14T10:00:00',
    date_paid: '2026-11-14T10:00:00',
    billing: { phone: '+34600111999', first_name: 'László', last_name: 'Bogár', company: '' },
  };
  escenario.fila = null;
  const esperandoNombre = (intento) => [
    { role: 'user', content: '685025' },
    {
      role: 'assistant',
      content: `[PEDIDO:ESPERANDO_NOMBRE:685025${intento > 1 ? `:${intento}` : ''}]Dime el nombre comercial o el nombre y apellidos.`,
    },
  ];

  escenario.historial = esperandoNombre(1);
  await caso('«Laszno bogar» con el pedido a nombre de «László Bogár»', 'Laszno bogar', () => {
    assert.ok(
      texto('respuesta').includes('685025'),
      `no dio el pedido por suyo: ${texto('respuesta') || texto('botones')}`
    );
  });

  // Y lo que ya valía tiene que seguir valiendo.
  escenario.historial = esperandoNombre(1);
  await caso('solo el apellido sigue valiendo', 'bogar', () => {
    assert.ok(texto('respuesta').includes('685025'), 'dejó de valer el apellido suelto');
  });

  // PERO UNA PALABRA QUE NO IDENTIFICA A NADIE NO ABRE NADA. Con «basta una
  // palabra», lo que hay que vigilar es justo esto: que esa palabra diga quién
  // eres. «Restaurante» o «Tenerife» las suelta cualquiera.
  escenario.pedido.billing = { phone: '+34600111999', first_name: '', last_name: '', company: 'RESTAURANTE EL BOTE SL' };
  for (const palabra of ['restaurante', 'sl', 'tenerife']) {
    escenario.historial = esperandoNombre(1);
    await caso(`«${palabra}» no verifica el pedido de «RESTAURANTE EL BOTE SL»`, palabra, () => {
      assert.ok(!texto('respuesta').includes('42,90'), `«${palabra}» abrió el pedido de otro`);
      assert.strictEqual(consultasAGestion.length, 0, 'consultó el estado sin verificar');
    });
  }

  // …y la palabra que sí identifica, sí.
  escenario.historial = esperandoNombre(1);
  await caso('«el bote» sí verifica', 'somos el bote', () => {
    assert.ok(texto('respuesta').includes('685025'), 'no reconoció la palabra que sí identifica');
  });

  // SEGUNDA OPORTUNIDAD ANTES DE CORTAR (decisión del propietario, 16/11/2026).
  escenario.historial = esperandoNombre(1);
  await caso('primer nombre que no cuadra: se le deja repetirlo', 'ferretería pepe', () => {
    assert.ok(/escr[íi]bemelo otra vez/i.test(texto('respuesta')), 'cortó a la primera');
    assert.ok(!tiene('botones'), 'escaló cuando aún quedaba un intento');
    assert.ok(
      (texto('guardado') || '').startsWith('[PEDIDO:ESPERANDO_NOMBRE:685025:2]'),
      'no dejó apuntado que era el segundo intento'
    );
  });

  escenario.historial = esperandoNombre(2);
  await caso('segundo nombre que tampoco cuadra: ahora sí, una persona', 'ferretería pepe', () => {
    assert.ok(tiene('botones'), 'no ofreció una persona tras el segundo intento');
    assert.ok(/no he podido confirmar/i.test(texto('botones')), `texto raro: ${texto('botones')}`);
  });

  // Un pedido SIN ningún nombre no tiene segunda oportunidad: no hay respuesta
  // que pueda acertar, así que pedirlo otra vez es marear al cliente.
  escenario.pedido.billing = { phone: '+34600111999', first_name: '', last_name: '', company: '' };
  escenario.historial = esperandoNombre(1);
  await caso('pedido sin nombre: directo a una persona', 'ferretería pepe', () => {
    assert.ok(tiene('botones'), 'le pidió otra vez un nombre que no puede comprobar');
  });
  escenario.pedido.billing = { phone: '+34600111999', first_name: 'László', last_name: 'Bogár', company: '' };

  // Y SI LO QUE FALLA ES LA WEB, NO SE LE ACUSA DE NADA. Decirle «no he podido
  // confirmar que el pedido sea tuyo» cuando la web no contestó es echarle la
  // culpa al cliente de un tropezón nuestro.
  escenario.historial = esperandoNombre(1);
  escenario.fallaLaConsulta = true;
  await caso('la web no contesta al verificar el nombre', 'Laszlo Bogar', () => {
    assert.ok(/no me contesta/i.test(texto('botones')), `tenía que decir la verdad: ${texto('botones')}`);
    assert.ok(
      !/no he podido confirmar que el pedido sea tuyo/i.test(texto('botones')),
      'le dijo que no se podía confirmar que fuera suyo, y lo que pasó es que la web se cayó'
    );
  });
  escenario.fallaLaConsulta = false;
  escenario.historial = [];

  console.log(fallos === 0 ? '✔ Sin fallos' : `✗ ${fallos} fallos`);
  process.exit(fallos === 0 ? 0 : 1);
})();
