// Qué webs pueden llamar a las funciones, y que un fichero disfrazado de foto
// no se guarde ni se sirva como página.   node scripts/probar-origen-y-contenido.js
const { soloNuestraWeb } = require('../netlify/functions/origen');
const media = require('../netlify/functions/whatsapp-media');
let mal = 0;
const ok = (c, t) => { console.log(`${c ? '✓' : '✗'} ${t}`); if (!c) mal++; };

(async () => {
  const f = soloNuestraWeb(async () => ({ statusCode: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'x' }, body: 'b' }));
  const acao = async (headers) => (await f({ headers })).headers['Access-Control-Allow-Origin'];
  for (const o of ['https://ralayonizquierdo-alt.github.io', 'https://ofipapel.netlify.app', 'https://spontaneous-lebkuchen-60fa41.netlify.app'])
    ok((await acao({ origin: o })) === o, `nuestra web pasa: ${o}`);
  for (const o of ['https://mala.example', 'https://ofipapel.netlify.app.mala.example', 'null'])
    ok((await acao({ origin: o })) === undefined, `otra web no pasa: ${o}`);
  const sin = await f({ headers: {} });
  ok(sin.statusCode === 200 && sin.body === 'b' && sin.headers['Content-Type'] === 'x', 'sin origen (misma web) la respuesta llega igual');
  for (const n of ['admin-users', 'chat-assistant', 'fauna-viento', 'fauna-clasificar']) {
    const r = await require(`../netlify/functions/${n}`).handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://mala.example' } });
    ok(!r.headers['Access-Control-Allow-Origin'], `${n}: no da permiso a otra web`);
  }

  const R = (x) => Buffer.concat([Buffer.from(x, 'latin1'), Buffer.alloc(20)]);
  ok(media.tipoPorContenido(R('\xff\xd8\xff\xe0')) === 'image/jpeg', 'reconoce un JPG');
  ok(media.tipoPorContenido(R('\x89PNG\r\n\x1a\n')) === 'image/png', 'reconoce un PNG');
  ok(media.tipoPorContenido(R('RIFF\0\0\0\0WEBPVP8 ')) === 'image/webp', 'reconoce un WEBP');
  ok(media.tipoPorContenido(R('%PDF-1.7')) === 'application/pdf', 'reconoce un PDF');
  ok(media.tipoPorContenido(R('<html><script>alert(1)</script>')) === null, 'una página disfrazada no cuela');

  process.env.WHATSAPP_TOKEN = 'prueba';
  const deMeta = (mime, contenido) => {
    global.fetch = async (u) => String(u).includes('graph.facebook')
      ? { ok: true, json: async () => ({ url: 'https://meta/x', mime_type: mime, file_size: 10 }) }
      : { ok: true, arrayBuffer: async () => Uint8Array.from(contenido).buffer };
    return media.guardarAdjuntoDeCliente({}, '34600000000', 'm1');
  };
  ok((await deMeta('image/jpeg', R('<html><body>'))) === null, 'página con tipo de foto: se descarta');
  ok((await deMeta('image/jpeg', R('\x89PNG\r\n\x1a\n')))?.tipo === 'image/png', 'PNG declarado como JPG: se queda como PNG');
  ok((await deMeta('audio/ogg; codecs=opus', R('OggS')))?.tipo === 'audio/ogg', 'una nota de voz sigue pasando');

  const h = media.cabecerasParaServir;
  ok(h('image/png')['X-Content-Type-Options'] === 'nosniff' && h('image/png')['Content-Disposition'] === 'inline', 'la foto se ve en el panel, sin adivinar tipos');
  ok(!h('application/pdf')['Content-Security-Policy'], 'el PDF se abre en su visor');
  ok(h('text/html')['Content-Type'] === 'application/octet-stream' && h('text/html')['Content-Disposition'] === 'attachment', 'un tipo raro guardado antes se descarga, no se abre');
  // Páginas que leen archivos de fuera (auditoría 19/12/2026)
  const fs = require('node:fs');
  const lee = (f) => fs.readFileSync(require('node:path').join(__dirname, '..', f), 'utf8');
  for (const p of ['Index.html', 'finanzas-prueba.html', 'control-pedidos.html', 'importacion-pedidos-proveedores.html', 'vacaciones.html']) {
    const s = lee(p);
    ok(!/getDocument\(\{(?!isEvalSupported:false)/.test(s), `${p}: ningún PDF se abre con ejecución de código`);
    ok(!s.includes('xlsx/0.18.5'), `${p}: usa la librería de Excel corregida`);
  }
  ok(!/APP_MARKETING_TOKEN|x-marketing-token/.test(lee('app.html')), 'app.html: sin clave de marketing');
  process.exit(mal ? 1 : 0);
})();
