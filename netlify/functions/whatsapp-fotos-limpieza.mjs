// Borra cada 6 horas las fotos de WhatsApp con más de 5 días. La regla y el
// porqué están en whatsapp-media.js (limpiarFotosViejas).
//
// Es una función programada: Netlify no deja llamarla desde fuera. En los
// sitios que no tienen el bot el almacén está vacío y no hace nada.
import { getStore } from '@netlify/blobs';
import media from './whatsapp-media.js';

export default async () => {
  const r = await media.limpiarFotosViejas({
    store: getStore(media.STORE_NAME),
    marcas: getStore(media.STORE_LIMPIEZA),
  });
  console.log('whatsapp-fotos-limpieza:', JSON.stringify(r));
  return new Response('OK');
};

export const config = { schedule: '17 */6 * * *' };
