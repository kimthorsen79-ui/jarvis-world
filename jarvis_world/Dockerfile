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
COPY static ./static
EXPOSE 8099
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/run.sh"]
