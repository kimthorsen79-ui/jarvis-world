FROM node:24-slim
ENV PUPPETEER_SKIP_DOWNLOAD=1 GEV_COMMIT=ffd7681239ae39d5937a8f438c713c06a8f23fac
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 python3-venv tini && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /opt/requirements.txt
RUN python3 -m venv /opt/py && /opt/py/bin/pip install --no-cache-dir -r /opt/requirements.txt
# Originalen hentes uændret og låst til én bestemt version.
WORKDIR /gev
RUN git init -q . && git remote add origin https://github.com/bilawalsidhu/gods-eye-view \
 && git fetch -q --depth 1 origin "$GEV_COMMIT" && git checkout -q FETCH_HEAD && test "$(git rev-parse HEAD)" = "$GEV_COMMIT" \
 && npm ci --no-audit --no-fund && rm -rf .git
COPY build.sh run.sh /
RUN chmod 755 /build.sh /run.sh && /build.sh && mkdir -p /gev/node_modules/.vite-temp && chown -R node:node /gev/dist /gev/node_modules/.vite-temp && chown node:node /gev
WORKDIR /app
COPY app ./app
# Håndgenkendelse (MediaPipe, Apache-2.0). Hentes ved installationen, så browseren ikke skal hente noget udefra. Forkert indhold stopper byggeriet.
RUN node --input-type=module -e 'import{createHash}from"crypto";import{mkdirSync,writeFileSync}from"fs";const n="https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/",d="/app/static/hands/";mkdirSync(d+"wasm",{recursive:true});for(const[f,u,h]of[["vision_bundle.mjs",n+"vision_bundle.mjs","841243fae6e875aabc14ee1578edb8ca3eb718aaa2914685dedb9ad198a5e43e"],["wasm/vision_wasm_internal.js",n+"wasm/vision_wasm_internal.js","67b4ad679449712b3711f2979a580f893980e05e6ccec74c89149094387ed8b4"],["wasm/vision_wasm_internal.wasm",n+"wasm/vision_wasm_internal.wasm","19a52123f13011bc106556d5c40f5deda922e01220ebb9acca9b2c7292bd0122"],["hand_landmarker.task","https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task","fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1"]]){const r=await fetch(u);if(!r.ok)throw Error(f+" HTTP "+r.status);const b=Buffer.from(await r.arrayBuffer());if(createHash("sha256").update(b).digest("hex")!==h)throw Error(f+": forkert indhold");writeFileSync(d+f,b)}'
COPY static ./static
EXPOSE 8099
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/run.sh"]
