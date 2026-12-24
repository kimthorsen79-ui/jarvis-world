"""Mellemled, der kun kan læse fra Home Assistant.

Sikkerheden ligger i formen: der findes præcis to spørgsmål til Home Assistant, og begge er faste tekster herunder.
Intet fra den, der spørger, sendes videre. Derfor kan mellemleddet ikke lokkes til at styre noget.
Kun Pythons eget bibliotek bruges. Adgangen til Home Assistant forlader aldrig dette program.
"""
import hashlib
import hmac
import json
import os
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from types import MappingProxyType

# Skabelonen læser kun, hvilken enhed og integration hver entitet hører til. Titler på integrationer hentes ikke, for de kan indeholde mailadresser.
MAP = """{%- set ns = namespace(m=[], e=[]) -%}{%- for s in states -%}{%- set c = config_entry_id(s.entity_id) -%}
{%- set ns.m = ns.m + [[s.entity_id, device_id(s.entity_id), c]] -%}{%- if c and c not in ns.e -%}{%- set ns.e = ns.e + [c] -%}{%- endif -%}{%- endfor -%}
{%- set o = namespace(x=[]) -%}{%- for c in ns.e -%}{%- set o.x = o.x + [[c, config_entry_attr(c, 'domain'), config_entry_attr(c, 'state') | string]] -%}{%- endfor -%}
{{ {'map': ns.m, 'entries': o.x} | to_json }}"""
QUESTIONS = MappingProxyType({
    "states": ("GET", "/states", None),
    "map": ("POST", "/template", json.dumps({"template": MAP}).encode()),
})

# Kun tekniske slags. Personer, placering, kalendere, lister, tekster, samtaler og billeder findes ikke i svaret.
DOMAINS = frozenset({"light", "switch", "sensor", "binary_sensor", "climate", "media_player", "fan", "cover", "update", "button", "event", "assist_satellite", "vacuum", "siren",
                     "lock", "alarm_control_panel", "camera", "number", "select"})
SAFETY = frozenset({"lock", "alarm_control_panel", "siren", "camera"})
SAFETY_CLASS = frozenset({"smoke", "gas", "carbon_monoxide", "heat", "safety", "tamper", "door", "window", "lock", "opening", "garage_door", "motion", "occupancy", "presence"})
NUMBERS = frozenset({"battery", "humidity", "temperature", "signal_strength", "data_size", "data_rate", "duration"})  # kun disse tal vises
MAX = 20_000_000


class Upstream(Exception):
    """Home Assistant kunne ikke læses. Teksten er fast, så intet hemmeligt kan slippe ud i en fejl."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None  # ellers kunne adgangen blive sendt til en anden adresse


def transport(base: str, token: str):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)

    def ask(name: str) -> bytes:
        method, path, body = QUESTIONS[name]
        req = urllib.request.Request(base + path, data=body, method=method, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        try:
            with opener.open(req, timeout=20) as r:
                data = r.read(MAX + 1)
        except Exception:
            raise Upstream from None
        if len(data) > MAX:
            raise Upstream
        return data
    return ask


def simplify(states: list, mapping: dict | None) -> dict:
    where = {m[0]: (m[1], m[2]) for m in (mapping or {}).get("map", []) if isinstance(m, list) and len(m) == 3}
    out, hidden = [], 0
    for s in states:
        eid, a, raw = str(s.get("entity_id", "")), s.get("attributes") or {}, s.get("state")
        domain, cls = eid.split(".")[0], a.get("device_class")
        if domain not in DOMAINS:
            hidden += 1
            continue
        safety = domain in SAFETY or cls in SAFETY_CLASS
        device, entry = where.get(eid, (None, None))
        row = {"id": eid, "kind": domain, "state": raw if raw in ("unavailable", "unknown") else "ok" if raw not in (None, "") else "unknown", "safety": safety, "group": isinstance(a.get("entity_id"), (list, tuple)),
               "device": device, "entry": entry, "at": (s.get("last_reported") or s.get("last_updated")) if domain == "sensor" and not safety else None}  # tidspunkter kan afsløre, hvornår nogen er hjemme
        if isinstance(cls, str):
            row["class"] = cls
        if not safety and row["state"] == "ok" and domain == "sensor" and cls in NUMBERS:
            try:
                row["value"] = float(raw)
            except ValueError:
                pass
        out.append(row)  # navne, tænd/sluk, låst/ulåst, alarmens tilstand og alle andre oplysninger udelades
    entries = [{"id": e[0], "domain": e[1], "state": str(e[2]).rsplit(".", 1)[-1].lower()} for e in (mapping or {}).get("entries", []) if isinstance(e, list) and len(e) == 3]
    return {"entities": out, "entries": entries, "mapped": mapping is not None, "hidden": hidden}


class Reader:
    """Al logik uden netværk, så den kan testes for sig."""
    PATHS = ("/v1/health", "/v1/snapshot")

    def __init__(self, ask, key: str, clock=time.time, every: float = 30):
        if len(key) < 32:
            raise ValueError("Læsenøglen skal være på mindst 32 tegn")
        self._ask, self._key, self._clock, self._every = ask, hashlib.sha256(key.encode()).digest(), clock, every
        self._lock, self._last, self._tried, self._bad = threading.Lock(), None, -1e18, []

    def _snapshot(self) -> dict | None:
        """Home Assistant spørges højst hvert 30. sekund, uanset hvor tit nogen spørger mellemleddet, og også når det fejler."""
        with self._lock:
            now = self._clock()
            if now - self._tried < self._every:
                return self._last
            self._tried, self._last = now, None
            try:
                states = json.loads(self._ask("states"))
                if not isinstance(states, list):
                    return None
                try:
                    mapping = json.loads(self._ask("map"))
                    mapping = mapping if isinstance(mapping, dict) else None
                except (Upstream, ValueError):
                    mapping = None  # uden administratoradgang mangler kortet. Så siges det, i stedet for at gætte
                self._last = {"taken": now, **simplify([s for s in states if isinstance(s, dict)], mapping)}
            except (Upstream, ValueError):
                self._last = None
            return self._last

    def handle(self, method: str, target: str, auth: str | None, has_body: bool) -> tuple[int, dict]:
        now = self._clock()
        self._bad = [t for t in self._bad if now - t < 60]
        if len(self._bad) >= 10:
            return 429, {"error": "for mange forkerte forsøg"}
        given = auth[7:] if isinstance(auth, str) and auth.startswith("Bearer ") else ""
        if not hmac.compare_digest(hashlib.sha256(given.encode()).digest(), self._key):
            self._bad.append(now)
            return 401, {"error": "ingen adgang"}
        if method != "GET":
            return 405, {"error": "her kan kun læses"}
        if has_body or target not in self.PATHS:
            return 404, {"error": "findes ikke"}
        snap = self._snapshot()
        if target == "/v1/health":
            return 200, {"reader": "ok", "home_assistant": "ok" if snap else "svarer ikke", "mapped": bool(snap and snap["mapped"])}
        return (200, snap) if snap else (503, {"error": "INGEN DATA"})


def handler(reader: Reader):
    class Handler(BaseHTTPRequestHandler):
        timeout, server_version, sys_version = 10, "reader", ""

        def _do(self):
            has_body = self.headers.get("Content-Length", "0") != "0" or "Transfer-Encoding" in self.headers
            code, body = reader.handle(self.command, self.path, self.headers.get("Authorization"), has_body)
            data = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            for k, v in (("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(data))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"), ("Connection", "close")):
                self.send_header(k, v)
            self.end_headers()
            self.close_connection = True
            if self.command != "HEAD":
                self.wfile.write(data)

        do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = _do

        def log_message(self, *a):
            pass  # adresser og nøgler skrives ikke i loggen
    return Handler


def main():
    options = json.loads(open("/data/options.json", encoding="utf-8").read())
    ask = transport("http://supervisor/core/api", os.environ.pop("SUPERVISOR_TOKEN"))
    ThreadingHTTPServer(("0.0.0.0", 8790), handler(Reader(ask, options["reader_key"]))).serve_forever()


if __name__ == "__main__":
    main()
