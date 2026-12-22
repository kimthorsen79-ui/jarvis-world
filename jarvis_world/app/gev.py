"""Port til den uændrede God's Eye View-app, som kun lytter lokalt i containeren.

Originalen forventer at ligge i roden af et websted. Home Assistant lægger den under en
ingress-sti, så vi (1) erstatter den faste byggebase, (2) tilføjer to eksterne scripts og
(3) tillader visning i Home Assistants egen ramme. Originalens kode ændres ikke.
"""
import logging
import os
import re
import time
from collections import deque

import httpx
from fastapi import Request, Response
from starlette.background import BackgroundTask
from starlette.responses import JSONResponse, StreamingResponse

from . import VERSION

log = logging.getLogger("jwc.gev")
ORIGIN = os.getenv("JWC_GEV", "http://127.0.0.1:4173")
BASE = b"/__JWC_BASE__"
INGRESS = re.compile(r"^/api/hassio_ingress/[\w-]+$")
REWRITE = ("text/html", "javascript", "text/css", "application/manifest+json", "image/svg+xml")
HOP = {"connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "x-frame-options", "server", "date"}
DROP = {"host", "origin", "referer", "connection", "accept-encoding", "cookie", "authorization", "content-length", "transfer-encoding"}


class GodsEye:
    def __init__(self, src, home):
        self.src, self.home = src, home
        self.http = httpx.AsyncClient(base_url=ORIGIN, timeout=httpx.Timeout(90, connect=5), trust_env=False,
                                      limits=httpx.Limits(max_connections=200))
        self.cache: dict[tuple, tuple] = {}
        self.tracks: dict[int, deque] = {}
        self.ok = False

    async def check(self) -> bool:
        try:
            self.ok = (await self.http.get("/logo.svg", timeout=4)).status_code == 200
        except httpx.HTTPError:
            self.ok = False
        return self.ok

    # ---------- Skibe: AISStream lukker 31/12-2026 og udsteder ikke nøgler ----------
    async def vessels(self, request: Request) -> Response:
        if request.url.path.startswith("/api/vessels/track"):
            mmsi = request.query_params.get("mmsi", "")
            if not re.fullmatch(r"\d{5,10}", mmsi):
                return JSONResponse({"error": "mmsi query param required", "samples": []}, 400)
            return JSONResponse({"mmsi": mmsi, "samples": list(self.tracks.get(int(mmsi), [])),
                                 "source": "Open Waters AIS (samlet siden start)", "retainedSec": 21600})
        h = self.home.location()
        try:
            res = await self.src.ships(h["lat"] - 3, h["lon"] - 6, h["lat"] + 3, h["lon"] + 6)
        except Exception as err:
            return JSONResponse({"rows": [], "source": "Open Waters AIS", "status": "down", "error": str(err), "refreshing": True}, 503)
        rows, now = [], time.time()
        for s in res["data"]["ships"]:
            iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(s["t"]))
            rows.append({"lat": s["lat"], "lon": s["lon"], "name": s["name"] or f"MMSI {s['id']}", "mmsi": str(s["id"]), "imo": s.get("imo"),
                         "type": str(s["type"]) if s["type"] is not None else None, "destination": s["dest"], "length": s["len"], "beam": s.get("beam"),
                         "speed": s["kn"], "course": s["cog"], "heading": s["hdg"], "last_position_UTC": iso, "last_position_epoch": int(s["t"])})
            tr = self.tracks.setdefault(s["id"], deque(maxlen=240))
            if not tr or tr[-1]["t"] < int(s["t"]):
                tr.append({"lat": s["lat"], "lon": s["lon"], "t": int(s["t"])})
        if len(self.tracks) > 5000:
            alive = {s["id"] for s in res["data"]["ships"]}
            self.tracks = {k: v for k, v in self.tracks.items() if k in alive}
        newest = max((r["last_position_epoch"] for r in rows), default=None)
        return JSONResponse({
            "rows": rows, "source": "Open Waters AIS", "countScope": "configured-region", "status": "stale" if res["stale"] else "live",
            "error": res.get("error"), "refreshing": False,
            "newestPositionAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(newest)) if newest else None,
            "lastMessageAt": int(res["fetched_at"] * 1000), "silentForMs": int((now - res["fetched_at"]) * 1000),
            "reconnectAttempt": 0, "nextAttemptAt": None, "staleAfterMs": 900000, "watchdog": "armed"}, headers={"Cache-Control": "no-store"})

    # ---------- Alt andet ----------
    async def proxy(self, request: Request) -> Response:
        path = request.url.path
        if path.startswith("/api/vessels"):
            return await self.vessels(request)
        if path.startswith("/api/setup/keys") and request.method != "GET":
            return JSONResponse({"error": "Nøgler sættes i appens konfiguration i Home Assistant."}, 403)
        # Andre websteder må ikke bruge porten; ingress sender altid browserens egen oprindelse.
        if request.headers.get("sec-fetch-site") == "cross-site" and request.headers.get("sec-fetch-mode") != "navigate":
            return Response(status_code=403)
        prefix = request.headers.get("x-ingress-path", "")
        prefix = prefix if INGRESS.match(prefix) else ""
        key = (path, prefix)
        hit = self.cache.get(key)
        if hit and request.method == "GET":
            return self._text(*hit, request)
        headers = {k: v for k, v in request.headers.items() if k not in DROP and not k.startswith(("x-", "sec-fetch"))}
        if not os.path.splitext(path)[1] or path.endswith((".html", ".js", ".css")):
            # Originalens ETag kender ikke portens tilføjelser, så "uændret" ville give en gammel side.
            for k in ("if-none-match", "if-modified-since"):
                headers.pop(k, None)
        headers |= {"Host": "localhost:4173", "Accept-Encoding": "identity"}
        if request.method != "GET" or "origin" in request.headers:
            headers["Origin"] = "http://localhost:4173"
        if "sec-fetch-site" in request.headers:
            headers["Sec-Fetch-Site"] = request.headers["sec-fetch-site"]
        try:
            up = await self.http.send(self.http.build_request(request.method, httpx.URL(path=path, **({"query": request.url.query.encode()} if request.url.query else {})), headers=headers,
                                                              content=await request.body() if request.method not in ("GET", "HEAD") else None), stream=True)
        except httpx.HTTPError as err:
            return Response(f"God's Eye View starter eller svarer ikke ({type(err).__name__}).", 502, media_type="text/plain; charset=utf-8")
        kind = up.headers.get("content-type", "")
        out = {k: v for k, v in up.headers.items() if k not in HOP}
        if "content-security-policy" in out:
            out["content-security-policy"] = out["content-security-policy"].replace("frame-ancestors 'none'", "frame-ancestors 'self'")
        if up.status_code == 200 and request.method == "GET" and not path.startswith("/api/") and any(t in kind for t in REWRITE):
            body = (await up.aread()).replace(BASE, prefix.encode())
            out.pop("etag", None)
            out.pop("last-modified", None)
            if "text/html" in kind:
                out["cache-control"] = "no-store"
            await up.aclose()
            if "text/html" in kind:
                tags = f'<script src="{prefix}/jarvis/static/shim.js?v={VERSION}" data-base="{prefix}"></script>'
                body = body.replace(b"<head>", b"<head>" + tags.encode(), 1).replace(
                    b"</head>", f'<link rel="stylesheet" href="{prefix}/jarvis/static/bridge.css?v={VERSION}"><script type="module" src="{prefix}/jarvis/static/bridge.js?v={VERSION}"></script><script type="module" src="{prefix}/jarvis/static/hands.js?v={VERSION}"></script></head>'.encode(), 1)
                body = re.sub(rb'(href|src)="/(?!/|api/hassio_ingress)', rb'\1="' + prefix.encode() + b"/", body)
            elif "/assets/" in path and len(self.cache) < 900:
                self.cache[key] = (body, out)
            return self._text(body, out, request)
        return StreamingResponse(up.aiter_bytes(), up.status_code, out, background=BackgroundTask(up.aclose))

    @staticmethod
    def _text(body: bytes, headers: dict, request: Request) -> Response:
        return Response(body, 200, headers)
