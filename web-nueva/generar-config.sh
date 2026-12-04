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

# Google Analytics 4 (opcional). Solo el «ID de medición» (G-XXXXXXX), que no es secreto: va en la
# página de todas formas. Se valida el formato para no meter cualquier cosa en el JS.
# Sin variable, ga-id.js queda vacío y no se ofrece la casilla de estadísticas en el aviso de cookies.
# OJO: ponerla solo en el sitio DEFINITIVO, no en el de pruebas (ensuciaría las estadísticas).
if printf '%s' "$WEB_GA_ID" | grep -Eq '^G-[A-Z0-9]{4,20}$'; then
  printf 'window.WEB_GA_ID="%s";\n' "$WEB_GA_ID" > js/ga-id.js
  echo "ga-id.js generado ($WEB_GA_ID)"
else
  echo 'window.WEB_GA_ID="";' > js/ga-id.js
  [ -n "$WEB_GA_ID" ] && echo "AVISO: WEB_GA_ID no tiene formato G-XXXXXXX; Analytics desactivado." || true
fi
