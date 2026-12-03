#!/bin/sh
# Genera js/config.js con la URL de Supabase y la clave PUBLICABLE (la que puede ir en un navegador:
# solo da acceso a las funciones públicas web_publica_*). Los valores viven en las variables de
# entorno del sitio de Netlify, no en el repositorio.
# Sin variables, config.js queda vacío y la web enseña su contenido de demostración.
set -e
cd "$(dirname "$0")"
if [ -n "$WEB_SUPABASE_URL" ] && [ -n "$WEB_SUPABASE_PUBLISHABLE_KEY" ]; then
  printf 'window.WEB_CONFIG={url:%s,key:%s};\n' \
    "\"$WEB_SUPABASE_URL\"" "\"$WEB_SUPABASE_PUBLISHABLE_KEY\"" > js/config.js
  echo "config.js generado para $WEB_SUPABASE_URL"
else
  echo 'window.WEB_CONFIG={};' > js/config.js
  echo "AVISO: faltan WEB_SUPABASE_URL / WEB_SUPABASE_PUBLISHABLE_KEY: la web saldrá con datos de demostración."
fi
