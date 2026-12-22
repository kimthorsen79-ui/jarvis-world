"""Home Assistant-klient. Bruger appens egen Supervisor-token; den forlader aldrig serveren."""
import asyncio
import json
import logging
import os
from typing import Callable

import httpx
import websockets

log = logging.getLogger("jwc.ha")


class HomeAssistant:
    def __init__(self):
        self.token = os.getenv("SUPERVISOR_TOKEN", "")
        self.rest = os.getenv("JWC_HA_REST", "http://supervisor/core/api")
        self.ws_url = os.getenv("JWC_HA_WS", "ws://supervisor/core/websocket")
        self.connected = False
        self.states: dict[str, dict] = {}
        self.area_of: dict[str, str] = {}
        self.platform_of: dict[str, str] = {}
        self.config: dict = {}
        self.floors: dict[str, dict] = {}
        self.floor_of: dict[str, str] = {}
        self._ws = None
        self._id = 0
        self._pending: dict[int, asyncio.Future] = {}
        self._events: dict[int, str] = {}
        self._queues: dict[int, asyncio.Queue] = {}
        self.on_command: Callable | None = None
        self.on_state: Callable | None = None
        self.on_mail: Callable | None = None
        self.on_ready: Callable | None = None
        self.http = httpx.AsyncClient(timeout=60)

    async def run(self):
        delay = 2
        while True:
            try:
                await self._session()
                delay = 2
            except asyncio.CancelledError:
                raise
            except Exception as err:
                log.warning("Forbindelse til Home Assistant: %s", err)
            self.connected = False
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(ConnectionError("Home Assistant er ikke forbundet"))
            self._pending.clear()
            for q in self._queues.values():
                q.put_nowait(None)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 60)

    async def _session(self):
        async with websockets.connect(self.ws_url, max_size=64 * 1024 * 1024) as ws:
            json.loads(await ws.recv())
            await ws.send(json.dumps({"type": "auth", "access_token": self.token}))
            if json.loads(await ws.recv()).get("type") != "auth_ok":
                raise ConnectionError("Home Assistant afviste adgangen")
            self._ws, self._id, self._events = ws, 0, {}
            reader = asyncio.create_task(self._read(ws))
            try:
                await self._prime()
                self.connected = True
                if self.on_ready:
                    self.on_ready()
                log.info("Forbundet til Home Assistant (%d entities)", len(self.states))
                await reader
            finally:
                reader.cancel()
                self._ws = None

    async def _read(self, ws):
        async for raw in ws:
            msg = json.loads(raw)
            for m in msg if isinstance(msg, list) else [msg]:
                if m.get("type") == "result":
                    fut = self._pending.pop(m["id"], None)
                    if fut and not fut.done():
                        if m.get("success"):
                            fut.set_result(m.get("result"))
                        else:
                            fut.set_exception(RuntimeError(m.get("error", {}).get("message", "Fejl")))
                elif m.get("type") == "event":
                    self._event(m)

    def _event(self, m: dict):
        if m["id"] in self._queues:
            self._queues[m["id"]].put_nowait(m["event"])
            return
        kind, data = self._events.get(m["id"]), m["event"].get("data", {})
        if kind == "state_changed":
            if data.get("new_state"):
                self.states[data["entity_id"]] = data["new_state"]
            else:
                self.states.pop(data.get("entity_id"), None)
            if self.on_state and data.get("entity_id"):
                self.on_state(data["entity_id"], data.get("new_state"))
        elif kind == "imap_content" and self.on_mail:
            self.on_mail(data)
        elif kind == "jarvis_world_command" and self.on_command:
            asyncio.create_task(self.on_command(data))

    async def call(self, type_: str, timeout: float = 30, **payload):
        if not self._ws:
            raise ConnectionError("Home Assistant er ikke forbundet")
        self._id += 1
        ident = self._id
        fut = asyncio.get_running_loop().create_future()
        self._pending[ident] = fut
        if type_ == "subscribe_events":
            self._events[ident] = payload["event_type"]
        await self._ws.send(json.dumps({"id": ident, "type": type_, **payload}))
        try:
            return await asyncio.wait_for(fut, timeout)
        finally:
            self._pending.pop(ident, None)

    async def stream(self, type_: str, wait: float, /, **payload):
        """Hændelser fra én kørsel, fx en samtale. Lukkes den tidligt, stoppes kørslen også i Home Assistant."""
        if not self._ws:
            raise ConnectionError("Home Assistant er ikke forbundet")
        self._id += 1
        ident, ws = self._id, self._ws
        q = self._queues[ident] = asyncio.Queue()
        fut = self._pending[ident] = asyncio.get_running_loop().create_future()
        done = False
        try:
            await ws.send(json.dumps({"id": ident, "type": type_, **payload}))
            await asyncio.wait_for(fut, 15)
            while True:
                ev = await asyncio.wait_for(q.get(), wait)
                if ev is None:
                    raise ConnectionError("Home Assistant er ikke forbundet")
                done = ev.get("type") == "run-end"
                yield ev
                if done:
                    return
        finally:
            self._pending.pop(ident, None)
            self._queues.pop(ident, None)
            if not done and self._ws is ws:
                self._id += 1
                try:
                    await ws.send(json.dumps({"id": self._id, "type": "unsubscribe_events", "subscription": ident}))
                except websockets.ConnectionClosed:
                    pass

    async def _prime(self):
        self.states = {s["entity_id"]: s for s in await self.call("get_states")}
        self.config = await self.call("get_config")
        registry = await self.call("config/area_registry/list")
        areas = {a["area_id"]: a["name"] for a in registry}
        try:
            self.floors = {f["floor_id"]: f for f in await self.call("config/floor_registry/list")}
        except RuntimeError:
            self.floors = {}
        self.floor_of = {a["name"]: a.get("floor_id") for a in registry if a.get("floor_id") in self.floors}
        devices = {d["id"]: d.get("area_id") for d in await self.call("config/device_registry/list")}
        self.area_of, self.platform_of = {}, {}
        for e in await self.call("config/entity_registry/list"):
            area = e.get("area_id") or devices.get(e.get("device_id"))
            if area in areas:
                self.area_of[e["entity_id"]] = areas[area]
            self.platform_of[e["entity_id"]] = e.get("platform", "")
        await self.call("subscribe_events", event_type="state_changed")
        await self.call("subscribe_events", event_type="jarvis_world_command")
        await self.call("subscribe_events", event_type="imap_content")
        if self.on_state:
            for eid, s in list(self.states.items()):
                self.on_state(eid, s)

    async def fire(self, event_type: str, data: dict):
        await self.call("fire_event", event_type=event_type, event_data=data)

    async def service(self, domain: str, service: str, data: dict, target: dict | None = None,
                      response: bool = False, timeout: float = 60):
        # Fast regel: JARVIS sender aldrig mail. Beskeder går kun til Home Assistants mobilapp, og IMAP må kun læse.
        if domain in ("smtp", "google_mail") or (domain == "imap" and service != "fetch") or \
                (domain == "notify" and (service != "send_message" or self.platform_of.get((target or {}).get("entity_id")) != "mobile_app")):
            raise RuntimeError("JARVIS må ikke sende mail eller beskeder den vej")
        payload = {"domain": domain, "service": service, "service_data": data}
        if target:
            payload["target"] = target
        if response:
            payload["return_response"] = True
        return await self.call("call_service", timeout=timeout, **payload)

    @property
    def headers(self):
        return {"Authorization": f"Bearer {self.token}"}
