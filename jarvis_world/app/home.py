"""Læser husets status og rejseplanen fra Home Assistant. Styrer intet."""
from datetime import datetime

from . import places
from .ha import HomeAssistant

BAD = {"unavailable", "unknown", None, ""}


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
