"""MQTT: jarvis_world/command (ind) og jarvis_world/status (ud). Samme hvidliste som alt andet."""
import asyncio
import json
import logging
import os

import aiomqtt
import httpx

log = logging.getLogger("jwc.mqtt")


class Mqtt:
    def __init__(self, dispatch):
        self.dispatch, self.connected, self.error = dispatch, False, None

    async def _broker(self) -> dict | None:
        if os.getenv("JWC_MQTT_HOST"):
            return {"host": os.environ["JWC_MQTT_HOST"], "port": int(os.getenv("JWC_MQTT_PORT", "1883"))}
        token = os.getenv("SUPERVISOR_TOKEN")
        if not token:
            return None
        async with httpx.AsyncClient(timeout=10) as c:
            r = await c.get("http://supervisor/services/mqtt", headers={"Authorization": f"Bearer {token}"})
            return r.json().get("data") if r.status_code == 200 else None

    async def run(self):
        while True:
            try:
                b = await self._broker()
                if not b:
                    self.error = "Ingen MQTT-broker fundet"
                    await asyncio.sleep(300)
                    continue
                async with aiomqtt.Client(b["host"], b["port"], username=b.get("username"), password=b.get("password"),
                                          identifier="jarvis_world", will=aiomqtt.Will("jarvis_world/status", "offline", 1, True)) as c:
                    await c.publish("jarvis_world/status", "online", 1, True)
                    await c.subscribe("jarvis_world/command")
                    self.connected, self.error = True, None
                    async for m in c.messages:
                        if m.retain:
                            continue
                        try:
                            d = json.loads(m.payload)
                            await self.dispatch.run(str(d.get("action")), d.get("target"), "MQTT")
                        except (ValueError, AttributeError):
                            log.warning("Ugyldig MQTT-besked afvist")
            except asyncio.CancelledError:
                raise
            except Exception as err:
                self.error = type(err).__name__
                log.warning("MQTT: %s", err)
            self.connected = False
            await asyncio.sleep(30)
