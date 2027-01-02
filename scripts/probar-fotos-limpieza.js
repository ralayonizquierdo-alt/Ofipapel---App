// Las fotos de WhatsApp se borran a los 5 días, y solo las fotos.
//   node scripts/probar-fotos-limpieza.js
const media = require('../netlify/functions/whatsapp-media');
let mal = 0;
const ok = (c, t) => { console.log(`${c ? '✓' : '✗'} ${t}`); if (!c) mal++; };
const DIA = 24 * 3600 * 1000;
const T = Date.UTC(2027, 0, 20);
const almacen = (cosas, roto) => {
  const m = new Map(Object.entries(cosas));
  return { m,
    list: async () => ({ blobs: [...m.keys()].map((key) => ({ key })) }),
    get: async (k) => m.get(k) ?? null,
    set: async (k, v) => { m.set(k, v); },
    getMetadata: async (k) => { if (k === roto) throw new Error('caído'); return m.has(k) ? { metadata: m.get(k) } : null; },
    delete: async (k) => { m.delete(k); } };
};

(async () => {
  const store = almacen({
    vieja: { tipo: 'image/jpeg', guardado: T - 5 * DIA - 1 },
    reciente: { tipo: 'image/jpeg', guardado: T - 5 * DIA + 1 },
    audio: { tipo: 'audio/ogg', guardado: T - 90 * DIA },
    pdf: { tipo: 'application/pdf', guardado: T - 90 * DIA },
    sinTipo: { guardado: T - 90 * DIA },
    fechaRara: { tipo: 'image/png', guardado: 'x' },
    deAntes: { tipo: 'image/webp' },
    rota: { tipo: 'image/jpeg', guardado: T - 90 * DIA },
  }, 'rota');
  const marcas = almacen({});
  const r = await media.limpiarFotosViejas({ store, marcas, ahora: T });
  ok(!store.m.has('vieja'), 'la foto de más de 5 días se borra');
  ok(store.m.has('reciente'), 'la de menos de 5 días se queda');
  ok(store.m.has('audio') && store.m.has('pdf'), 'las notas de voz y los PDF no se tocan');
  ok(store.m.has('sinTipo') && store.m.has('fechaRara'), 'ante la duda no se borra');
  ok(store.m.has('deAntes'), 'una foto sin fecha no se borra en la primera pasada');
  ok(store.m.has('rota') && r.fallos === 1 && r.borradas === 1, 'si una falla, las demás siguen');
  await media.limpiarFotosViejas({ store, marcas, ahora: T + 4 * DIA });
  ok(store.m.has('deAntes'), 'a los 4 días sigue');
  await media.limpiarFotosViejas({ store, marcas, ahora: T + 5 * DIA });
  ok(!store.m.has('deAntes') && store.m.has('audio'), 'a los 5 días de la primera pasada, sí se borra');

  const vacio = almacen({}); const m2 = almacen({});
  await media.limpiarFotosViejas({ store: vacio, marcas: m2, ahora: T });
  ok(m2.m.size === 0, 'en un sitio sin fotos no escribe nada');

  const muchas = almacen(Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['f' + i, { tipo: 'image/jpeg', guardado: 1 }])));
  const r2 = await media.limpiarFotosViejas({ store: muchas, marcas: almacen({}), ahora: T });
  ok(r2.borradas === 500 && muchas.m.size === 0, 'con 500 fotos no se salta ninguna');
  process.exit(mal ? 1 : 0);
})();
