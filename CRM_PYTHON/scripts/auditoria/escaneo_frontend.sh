#!/usr/bin/env bash
# Escaneo del frontend usado en la Etapa 1 de la auditoría (CSP y consola).
# Uso (desde la raíz del repo):  bash CRM_PYTHON/scripts/auditoria/escaneo_frontend.sh
# No modifica nada; solo lista. Las pruebas que lo vigilan en CI son
# CRM_PYTHON/tests/test_csp.py y CRM_PYTHON/tests/test_consola.py.
set -u
cd "$(dirname "$0")/../../../frontend" || exit 1
EXC='/vendor/|socket.io|node_modules'

echo "== <script> en línea en HTML (la CSP los bloquea)"
grep -rlE '<script(\s+type="(text/javascript|module)")?\s*>' --include=*.html . | grep -vE "$EXC"

echo "== Atributos on*= en HTML"
grep -rlE "\son[a-z]+=[\"']" --include=*.html . | grep -vE "$EXC"

echo "== on*= generados desde JS (deben ir por CRMAcciones.attr)"
grep -rnE "\bon[a-z]+=[\\\\]?[\"']" --include=*.js . | grep -vE "$EXC" | grep -vE ":\s*(//|\*)"

echo "== javascript: URLs, setAttribute('on…'), document.write, eval, new Function, setTimeout(texto)"
grep -rnE "href=[\"'\\\\]*javascript:|setAttribute\(\s*['\"]on|document\.write\(|\beval\(|new Function\(|set(Timeout|Interval)\(\s*['\"]" \
  --include=*.js --include=*.html . | grep -vE "$EXC"

echo "== <script> creados desde JS (deben usar src del propio dominio)"
grep -rnE "createElement\(\s*['\"]script['\"]" --include=*.js . | grep -vE "$EXC"

echo "== Volcados a consola (log/table/dir/debug/info)"
grep -rnE "\bconsole\.(log|table|dir|debug|info|trace)\s*\(" --include=*.js . | grep -vE "$EXC|/prototipos/" | grep -vE ":\s*(//|\*)"

echo "== Cabecera CSP de producción"
curl -s -D - -o /dev/null --max-time 10 https://connecting.lat/login.html | grep -i '^content-security-policy:'
