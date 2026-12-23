"""Datakilder. Hver kilde har fast vært, egen cachetid og oplyst kildeangivelse.

Der oprettes aldrig erstatningsdata: mangler et felt, sendes null videre.
"""
import csv
import io
import json
import logging
import math
import os
import re
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from itertools import zip_longest
from urllib.parse import quote, urlencode, urlsplit

import httpx
from defusedxml import ElementTree

from . import VERSION
from .cache import Cache, SourceError

log = logging.getLogger("jwc.sources")
DR_WORLD = "https://www.dr.dk/nyheder/service/feeds/udland"
MAX_BYTES = 30 * 1024 * 1024


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


class Sources:
    def __init__(self, opts: dict, cache: Cache):
        self.o, self.c = opts, cache
        contact = opts["contact"] or "privat Home Assistant-installation"
        self.http = httpx.AsyncClient(timeout=20, follow_redirects=True, headers={
            "User-Agent": f"jarvis-world-command-center/{VERSION} ({contact})"})
        self._opensky_token = (None, 0.0)
        self._test_base = os.getenv("JWC_TEST_UPSTREAM", "")  # kun til automatiske test

    async def _get(self, url: str, **kw) -> bytes:
        if self._test_base:
            p = urlsplit(url)
            url = f"{self._test_base}/{p.netloc}{p.path}" + (f"?{p.query}" if p.query else "")
        async with self.http.stream("GET", url, **kw) as r:
            if r.status_code != 200:
                ra = r.headers.get("retry-after") or r.headers.get("x-rate-limit-retry-after-seconds") or ""
                wait = float(ra) if ra.isdigit() else (300 if r.status_code == 429 else 30)
                raise SourceError(f"HTTP {r.status_code}", wait)
            buf = bytearray()
            async for chunk in r.aiter_bytes():
                buf += chunk
                if len(buf) > MAX_BYTES:
                    raise SourceError("Svaret er for stort")
            return bytes(buf)

    async def _json(self, url: str, **kw):
        return json.loads(await self._get(url, **kw))

    # ---------- Fly ----------
    async def aircraft_near(self, lat: float, lon: float, nm: int) -> dict:
        lat, lon, nm = round(lat, 1), round(lon, 1), max(10, min(int(nm), 250))

        async def fetch():
            d = await self._json(f"https://api.adsb.lol/v2/lat/{lat}/lon/{lon}/dist/{nm}")
            now = d.get("now", time.time() * 1000)
            now = now / 1000 if now > 1e11 else now
            return [self._adsb(a, now) for a in d.get("ac") or [] if _num(a.get("lat")) is not None]

        return await self.c.get(f"adsb:{lat}:{lon}:{nm}", 10, fetch, source="adsb.lol", max_stale=120)

    @staticmethod
    def _adsb(a: dict, now: float) -> dict:
        ground = a.get("alt_baro") == "ground"
        geom, baro = _num(a.get("alt_geom")), _num(a.get("alt_baro"))
        alt = geom if geom is not None else baro
        gs, rate = _num(a.get("gs")), _num(a.get("baro_rate"))
        return {
            "id": a["hex"].strip("~").lower(), "cs": (a.get("flight") or "").strip() or None,
            "reg": a.get("r"), "type": a.get("t"), "lat": a["lat"], "lon": a["lon"],
            "alt": 0 if ground else (round(alt * 0.3048) if alt is not None else None), "ground": ground,
            "kmh": round(gs * 1.852) if gs is not None else None, "hdg": _num(a.get("track")),
            "vs": round(rate * 0.00508, 1) if rate is not None else None,
            "t": round(now - (_num(a.get("seen_pos")) or 0), 1), "src": "adsb.lol",
            "mlat": bool(a.get("mlat")), "country": None,
        }

    async def _opensky_headers(self) -> dict:
        cid, sec = self.o["opensky_client_id"], self.o["opensky_client_secret"]
        if not (cid and sec):
            return {}
        tok, exp = self._opensky_token
        if not tok or time.time() > exp - 60:
            r = await self.http.post(
                "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token",
                data={"grant_type": "client_credentials", "client_id": cid, "client_secret": sec})
            r.raise_for_status()
            d = r.json()
            tok = d["access_token"]
            self._opensky_token = (tok, time.time() + d.get("expires_in", 1800))
        return {"Authorization": f"Bearer {tok}"}

    @property
    def world_interval(self) -> int:
        # Et globalt opslag koster 4 af 400 daglige kreditter (4000 med gratis konto).
        return 90 if self.o["opensky_client_id"] and self.o["opensky_client_secret"] else 900

    async def aircraft_world(self) -> dict:
        async def fetch():
            d = await self._json("https://opensky-network.org/api/states/all", headers=await self._opensky_headers())
            out = []
            for s in d.get("states") or []:
                if s[5] is None or s[6] is None:
                    continue
                alt = s[13] if s[13] is not None else s[7]
                out.append({
                    "id": s[0], "cs": (s[1] or "").strip() or None, "reg": None, "type": None,
                    "lat": s[6], "lon": s[5], "alt": round(alt) if alt is not None else None,
                    "ground": bool(s[8]), "kmh": round(s[9] * 3.6) if s[9] is not None else None,
                    "hdg": s[10], "vs": s[11], "t": s[3] or s[4], "src": "OpenSky",
                    "mlat": s[16] == 2, "country": s[2]})
            return out
        return await self.c.get("opensky", self.world_interval, fetch, source="OpenSky Network", max_stale=1800)

    async def route(self, callsign: str) -> dict:
        cs = re.sub(r"[^A-Z0-9]", "", callsign.upper())[:10]

        async def fetch():
            try:
                d = await self._json(f"https://api.adsbdb.com/v0/callsign/{cs}")
            except SourceError as err:
                if "404" in str(err):
                    return None
                raise
            f = d.get("response", {}).get("flightroute") if isinstance(d.get("response"), dict) else None
            if not f:
                return None

            def port(p):
                return {"iata": p.get("iata_code"), "name": p.get("name"), "city": p.get("municipality"),
                        "lat": p.get("latitude"), "lon": p.get("longitude")}
            return {"airline": (f.get("airline") or {}).get("name"), "from": port(f["origin"]), "to": port(f["destination"])}
        return await self.c.get(f"route:{cs}", 6 * 3600, fetch, source="adsbdb")

    # ---------- Satellitter ----------
    GROUPS = {"stations": "stations", "visual": "visual", "starlink": "starlink", "gps": "gps-ops", "weather": "weather"}

    async def satellites(self, group: str) -> dict:
        name = self.GROUPS[group]

        async def fetch():
            d = await self._json(f"https://celestrak.org/NORAD/elements/gp.php?GROUP={name}&FORMAT=json", timeout=60)
            if not isinstance(d, list) or not d:
                raise SourceError("Tomt svar fra CelesTrak", 7200)
            return d
        # CelesTrak opdaterer hver 2. time og beder om, at man ikke henter oftere.
        return await self.c.get(f"gp:{name}", 3 * 3600, fetch, source="CelesTrak", persist=True, max_stale=7 * 86400)

    async def iss(self) -> dict:
        res = await self.satellites("stations")
        for f in res["data"]:
            if int(f["NORAD_CAT_ID"]) == 25544:
                return {**res, "data": f}
        raise SourceError("ISS mangler i data fra CelesTrak")

    # ---------- Skibe ----------
    async def ships(self, s: float, w: float, n: float, e: float) -> dict:
        s, w, n, e = math.floor(s * 2) / 2, math.floor(w * 2) / 2, math.ceil(n * 2) / 2, math.ceil(e * 2) / 2
        if n - s > 10:
            mid = (n + s) / 2
            s, n = mid - 5, mid + 5
        if (n - s) * (e - w) > 98:
            mid, half = (e + w) / 2, 98 / (n - s) / 2
            w, e = mid - half, mid + half

        async def fetch():
            d = await self._json(f"https://ais.openwaters.io/v1/vessels?bbox={s:.3f},{w:.3f},{n:.3f},{e:.3f}")
            out = []
            for f in d.get("features") or []:
                p, (lon, lat) = f["properties"], f["geometry"]["coordinates"][:2]
                if p.get("kind") != "vessel":
                    continue
                seen = datetime.fromisoformat(p["seen"].replace("Z", "+00:00")).timestamp()
                if time.time() - seen > 6 * 3600 and not self._test_base:
                    continue
                hd, sog = p.get("heading"), _num(p.get("sog"))
                out.append({
                    "id": p["mmsi"], "name": p.get("name") or None, "lat": lat, "lon": lon, "type": p.get("type"),
                    "kn": sog if sog is not None and sog < 102 else None, "cog": _num(p.get("cog")),
                    "hdg": hd if hd is not None and hd < 360 else None, "dest": p.get("destination") or None,
                    "eta": p.get("eta"), "len": p.get("length"), "beam": p.get("beam"), "imo": str(p["imo"]) if p.get("imo") else None, "flag": p.get("flag"), "status": p.get("nav_status"),
                    "t": seen, "src": p.get("source", "").split(":")[0]})
            return {"ships": out, "attribution": d.get("attribution", {}), "bbox": [s, w, n, e]}
        return await self.c.get(f"ais:{s}:{w}:{n}:{e}", 30, fetch, source="Open Waters AIS", max_stale=900)

    # ---------- Vejr ----------
    CURRENT = "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,cloud_cover,precipitation,is_day"

    async def weather_at(self, lat: float, lon: float) -> dict:
        lat, lon = round(lat, 2), round(lon, 2)

        async def fetch():
            d = await self._json("https://api.open-meteo.com/v1/forecast?" + urlencode({
                "latitude": lat, "longitude": lon, "current": self.CURRENT, "wind_speed_unit": "ms", "timezone": "auto"}))
            return {"current": d["current"], "timezone": d.get("timezone"), "offset": d.get("utc_offset_seconds")}
        return await self.c.get(f"wx:{lat}:{lon}", 900, fetch, source="Open-Meteo", max_stale=3 * 3600)

    async def sea_at(self, lat: float, lon: float) -> dict:
        lat, lon = round(lat, 2), round(lon, 2)

        async def fetch():
            d = await self._json("https://marine-api.open-meteo.com/v1/marine?" + urlencode({
                "latitude": lat, "longitude": lon, "current": "sea_surface_temperature,wave_height"}))
            return d["current"]
        return await self.c.get(f"sea:{lat}:{lon}", 3600, fetch, source="Open-Meteo Marine", max_stale=6 * 3600)

    async def grid(self, area: str) -> dict:
        if area == "norden":
            pts = [(la, lo) for la in (53, 54.5, 56, 57.5, 59, 61) for lo in (6, 8.5, 11, 13.5, 16, 18.5, 21)]
            ttl = 3600
        else:
            pts = [(la, lo) for la in range(-60, 76, 15) for lo in range(-180, 180, 20)]
            ttl = 3 * 3600

        async def fetch():
            d = await self._json("https://api.open-meteo.com/v1/forecast?" + urlencode({
                "latitude": ",".join(str(p[0]) for p in pts), "longitude": ",".join(str(p[1]) for p in pts),
                "current": "temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover", "wind_speed_unit": "ms"}), timeout=40)
            out = []
            for (la, lo), r in zip(pts, d if isinstance(d, list) else [d]):
                c = r.get("current", {})
                out.append({"lat": la, "lon": lo, "temp": _num(c.get("temperature_2m")), "wind": _num(c.get("wind_speed_10m")),
                            "dir": _num(c.get("wind_direction_10m")), "cloud": _num(c.get("cloud_cover")), "time": c.get("time")})
            return out
        return await self.c.get(f"grid:{area}", ttl, fetch, source="Open-Meteo", persist=True, max_stale=12 * 3600)

    async def radar(self) -> dict:
        async def fetch():
            d = await self._json("https://api.rainviewer.com/public/weather-maps.json")
            last = d["radar"]["past"][-1]
            if not re.fullmatch(r"/v2/radar/[\w]+", last["path"]):
                raise SourceError("Uventet radarsti")
            return {"time": last["time"], "path": last["path"]}
        return await self.c.get("radar", 300, fetch, source="RainViewer", max_stale=3600)

    async def aurora(self) -> dict:
        async def fetch():
            d = await self._json("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json")
            return {"forecast": d.get("Forecast Time"), "points": [p for p in d["coordinates"] if p[2] >= 3]}
        return await self.c.get("aurora", 600, fetch, source="NOAA SWPC", max_stale=6 * 3600)

    async def kp(self) -> dict:
        async def fetch():
            d = await self._json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json")
            last = d[-1]
            if isinstance(last, list):  # ældre format: rækker med overskrift
                return {"kp": float(last[1]), "time": last[0]}
            return {"kp": float(last["Kp"]), "time": last["time_tag"]}
        return await self.c.get("kp", 1800, fetch, source="NOAA SWPC", max_stale=12 * 3600)

    # ---------- Globale hændelser ----------
    async def quakes(self) -> dict:
        async def fetch():
            d = await self._json("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson")
            return [{"id": f["id"], "mag": f["properties"]["mag"], "place": f["properties"]["place"],
                     "t": f["properties"]["time"] / 1000, "url": f["properties"]["url"],
                     "lon": f["geometry"]["coordinates"][0], "lat": f["geometry"]["coordinates"][1],
                     "depth": f["geometry"]["coordinates"][2]} for f in d["features"]]
        return await self.c.get("quakes", 300, fetch, source="USGS", max_stale=6 * 3600)

    async def events(self, kind: str) -> dict:
        cat = {"storms": "severeStorms", "volcanoes": "volcanoes", "fires": "wildfires"}[kind]

        async def fetch():
            d = await self._json(f"https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category={cat}&days=30&limit=300", timeout=40)
            out = []
            for ev in d["events"]:
                pts = [g for g in ev["geometry"] if g["type"] == "Point"]
                if pts:
                    g = pts[-1]
                    out.append({"id": ev["id"], "title": ev["title"], "lon": g["coordinates"][0], "lat": g["coordinates"][1],
                                "date": g["date"], "track": [p["coordinates"][:2] for p in pts][-60:],
                                "url": (ev.get("sources") or [{}])[0].get("url")})
            return out
        return await self.c.get(f"eonet:{cat}", 1800, fetch, source="NASA EONET", persist=True, max_stale=86400)

    async def fires(self) -> dict:
        key = self.o["firms_map_key"]
        if not key:
            return await self.events("fires")

        async def fetch():
            raw = await self._get(f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{quote(key)}/VIIRS_NOAA20_NRT/world/1", timeout=60)
            rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8", "replace"))))
            if rows and "latitude" not in rows[0]:
                raise SourceError("NASA FIRMS afviste nøglen", 3600)
            rows.sort(key=lambda r: -float(r.get("frp") or 0))
            return [{"id": f"f{i}", "title": "Varmepunkt fra satellit", "lat": float(r["latitude"]), "lon": float(r["longitude"]),
                     "date": f"{r['acq_date']} {r['acq_time'].zfill(4)} UTC", "frp": float(r.get("frp") or 0), "track": [], "url": None}
                    for i, r in enumerate(rows[:3000])]
        return await self.c.get("firms", 3 * 3600, fetch, source="NASA FIRMS", persist=True)

    # ---------- Søgning ----------
    async def geocode(self, q: str) -> dict:
        q = q.strip()[:80]

        async def fetch():
            d = await self._json("https://geocoding-api.open-meteo.com/v1/search?" + urlencode({"name": q, "count": 6, "language": "da"}))
            return [{"name": r["name"], "region": r.get("admin1"), "country": r.get("country"), "lat": r["latitude"],
                     "lon": r["longitude"], "tz": r.get("timezone"), "code": r.get("feature_code", "")} for r in d.get("results") or []]
        return await self.c.get(f"geo:{q.lower()}", 30 * 86400, fetch, source="Open-Meteo Geocoding")

    # ---------- Nyheder ----------
    DR = "https://www.dr.dk/nyheder/service/feeds/"
    V2 = "https://www.version2.dk/rss"
    # Google Nyheder er fravalgt: den afviste ofte (HTTP 429) og gav mest norske medier.
    # "adresse|mønster" beholder kun historier, hvor overskrift eller resumé passer på mønstret.
    NEWS = {
        "verden": ("Verden", [DR + "udland"]),
        "danmark": ("Danmark", [DR + "indland"]),
        "bornholm": ("Bornholm", [DR + "regionale/bornholm", "https://via.ritzau.dk/rss/short-messages/latest?publisherId=90799"]),
        "teknologi": ("Teknologi", [V2, DR + "viden"]),
        "ai": ("AI", [V2 + r"|\bAI\b|kunstig intelligens|chatbot|sprogmodel", DR + r"viden|\bAI\b|kunstig intelligens|chatbot"]),
        "okonomi": ("Økonomi", [DR + "penge"]),
        "rejser": ("Rejser", ["https://standby.dk/feed/"]),
        "f1": ("Formel 1", [DR + r"sporten|formel 1|\bF1\b|grand prix", "https://feeds.bbci.co.uk/sport/formula1/rss.xml|^(?!.*podcast)"]),
        "dart": ("Dart", [DR + r"sporten|\bdart", "https://feeds.bbci.co.uk/sport/darts/rss.xml|^(?!.*podcast)"]),
        "vejr": ("Vejr", [DR + "vejret"]),
    }
    FEED_NAMES = {"www.dr.dk": "DR", "www.version2.dk": "Version2", "www.aljazeera.com": "Al Jazeera", "standby.dk": "Standby", "feeds.bbci.co.uk": "BBC", "via.ritzau.dk": "Bornholms Politi"}
    PERIODS = {"1h": 1, "24h": 24, "7d": 168, "30d": 720}

    async def _feed(self, spec: str) -> list[dict]:
        url, _, want = spec.partition("|")
        src = self.FEED_NAMES[urlsplit(url).netloc]

        async def fetch():
            root = ElementTree.fromstring(await self._get(url))
            out = []
            for it in root.iter("item"):
                title, link = (it.findtext("title") or "").strip(), (it.findtext("link") or "").strip()
                if not title or not link.startswith("http"):
                    continue
                try:
                    ts = parsedate_to_datetime(it.findtext("pubDate") or "").timestamp()
                except (ValueError, TypeError):
                    continue
                desc = re.sub(r"<[^>]+>|&nbsp;", " ", it.findtext("description") or "")
                out.append({"title": title, "url": link, "t": ts, "source": src, "text": re.sub(r"\s+", " ", desc).strip()[:300]})
            return out
        items = (await self.c.get(f"rss:{url}", 600, fetch, source=src, max_stale=6 * 3600))["data"]
        return [i for i in items if re.search(want, f"{i['title']} {i['text']}", re.I)] if want else items

    async def world_month(self) -> list[dict]:
        """De seneste 30 dage fra Wikipedias dagsoversigt, hvor hvert punkt henviser til et navngivet medie."""
        today = datetime.now(timezone.utc)
        days = [today - timedelta(days=n) for n in range(30)]

        async def fetch():
            titles = "|".join(f"Portal:Current events/{d:%Y} {d:%B} {d.day}" for d in days)
            d = await self._json("https://en.wikipedia.org/w/api.php?" + urlencode({
                "action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main", "format": "json", "formatversion": 2, "titles": titles}), timeout=40)
            out = []
            for p in d["query"]["pages"]:
                if not p.get("missing"):
                    out += wiki_events(p["title"], p["revisions"][0]["slots"]["main"]["content"])
            if not out:
                raise SourceError("Tomt svar fra Wikipedia", 600)
            return sorted(out, key=lambda i: -i["t"])
        return (await self.c.get("wikimaaned", 6 * 3600, fetch, source="Wikipedia", persist=True, max_stale=3 * 86400))["data"]

    ABOUT = [DR + "udland", DR + "indland", DR + "penge", "https://www.aljazeera.com/xml/rss/all.xml", "https://standby.dk/feed/"]

    async def news_about(self, words: list[str]) -> list[dict]:
        """Nyheder, der nævner stedet: først aktuelle feeds, derefter de seneste 30 dage fra Wikipedia. Nyeste først."""
        rx = re.compile(r"(?<!\w)(" + "|".join(sorted({re.escape(w) for w in words if len(w) > 2}, key=len, reverse=True)) + ")", re.I)
        items, failed = [], 0
        for spec in self.ABOUT:
            try:
                items += await self._feed(spec)
            except SourceError:
                failed += 1
        try:
            items += await self.world_month()
        except SourceError:
            failed += 1
        if failed > len(self.ABOUT):
            raise SourceError("nyhedskilderne svarer ikke")
        cut, seen, out = time.time() - 30 * 86400, set(), []
        for i in sorted(items, key=lambda x: -x["t"]):
            key = re.sub(r"\W", "", i["title"].lower())[:60]
            if i["t"] >= cut and key not in seen and rx.search(f"{i['title']} {i['text']}"):
                seen.add(key)
                out.append(i)
        return out

    async def world_day(self) -> list[dict]:
        """Det seneste døgns verdensnyheder fra DR og Al Jazeera, skiftevis, så ingen af dem fylder det hele."""
        cut, feeds, failed = time.time() - 86400, [], 0
        for spec in (DR_WORLD, "https://www.aljazeera.com/xml/rss/all.xml"):
            try:
                found = sorted(await self._feed(spec), key=lambda x: -x["t"])
                feeds.append([i for i in found if i["t"] >= cut] or found[:5])
            except SourceError:
                failed += 1
        if failed == 2:
            raise SourceError("nyhedskilderne svarer ikke")
        seen, out = set(), []
        for i in (x for pair in zip_longest(*(f[:18] for f in feeds)) for x in pair if x):
            key = re.sub(r"\W", "", i["title"].lower())[:60]
            if key not in seen:
                seen.add(key)
                out.append(i)
        return out

    async def news(self, cat: str, period: str) -> dict:
        label, specs = self.NEWS[cat]
        items, errors = [], []
        for spec in specs:
            try:
                items += await self._feed(spec)
            except SourceError as err:
                errors.append(str(err))
        if not items and len(errors) == len(specs):
            raise SourceError("nyhedskilderne svarer ikke")
        cut, seen, out = time.time() - self.PERIODS[period] * 3600, set(), []
        # Små emner har ikke nyt hver dag. Så vises den seneste uge, og det siges tydeligt.
        widened = period == "24h" and sum(i["t"] >= cut for i in items) < 3 and any(i["t"] < cut for i in items)
        if widened:
            cut = time.time() - 168 * 3600
        for it in sorted(items, key=lambda x: -x["t"]):
            key = re.sub(r"\W", "", it["title"].lower())[:60]
            if it["t"] >= cut and key not in seen:
                seen.add(key)
                out.append(it)
        return {"category": cat, "label": label, "period": period, "items": out[:40], "widened": widened, "errors": errors, "fetched_at": time.time()}


def wiki_events(title: str, text: str) -> list[dict]:
    """Punkter med mindst ét navngivet medie. Overordnede punkter uden kilde er kun overskrifter og springes over."""
    try:
        day = datetime.strptime(title.split("/", 1)[1], "%Y %B %d").replace(hour=12, tzinfo=timezone.utc).timestamp()
    except (IndexError, ValueError):
        return []
    out = []
    for line in text.splitlines():
        m = re.match(r"^\*+\s*(.+)$", line)
        if not m:
            continue
        refs = re.findall(r"\[(https?://[^\s\]]+)\s+\(?'*([^\]]*?)'*\)?\]", m.group(1))
        if not refs:
            continue
        t = re.sub(r"\[https?://[^\]]+\]", "", m.group(1))
        t = re.sub(r"<ref.*?(/>|</ref>)|<!--.*?-->|\{\{[^{}]*\}\}", "", t)
        t = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", t).replace("'" * 3, "").replace("'" * 2, "")
        t = re.sub(r"\s+", " ", t).strip()
        if len(t) > 25:
            src = refs[0][1].strip("' ") or urlsplit(refs[0][0]).netloc
            out.append({"title": t[:300], "url": refs[0][0], "t": min(day, time.time()), "source": f"{src} via Wikipedia", "text": ""})
    return out


def yesterday(days: int = 1) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
