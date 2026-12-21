#!/bin/sh
# Bygger originalen med en fast pladsholder, som porten erstatter med ingress-stien.
set -e
cd /gev
npx vite build --base=/__JWC_BASE__/ --logLevel warn
mv dist/__JWC_BASE__/cesium dist/cesium && rmdir dist/__JWC_BASE__
