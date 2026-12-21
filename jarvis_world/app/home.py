"""Læser husets status og rejseplanen fra Home Assistant. Styrer intet."""
import re
from datetime import datetime

from . import places
from .ha import HomeAssistant

BAD = {"unavailable", "unknown", None, ""}
# Temperaturer, der måler et apparat og ikke rummet.
NOT_ROOM = re.compile(r"cpu|processor|chip|vand|outdoor|udetemp|udend|water|frys|freez|køle|koele|fridge|server|disk|nas|gpu|batter|board|flow|ovn", re.I)
OPEN = ("window", "door", "opening", "garage_door")
ALARM = {"disarmed": "frakoblet", "armed_away": "tilkoblet, ude", "armed_home": "tilkoblet, hjemme", "armed_night": "tilkoblet, nat", "arming": "tilkobler", "pending": "afventer", "triggered": "UDLØST"}


class Home:
    def __init__(self, ha: HomeAssistant, opts: dict):
        self.ha, self.o = ha, opts

    def location(self) -> dict:
        c = self.ha.config
        lat = self.o["home_latitude"] or c.get("latitude")
        lon = self.o["home_longitude"] or c.get("longitude")
        return {"name": self.o["home_name"] or c.get("location_name") or "Hjem",
                "lat": lat, "lon": lon, "tz": c.get("time_zone", "Europe/Copenhagen")}

    def _all(self, domain: str):
        for eid, s in list(self.ha.states.items()):
            if eid.startswith(domain + ".") and not any(x in eid for x in self.o["home_exclude"]):
                yield eid, s, s.get("attributes", {})

    def _name(self, eid: str, s: dict) -> str:
        return self.ha.area_of.get(eid) or s.get("attributes", {}).get("friendly_name") or eid

    def _value(self, key: str):
        s = self.ha.states.get(self.o[key]) if self.o[key] else None
        if not s or s["state"] in BAD:
            return None
        try:
            v = float(s["state"])
        except ValueError:
            return None
        return {"value": v, "unit": s["attributes"].get("unit_of_measurement"), "updated": s.get("last_updated")}

    def summary(self) -> dict:
        rooms, heating = [], 0
        for eid, s, a in self._all("climate"):
            if a.get("current_temperature") is not None:
                active = a.get("hvac_action") == "heating"
                heating += active
                rooms.append({"name": self._name(eid, s), "temp": a["current_temperature"],
                              "target": a.get("temperature"), "heating": active})
        openings, smoke = [], []
        for eid, s, a in self._all("binary_sensor"):
            dc = a.get("device_class")
            if s["state"] in BAD:
                continue
            if dc in ("window", "door", "opening", "garage_door"):
                openings.append({"name": a.get("friendly_name", eid), "kind": "vindue" if dc == "window" else "dør", "open": s["state"] == "on"})
            elif dc == "smoke":
                smoke.append({"name": self._name(eid, s), "on": s["state"] == "on"})
        batteries = []
        for eid, s, a in self._all("sensor"):
            if a.get("device_class") == "battery" and s["state"] not in BAD:
                try:
                    batteries.append({"name": a.get("friendly_name", eid), "level": round(float(s["state"]))})
                except ValueError:
                    continue
        batteries.sort(key=lambda b: b["level"])
        players = [{"name": self._name(e, s), "state": s["state"], "title": a.get("media_title"), "artist": a.get("media_artist")}
                   for e, s, a in self._all("media_player")
                   if self.ha.platform_of.get(e) == "sonos" and s["state"] not in BAD]
        people = list(self._all("person"))
        weather = next(({"state": s["state"], **{k: a.get(k) for k in ("temperature", "humidity", "wind_speed", "wind_speed_unit", "wind_bearing")}}
                        for _, s, a in self._all("weather") if s["state"] not in BAD), None)
        return {
            "connected": self.ha.connected, "rooms": sorted(rooms, key=lambda r: r["name"]), "heating": heating,
            "openings": openings, "smoke": smoke, "batteries_low": [b for b in batteries if b["level"] < 20], "batteries_total": len(batteries),
            "alarms": [{"name": a.get("friendly_name", e), "state": s["state"]} for e, s, a in self._all("alarm_control_panel")],
            "sonos": players, "people_home": sum(s["state"] == "home" for _, s, _ in people), "people_total": len(people), "weather": weather,
            "power": self._value("power_entity"), "energy_today": self._value("energy_today_entity"),
            "price": self._value("price_entity"), "cost_today": self._value("cost_today_entity"), "water": self._value("water_entity"),
        }

    def floors(self) -> list[dict]:
        """Etager og rum til det skematiske husbillede. Kun rum med noget at vise."""
        rooms: dict[str, dict] = {}

        def room(eid):
            name = self.ha.area_of.get(eid)
            return rooms.setdefault(name, {"name": name, "temp": None, "target": None, "heating": False, "lights": 0, "open": 0}) if name in self.ha.floor_of else None
        for eid, s, a in self._all("climate"):
            r = room(eid)
            if r and a.get("current_temperature") is not None:
                r.update(temp=a["current_temperature"], target=a.get("temperature"), heating=r["heating"] or a.get("hvac_action") == "heating")
        for eid, s, a in self._all("sensor"):
            if a.get("device_class") == "temperature" and not NOT_ROOM.search(f"{eid} {a.get('friendly_name', '')}") and s["state"] not in BAD and a.get("unit_of_measurement") == "°C" and self.ha.area_of.get(eid):
                r = room(eid)
                if r and r["temp"] is None:
                    try:
                        r["temp"] = v if -20 < (v := float(s["state"])) < 33 else None
                    except ValueError:
                        pass
        for eid, s, a in self._all("light"):
            r = room(eid)
            if r and s["state"] == "on" and not a.get("entity_id"):  # grupper tælles ikke med
                r["lights"] += 1
        for eid, s, a in self._all("binary_sensor"):
            if a.get("device_class") in OPEN and s["state"] == "on" and (r := room(eid)):
                r["open"] += 1
        out = [{"name": f["name"], "level": f["level"], "rooms": sorted((r for r in rooms.values() if self.ha.floor_of[r["name"]] == k and (r["temp"] is not None or r["lights"] or r["open"])), key=lambda r: r["name"])}
               for k, f in self.ha.floors.items() if f.get("level") is not None]
        return sorted((f for f in out if f["rooms"]), key=lambda f: -f["level"])

    def security(self) -> dict:
        """Sikkerhed, kun læsning. Kameraer er husets egne; billederne hentes først, når visningen er åben."""
        s = self.summary()
        now, events = datetime.now().astimezone(), []
        missing = sum(1 for _, x, a in self._all("binary_sensor") if a.get("device_class") in (*OPEN, "smoke") and x["state"] in BAD)
        for eid, x, a in [*self._all("binary_sensor"), *self._all("alarm_control_panel")]:
            dc, at = a.get("device_class"), x.get("last_changed")
            if x["state"] in BAD or not at or not (dc in (*OPEN, "smoke") or eid.startswith("alarm")):
                continue
            t = datetime.fromisoformat(at)
            if (now - t).total_seconds() > 86400:
                continue
            word = {"on": "røg", "off": "ingen røg"}.get(x["state"]) if dc == "smoke" else {"on": "åbnet", "off": "lukket"}.get(x["state"]) if dc else ALARM.get(x["state"], x["state"])
            events.append({"text": f"{a.get('friendly_name', eid)}: {word}", "t": t.isoformat()})
        events.sort(key=lambda e: e["t"], reverse=True)
        cams = [{"id": e, "name": a.get("friendly_name", e)} for e, x, a in self._all("camera") if x["state"] not in BAD]
        return {k: s[k] for k in ("connected", "alarms", "smoke", "openings")} | {"missing": missing, "events": events[:7], "cameras": sorted(cams, key=lambda c: c["name"])}

    async def trip(self) -> dict | None:
        """Rejseplanen læses fra det eksisterende rejse-dashboard, så der kun er én sandhed."""
        if not self.o["trip_dashboard"]:
            return None
        cfg = await self.ha.call("lovelace/config", url_path=self.o["trip_dashboard"])
        plan = next((t["variables"]["rejse"] for t in cfg.get("button_card_templates", {}).values()
                     if isinstance(t.get("variables", {}).get("rejse"), dict)), None)
        if not plan:
            return None
        flights, sights = [], {}
        for day in plan.get("dage", []):
            for p in day.get("plan", []):
                spot = places.match(p.get("kort") or p.get("tekst", ""))
                if p.get("type") == "forslag" and spot:
                    sights[spot["key"]] = spot
                if p.get("type") == "fly" and " til " in p.get("tekst", ""):
                    a, _, b = p.get("detalje", "").partition("→")
                    flights.append({"no": p["tekst"].split()[0], "dep": p.get("tid"), "arr": p.get("slut"),
                                    "from": places.match(a), "to": places.match(b)})
        hotels = [{"name": h["navn"], "from": h["fra"], "to": h["til"], "confirmed": bool(h.get("bekraeftet")),
                   "status": h.get("status"), "note": h.get("note"), "place": places.match(h["navn"])} for h in plan.get("hoteller", [])]
        return {"title": self.o["trip_title"] or plan.get("titel"), "departure": plan["afrejse"], "home": plan.get("hjemme"),
                "flights": flights, "hotels": hotels, "sights": list(sights.values()),
                "days": [{"date": d["dato"], "title": d["titel"], "place": d["sted"]} for d in plan.get("dage", [])],
                "ferry": [places.as_dict("ronne_havn"), places.as_dict("ystad")], "airport": places.as_dict("cph")}


def countdown(iso: str) -> str:
    left = datetime.fromisoformat(iso) - datetime.now().astimezone()
    if left.total_seconds() <= 0:
        return "Rejsen er begyndt"
    return f"{left.days} dage og {left.seconds // 3600} timer til afrejse"
