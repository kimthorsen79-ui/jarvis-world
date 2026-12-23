#!/bin/bash
cd "$(dirname "$0")"; pkill -f fake_ha.py; pkill -f "app.main:app"; pkill -f "ingress:app"; sleep .5; mkdir -p /tmp/jd; cp options.test.json /tmp/jd/options.json; rm -rf /tmp/jd/cache /tmp/jd/usage.json /tmp/jd/approved.json
pkill -f wake_fake.py; python3 wake_fake.py &
python3 fake_ha.py >/tmp/fake.log 2>&1 &
sleep 2; cd ../jarvis_world
SUPERVISOR_TOKEN=test JWC_TEST_UPSTREAM=http://127.0.0.1:8123/up JWC_MQTT_HOST=127.0.0.1 NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost JWC_WAKE=127.0.0.1:10400 JWC_DATA=/tmp/jd JWC_STATIC=$PWD/static JWC_HA_REST=http://127.0.0.1:8123/api JWC_HA_WS=ws://127.0.0.1:8123/ws python3 -m uvicorn app.main:app --port 8099 --no-access-log >/tmp/app.log 2>&1 &
sleep 4
