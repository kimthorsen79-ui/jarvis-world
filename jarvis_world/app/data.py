"""Data til JARVIS-kernens visninger. Læser kun. Hvert svar siger, om kilden mangler, i stedet for at gætte."""
import asyncio
import re
import time
from collections import deque
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from . import home as home_mod
from .cache import SourceError

TZ = ZoneInfo("Europe/Copenhagen")
DAYS = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"]
MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"]
SKY = {"clear-night": "klart", "cloudy": "overskyet", "fog": "tåget", "hail": "hagl", "lightning": "torden", "lightning-rainy": "torden og regn",
       "partlycloudy": "let skyet", "pouring": "kraftig regn", "rainy": "regn", "snowy": "sne", "snowy-rainy": "slud", "sunny": "sol",
       "windy": "blæsende", "windy-variant": "blæsende og skyet", "exceptional": "usædvanligt vejr"}
CARRIERS = re.compile(r"\b(postnord|gls|dao|bring|dhl|ups|fedex|instabox|budbee|din pakke|your parcel|your package|forsendelse|track ?(&|and|og) ?trace)\b", re.I)
BILLS = re.compile(r"\b(faktura|regning|betalingsservice|kvittering|abonnement|invoice|forfald\w*|rykker|girokort)\b", re.I)
BAD = {"unavailable", "unknown", None, ""}


def now() -> datetime:
    return datetime.now(TZ)


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def nice(v: float, d: int = 0) -> str:
    return f"{v:.{d}f}".replace(".", ",")


def day_name(d: date) -> str:
    diff = (d - now().date()).days
    return {0: "i dag", 1: "i morgen", -1: "i går"}.get(diff) or (f"på {DAYS[d.weekday()]}" if 1 < diff < 7 else f"den {d.day}. {MONTHS[d.month - 1]}")


def clock(t: str) -> str:
    """Lokal tid på stedet, både fra 11:30 og 2027-01-11T11:30+01:00."""
    return (t.split("T")[1] if "T" in t else t)[:5].replace(":", ".")


def listed(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " og " + parts[-1] if parts else ""


class Data:
    def __init__(self, ha, home, src, opts):
        self.ha, self.home, self.src, self.o = ha, home, src, opts
        self.mails: deque = deque(maxlen=40)  # kun i hukommelsen; skrives aldrig til disk

    def state(self, eid: str) -> dict | None:
        s = self.ha.states.get(eid)
        return s if s and s["state"] not in BAD else None

    def name(self, eid: str) -> str:
        return self.ha.states.get(eid, {}).get("attributes", {}).get("friendly_name", eid)

    # ---------- Kalender ----------
    async def calendar(self, days: int = 7, work: bool = False) -> dict:
        ids = [c for c in self.o["work_calendars" if work else "calendars"] if c in self.ha.states]
        if not ids:
            return {"connected": False, "events": [], "days": days}
        start = now().replace(hour=0, minute=0, second=0, microsecond=0)
        res = await self.ha.service("calendar", "get_events", {"start_date_time": start.isoformat(), "end_date_time": (start + timedelta(days=days)).isoformat()},
                                    {"entity_id": ids}, response=True)
        out = []
        for cal, v in res["response"].items():
            for e in v["events"]:
                whole = len(e["start"]) == 10
                a = datetime.fromisoformat(e["start"])
                b = datetime.fromisoformat(e["end"])
                a, b = (a.replace(tzinfo=TZ), b.replace(tzinfo=TZ)) if whole else (a.astimezone(TZ), b.astimezone(TZ))
                out.append({"title": e["summary"], "start": a.isoformat(), "end": b.isoformat(), "all_day": whole, "place": e.get("location"), "calendar": self.name(cal)})
        out.sort(key=lambda e: (e["start"], not e["all_day"]))
        return {"connected": True, "events": out, "days": days, "from": start.isoformat(), "calendars": [self.name(i) for i in ids]}

    def on_day(self, cal: dict, d: date) -> list[dict]:
        a = datetime(d.year, d.month, d.day, tzinfo=TZ)
        b = a + timedelta(days=1)
        return [e for e in cal["events"] if datetime.fromisoformat(e["start"]) < b and datetime.fromisoformat(e["end"]) > a]

    def say_day(self, cal: dict, d: date) -> str:
        if not cal["connected"]:
            return "Kalenderen er ikke forbundet."
        ev = self.on_day(cal, d)
        who = day_name(d)
        if not ev:
            return f"Der står ikke noget i kalenderen {who}."
        parts = [e["title"] if e["all_day"] or datetime.fromisoformat(e["start"]).date() != d else f"{e['title']} klokken {datetime.fromisoformat(e['start']):%H.%M}" for e in ev[:5]]
        more = f" Og {len(ev) - 5} mere." if len(ev) > 5 else ""
        return f"{who[0].upper()}{who[1:]}: {listed(parts)}.{more}"

    # ---------- Vejr ----------
    async def weather(self) -> dict:
        eid = self.o["weather_entity"] or next((e for e, s in self.ha.states.items() if e.startswith("weather.") and s["state"] not in BAD), None)
        s = self.state(eid) if eid else None
        if not s:
            raise SourceError("Vejret svarer ikke lige nu")
        a = s["attributes"]
        k = 1 / 3.6 if a.get("wind_speed_unit") == "km/h" else 1
        day, hour = await asyncio.gather(*(self.ha.service("weather", "get_forecasts", {"type": t}, {"entity_id": eid}, response=True) for t in ("daily", "hourly")))

        def row(f):
            return {"t": datetime.fromisoformat(f["datetime"]).astimezone(TZ).isoformat(), "sky": f["condition"], "text": SKY.get(f["condition"], f["condition"]),
                    "temp": f.get("temperature"), "low": f.get("templow"), "rain": f.get("precipitation"),
                    "wind": round(f["wind_speed"] * k) if f.get("wind_speed") is not None else None,
                    "gust": round(f["wind_gust_speed"] * k) if f.get("wind_gust_speed") is not None else None}
        return {"place": self.home.location()["name"], "source": a.get("attribution"), "updated": s.get("last_updated"),
                "now": {"sky": s["state"], "text": SKY.get(s["state"], s["state"]), "temp": a.get("temperature"), "humidity": a.get("humidity"),
                        "wind": round((a.get("wind_speed") or 0) * k), "bearing": a.get("wind_bearing")},
                "days": [row(f) for f in day["response"][eid]["forecast"][:6]], "hours": [row(f) for f in hour["response"][eid]["forecast"][:24]]}

    def say_weather(self, w: dict, ahead: int = 0) -> str:
        f = next((d for d in w["days"] if datetime.fromisoformat(d["t"]).date() == now().date() + timedelta(days=ahead)), None)
        if ahead == 0:
            n = w["now"]
            text = f"I {w['place']} er det {nice(n['temp'])} grader og {n['text']}, med {n['wind']} meter i sekundet."
            return text + (f" Der ventes {nice(f['rain'], 1)} millimeter nedbør i dag." if f and (f["rain"] or 0) >= .5 else "")
        if not f:
            return "Så langt frem rækker vejrudsigten ikke."
        who = day_name(now().date() + timedelta(days=ahead))
        rain = f" og {nice(f['rain'], 1)} millimeter nedbør" if (f["rain"] or 0) >= .5 else " og tørt"
        gust = f", med vindstød op til {f['gust']} meter i sekundet" if (f["gust"] or 0) >= 14 else ""
        return f"{who[0].upper()}{who[1:]} bliver det {f['text']}, mellem {nice(f['low'])} og {nice(f['temp'])} grader{rain}{gust}."

    # ---------- Energi ----------
    async def energy(self) -> dict:
        p = self.state(self.o["price_entity"]) if self.o["price_entity"] else None
        prices = []
        if p:
            for r in [*(p["attributes"].get("raw_today") or []), *(p["attributes"].get("raw_tomorrow") or [])]:
                if num(r.get("price")) is not None:
                    prices.append({"t": str(r["hour"]), "price": round(float(r["price"]), 3)})
        use = []
        pe = self.o["power_entity"]
        if pe:
            try:
                st = await self.ha.call("recorder/statistics_during_period", start_time=(now() - timedelta(hours=24)).isoformat(), statistic_ids=[pe], period="hour", types=["mean"])
                use = [{"t": datetime.fromtimestamp(x["start"] / 1000, TZ).isoformat(), "w": round(x["mean"])} for x in st.get(pe, []) if x.get("mean") is not None]
            except (RuntimeError, TimeoutError):
                pass
        whole = {pe, *self.o["home_exclude"]}
        top = []
        for e, s in self.ha.states.items():
            a, v = s.get("attributes", {}), num(s["state"])
            v = v * 1000 if v and a.get("unit_of_measurement") == "kW" else v
            if a.get("device_class") == "power" and v and v >= 1 and not any(x and (x in e) for x in whole) and not re.search(r"forbrug|samlet|watts_live|charger", e):
                top.append({"name": re.sub(r" (elektrisk effekt|power|effekt( rå)?)$", "", re.sub(r"\s*\(.*?\)", "", a.get("friendly_name", e)), flags=re.I), "w": round(v)})
        val = {k: self._val(self.o[k]) for k in ("power_entity", "energy_today_entity", "price_entity", "cost_today_entity", "cost_hour_entity", "cost_month_entity", "water_entity", "heat_entity")}
        et = val["energy_today_entity"]
        if et and et["unit"] == "Wh":
            val["energy_today_entity"] = {"value": et["value"] / 1000, "unit": "kWh"}
        return {"prices": prices, "usage": use, "top": sorted(top, key=lambda x: -x["w"])[:7], "power": val["power_entity"], "today": val["energy_today_entity"], "price": val["price_entity"],
                "cost_today": val["cost_today_entity"], "cost_hour": val["cost_hour_entity"], "cost_month": val["cost_month_entity"],
                "water": val["water_entity"], "heat": val["heat_entity"]}

    def _val(self, eid):
        s = self.state(eid) if eid else None
        v = num(s["state"]) if s else None
        return None if v is None else {"value": v, "unit": s["attributes"].get("unit_of_measurement")}

    def say_energy(self, e: dict) -> str:
        parts = []
        if e["power"]:
            parts.append(f"Huset bruger {nice(e['power']['value'] / 1000, 1)} kilowatt lige nu")
        if e["price"]:
            parts.append(f"strømmen koster {nice(e['price']['value'], 2)} kroner per kilowatttime")
        text = " og ".join(parts) + "." if parts else "Jeg har ingen energimålinger lige nu."
        t0 = now().replace(minute=0, second=0, microsecond=0)
        ahead = [p for p in e["prices"] if t0 <= datetime.fromisoformat(p["t"]) < t0 + timedelta(hours=24)]
        if ahead:
            best = min(ahead, key=lambda p: p["price"])
            at = datetime.fromisoformat(best["t"]).astimezone(TZ)
            text += f" Billigst {day_name(at.date())} klokken {at:%H}, {nice(best['price'], 2)} kroner."
        return text

    # ---------- Hus ----------
    def house(self) -> dict:
        h = self.home.summary()
        floors = self.home.floors()
        return {**h, "floors": floors, "lights_on": sum(r["lights"] for f in floors for r in f["rooms"])}

    def say_security(self, s: dict) -> str:
        if not s["connected"]:
            return "Home Assistant er ikke forbundet."
        smoke = [x["name"] for x in s["smoke"] if x["on"]]
        opened = [o["name"] for o in s["openings"] if o["open"]]
        return " ".join([f"Røgalarm aktiv: {listed(smoke)}!" if smoke else "Ingen røg." if s["smoke"] else "Røgalarmerne svarer ikke.",
                         *[f"{a['name']} er {home_mod.ALARM.get(a['state'], a['state'])}." for a in s["alarms"]],
                         f"Åbent lige nu: {listed(opened[:4])}." if opened else "Alle døre og vinduer med føler er lukket."])

    def say_house(self, h: dict) -> str:
        if not h["connected"]:
            return "Home Assistant er ikke forbundet."
        opened = [o["name"] for o in h["openings"] if o["open"]]
        smoke = [s["name"] for s in h["smoke"] if s["on"]]
        parts = [f"Røgalarm aktiv: {listed(smoke)}!" if smoke else None,
                 (f"Åbent lige nu: {listed(opened[:4])}." if opened else "Alle døre og vinduer med sensor er lukkede.") if h["openings"] else None,
                 f"{h['heating']} rum varmer op." if h["heating"] else None,
                 ("Ét batteri" if len(h["batteries_low"]) == 1 else f"{len(h['batteries_low'])} batterier") + " er under 20 procent." if h["batteries_low"] else None]
        return " ".join(p for p in parts if p) or "Huset melder intet særligt."

    # ---------- Musik ----------
    def music(self, allowed: list[dict]) -> dict:
        ok = {x["id"] for x in allowed}
        out = []
        for e, s in self.ha.states.items():
            if self.ha.platform_of.get(e) == "sonos" and e.startswith("media_player.") and s["state"] not in BAD:
                a = s["attributes"]
                out.append({"id": e if e in ok else None, "eid": e, "cover": str(a.get("entity_picture") or "").startswith("/api/media_player_proxy/"), "name": self.name(e), "state": s["state"], "title": a.get("media_title"), "artist": a.get("media_artist"),
                            "volume": a.get("volume_level"), "pos": a.get("media_position"), "dur": a.get("media_duration"), "at": a.get("media_position_updated_at")})
        return {"players": sorted(out, key=lambda p: (p["state"] != "playing", p["id"] is None, p["name"]))}

    def say_music(self, m: dict) -> str:
        on = [p for p in m["players"] if p["state"] == "playing"]
        return " ".join(f"{p['name']} spiller {p['title'] or 'uden titel'}{' med ' + p['artist'] if p['artist'] else ''}." for p in on[:3]) or "Der spiller ingen musik lige nu."

    # ---------- Opgaver ----------
    def lists(self) -> list[str]:
        return [t for t in self.o["todo_lists"] if t in self.ha.states]

    async def tasks(self) -> dict:
        ids = self.lists()
        if not ids:
            return {"connected": False, "lists": []}
        res = await self.ha.service("todo", "get_items", {"status": ["needs_action"]}, {"entity_id": ids}, response=True)
        return {"connected": True, "lists": [{"id": i, "name": self.name(i), "items": [{"uid": x["uid"], "text": x["summary"], "due": x.get("due")} for x in res["response"].get(i, {}).get("items", [])]} for i in ids]}

    def say_tasks(self, t: dict) -> str:
        if not t["connected"]:
            return "Der er ikke valgt nogen opgavelister."
        due = [i["text"] for li in t["lists"] for i in li["items"] if i["due"] and i["due"][:10] <= now().date().isoformat()]
        text = listed([f"{len(li['items'])} på {li['name']}" for li in t["lists"] if li["items"]])
        return (f"Åbne opgaver: {text}." if text else "Opgavelisterne er tomme.") + (f" Forfalder nu: {listed(due[:3])}." if due else "")

    # ---------- Mail, pakker og regninger ----------
    def on_mail(self, d: dict):
        head = d.get("headers") or {}
        self.mails = deque([m for m in self.mails if m["uid"] != str(d.get("uid"))], maxlen=40)
        self.mails.appendleft({"uid": str(d.get("uid")), "from": str(d.get("sender") or "")[:160], "subject": str(d.get("subject") or "(uden emne)")[:240],
                               "at": str(d.get("date") or "") or now().isoformat(), "important": any("high" in str(v).lower() or str(v).startswith("1") for k, v in head.items() if k.lower() in ("importance", "x-priority")),
                               "text": str(d.get("text") or "")[:4000]})

    def mail(self) -> dict:
        on = any(p == "imap" for p in self.ha.platform_of.values())
        pub = [{k: v for k, v in m.items() if k != "text"} for m in self.mails]
        return {"connected": on, "mails": pub, "parcels": [m for m in pub if CARRIERS.search(m["from"] + " " + m["subject"])],
                "bills": [m for m in pub if BILLS.search(m["subject"])]}

    def say_mail(self, m: dict) -> str:
        if not m["connected"]:
            return "Mail er ikke forbundet endnu, så jeg kan ikke se mails eller pakker."
        n = len(m["mails"])
        return f"{n} mails er kommet ind, siden jeg startede. " + (f"Den nyeste er {m['mails'][0]['subject']}." if n else "") if n else "Der er ikke kommet nye mails, siden jeg startede."

    def say_parcels(self, m: dict) -> str:
        if not m["connected"]:
            return self.say_mail(m)
        return f"{len(m['parcels'])} mails handler om pakker. Den nyeste er {m['parcels'][0]['subject']}." if m["parcels"] else "Der er ingen nye mails om pakker."

    # ---------- Rejse ----------
    async def travel(self) -> dict:
        t = await self.home.trip()
        if not t:
            return {"connected": False}
        spot = next((h["place"] for h in t["hotels"] if h.get("place")), None)
        wx = None
        if spot:
            try:
                c = (await self.src.weather_at(spot["lat"], spot["lon"]))["data"]["current"]
                wx = {"place": spot.get("name"), "temp": c["temperature_2m"], "wind": c["wind_speed_10m"]}
            except (SourceError, KeyError):
                pass
        return {"connected": True, **t, "flights": [{**f, "date": (f["dep"] or "")[:10] if "T" in (f["dep"] or "") else None, "dep": clock(f["dep"]) if f["dep"] else None, "arr": clock(f["arr"]) if f["arr"] else None} for f in t["flights"]], "weather": wx}

    def say_travel(self, t: dict) -> str:
        if not t["connected"]:
            return "Der er ikke valgt et rejse-dashboard."
        text = f"{t['title'].replace(' //', ',')}: {home_mod.countdown(t['departure'])}."
        if t["flights"]:
            f = t["flights"][0]
            text += f" Første fly er {f['no']}" + (f" klokken {clock(f['dep'])}" if f["dep"] else "") + "."
        waiting = sum(not h["confirmed"] for h in t["hotels"])
        if waiting:
            text += f" {waiting} af {len(t['hotels'])} hoteller er ikke bekræftet i planen."
        return text + (f" Lige nu er der {nice(t['weather']['temp'])} grader ved {t['weather']['place']}." if t["weather"] else "")

    # ---------- Arbejde ----------
    async def executive(self) -> dict:
        cal = await self.calendar(2, work=True)
        kpi = []
        for e in self.o["kpi_entities"]:
            s = self.state(e)
            kpi.append({"name": self.name(e), "value": s["state"] if s else None, "unit": s["attributes"].get("unit_of_measurement") if s else None})
        return {"calendar": cal, "kpi": kpi, "ai": bool(self.o["ai_task_entity"])}

    def say_executive(self, x: dict) -> str:
        if not x["calendar"]["connected"]:
            return "Executive mode. Der er ikke forbundet en arbejdskalender eller salgstal endnu, men jeg kan opsummere dokumenter og skrive statusmails."
        return "Executive mode. " + self.say_day(x["calendar"], now().date())


# ---------- Dokumenter: læses i hukommelsen og gemmes ikke ----------
def read_document(name: str, body: bytes) -> str:
    import io
    import zipfile
    low = name.lower()
    try:
        if low.endswith(".pdf"):
            from pypdf import PdfReader
            text = "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(body)).pages[:60])
        elif low.endswith(".docx"):
            from defusedxml import ElementTree
            with zipfile.ZipFile(io.BytesIO(body)) as z:
                if z.getinfo("word/document.xml").file_size > 30_000_000:
                    raise SourceError("Dokumentet er for stort")
                root = ElementTree.fromstring(z.read("word/document.xml"))
            w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            text = "\n".join("".join(t.text or "" for t in p.iter(w + "t")) for p in root.iter(w + "p"))
        elif low.endswith((".txt", ".md", ".csv")):
            text = body.decode("utf-8", "replace")
        else:
            raise SourceError("Jeg kan læse PDF, Word (.docx), tekst og CSV")
    except SourceError:
        raise
    except Exception as err:
        raise SourceError(f"Dokumentet kunne ikke læses ({type(err).__name__})") from err
    if len(text.strip()) < 20:
        raise SourceError("Jeg fandt ingen tekst i dokumentet. Måske er det en scanning")
    return text[:60000]


STARTED = time.time()
