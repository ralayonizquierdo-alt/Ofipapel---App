// TODO AVISO AL DUEÑO SALE TAMBIÉN POR CORREO (30/12/2026).
//
//   node scripts/probar-avisos-por-correo.js
//
// Palabras del propietario, después de un mes de arreglos del aviso por
// WhatsApp que seguían sin llegarle: «solo me entero por los mails que me
// llegan».
//
// Medido ese día con `whatsapp-aviso-prueba`: Meta ACEPTÓ los dos envíos al
// dueño —la plantilla y el texto libre— y no entregó ninguno; el teléfono no
// sonó. O sea que el canal de WhatsApp hacia el dueño está roto por la cuenta
// de Meta, no por el código, y no se arregla desde aquí.
//
// Con ese canal roto, un aviso que salga SOLO por WhatsApp no llega a ninguna
// parte. Y había dos:
//
//   · «Dice que NO ha recibido un pedido que figura como entregado» — un
//     cliente sin su mercancía, el aviso más serio que da el bot.
//   · El freno de ritmo: el bot se calla con alguien y nadie se entera.
//
// Esta comprobación es ESTRUCTURAL a propósito. Probar caso por caso solo
// cubre los avisos de hoy; lo que hace falta es que no se pueda añadir mañana
// otro aviso solo-WhatsApp sin que esto se ponga en rojo. Es la misma idea que
// «la regla, no la lista».
const fs = require('fs');
const path = require('path');

const WEBHOOK = path.join(__dirname, '..', 'netlify/functions/whatsapp-webhook.js');
const VENTANA = 20; // líneas hacia atrás donde tiene que estar el aviso por correo

let fallos = 0;
const ok = (cond, etiqueta, extra) => {
  console.log(`  ${cond ? '✔' : '✗'}  ${etiqueta}${cond || !extra ? '' : `\n       ${extra}`}`);
  if (!cond) fallos += 1;
};

const lineas = fs.readFileSync(WEBHOOK, 'utf8').split('\n');

const soloWhatsapp = [];
let avisos = 0;
lineas.forEach((texto, i) => {
  if (!/await notifyOwnerByWhatsapp\(/.test(texto)) return;
  avisos += 1;
  const antes = lineas.slice(Math.max(0, i - VENTANA), i).join('\n');
  if (!/await notifyOwner\(\{/.test(antes)) {
    soloWhatsapp.push(`línea ${i + 1}: ${texto.trim().slice(0, 100)}`);
  }
});

console.log('\n=== Todo aviso al dueño tiene que salir también por correo\n');

ok(avisos > 0, `se encuentran los avisos al dueño en el webhook (hay ${avisos})`);
ok(
  soloWhatsapp.length === 0,
  'ninguno sale solo por WhatsApp, que es el canal que no le entrega',
  soloWhatsapp.join('\n       ')
);

// LA OTRA MITAD: que esto no pase por casualidad. Si se cambia el nombre de la
// función del correo y la comprobación de arriba deja de encontrar nada,
// pasaría igual sin comprobar nada — el fallo que ya se cometió una vez al
// escribir la batería de los botones de escalado.
console.log('\n=== Y que la comprobación mida de verdad\n');

const comoSiFaltara = lineas
  .join('\n')
  .replace(/await notifyOwner\(\{/g, 'await otraCosaQueNoEsElCorreo({');
const falsos = [];
const l2 = comoSiFaltara.split('\n');
l2.forEach((texto, i) => {
  if (!/await notifyOwnerByWhatsapp\(/.test(texto)) return;
  const antes = l2.slice(Math.max(0, i - VENTANA), i).join('\n');
  if (!/await notifyOwner\(\{/.test(antes)) falsos.push(i + 1);
});
ok(
  falsos.length === avisos,
  'si se quitara el aviso por correo, esto los cazaría todos',
  `cazaría ${falsos.length} de ${avisos}`
);

console.log(fallos === 0 ? '\n✔ Sin fallos\n' : `\n✗ ${fallos} fallo(s)\n`);
process.exit(fallos === 0 ? 0 : 1);
