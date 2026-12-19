// De qué webs aceptan llamadas las funciones desde el navegador.
//
// Antes contestaban con «Access-Control-Allow-Origin: *»: cualquier página de
// internet podía llamarlas desde el navegador de quien la visitara. Ahora solo
// las nuestras. No sustituye a la sesión de cada función: es una barrera más.
//
// Las llamadas de una página a su propio dominio no necesitan este permiso, así
// que las previsualizaciones de Netlify siguen funcionando. bot-resumen.js se
// queda abierta a propósito: es un resumen público, solo con números.

const NUESTRAS = [
  'https://ralayonizquierdo-alt.github.io',
  'https://ofipapel.netlify.app',
  'https://spontaneous-lebkuchen-60fa41.netlify.app',
];

function origenPermitido(event) {
  const h = event.headers || {};
  const origen = h.origin || h.Origin;
  if (!origen) return null;
  const propios = [process.env.URL, process.env.DEPLOY_PRIME_URL].filter(Boolean).map((u) => {
    try { return new URL(u).origin; } catch { return null; }
  });
  return NUESTRAS.includes(origen) || propios.includes(origen) ? origen : null;
}

/** Envuelve una función: deja el permiso solo si quien llama es una web nuestra. */
function soloNuestraWeb(handler) {
  return async (event, context) => {
    const respuesta = await handler(event, context);
    if (!respuesta || !respuesta.headers) return respuesta;
    const headers = { ...respuesta.headers, Vary: 'Origin' };
    delete headers['Access-Control-Allow-Origin'];
    const origen = origenPermitido(event);
    if (origen) headers['Access-Control-Allow-Origin'] = origen;
    return { ...respuesta, headers };
  };
}

module.exports = { soloNuestraWeb, origenPermitido };
