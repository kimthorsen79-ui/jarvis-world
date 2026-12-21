#!/bin/bash
set -e
# Nøgler sættes i appens konfiguration og gives videre som miljøvariabler.
eval "$(/opt/py/bin/python - <<'P'
import json, shlex
try: o = json.load(open('/data/options.json'))
except OSError: o = {}
names = {'google_maps_api_key': 'GOOGLE_MAPS_API_KEY', 'cesium_ion_token': 'CESIUM_ION_TOKEN', 'opensky_client_id': 'OPENSKY_CLIENT_ID',
         'opensky_client_secret': 'OPENSKY_CLIENT_SECRET', 'firms_map_key': 'FIRMS_MAP_KEY'}
for k, v in names.items():
    if o.get(k): print(f'export {v}={shlex.quote(str(o[k]))}')
P
)"
mkdir -p /data/gev-cache /data/gev-logs && chown -R node:node /data/gev-cache /data/gev-logs
ln -sfn /data/gev-cache /gev/.gev-cache; ln -sfn /data/gev-logs /gev/.gev-logs
if [ -n "$GOOGLE_MAPS_API_KEY$CESIUM_ION_TOKEN" ]; then echo "Bygger kortet med dine nøgler ..."; /build.sh; chown -R node:node /gev/dist /gev/node_modules/.vite-temp; fi
export HOME=/tmp npm_config_update_notifier=false
cd /gev && HOST=127.0.0.1 PORT=4173 setpriv --reuid=node --regid=node --init-groups npx vite preview &
cd /app && JWC_STATIC=/app/static /opt/py/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port 8099 --no-access-log --no-server-header --no-proxy-headers &
# Stopper én af dem, stopper appen, så Home Assistant genstarter begge.
wait -n
exit 1
