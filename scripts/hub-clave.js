#!/usr/bin/env node
// Claves de la puerta del hub (ver docs/hub-acceso.md).
//
//   node scripts/hub-clave.js roberto           pide la clave (sin verla) y da la entrada
//   node scripts/hub-clave.js --nueva roberto   inventa una clave segura y da clave + entrada
//   node scripts/hub-clave.js --secreto         da un valor aleatorio para HUB_SESION_SECRETO o PIPO_TOKEN
//
// La «entrada» (nombre:salt:hash) es lo que va en HUB_CLAVES, separada de las
// demás por «;». En Netlify no se guarda nunca la clave, solo su hash.
// La clave no se pasa nunca como argumento: así no queda en el historial.

const crypto = require('crypto');
const readline = require('readline');
const S = require('../netlify/functions/_hub/sesion');

function entrada(nombre, clave) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${nombre}:${salt}:${S.hashClave(clave, salt)}`;
}

function claveNueva() {
  // Sin letras que se confundan (0/O, 1/l/I) y en grupos, para dictarla bien.
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(15);
  const s = [...bytes].map((b) => letras[b % letras.length]).join('');
  return `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}`;
}

function preguntarOculto(texto) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(texto)) rl.output.write(s); };
    rl.question(texto, (r) => { rl.close(); process.stdout.write('\n'); resolve(r); });
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--secreto') {
    console.log(crypto.randomBytes(36).toString('base64url'));
    return;
  }
  const nueva = args[0] === '--nueva';
  const nombre = String(nueva ? args[1] : args[0] || '').toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(nombre)) {
    console.error('Uso: node scripts/hub-clave.js [--nueva] <nombre>   (nombre en minúsculas, sin espacios: roberto, luis…)');
    console.error('     node scripts/hub-clave.js --secreto');
    process.exit(1);
  }
  let clave;
  if (nueva) {
    clave = claveNueva();
    console.log(`Clave para ${nombre}: ${clave}   (dásela en persona; no la guardes en el repo)`);
  } else {
    clave = await preguntarOculto(`Clave para ${nombre}: `);
    const otra = await preguntarOculto('Repítela: ');
    if (clave !== otra) { console.error('No coinciden.'); process.exit(1); }
    if (clave.length < 10) { console.error('Mínimo 10 caracteres.'); process.exit(1); }
  }
  console.log('\nEntrada para HUB_CLAVES:');
  console.log(entrada(nombre, clave));
}

main();
