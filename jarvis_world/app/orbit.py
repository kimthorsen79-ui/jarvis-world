"""ISS-passager over hjemmet, beregnet med SGP4 ud fra baneelementer fra CelesTrak."""
import math
from datetime import datetime, timedelta, timezone

from sgp4 import omm
from sgp4.api import Satrec, jday

RE = 6378.137
F = 1 / 298.257223563


def satrec(fields: dict) -> Satrec:
    sat = Satrec()
    omm.initialize(sat, {k: str(v) for k, v in fields.items()})
    return sat


def _jd(t: datetime):
    return jday(t.year, t.month, t.day, t.hour, t.minute, t.second + t.microsecond / 1e6)


def gmst(jd: float) -> float:
    d = jd - 2451545.0
    return math.radians((280.46061837 + 360.98564736629 * d) % 360)


def sun_vector(jd: float):
    n = jd - 2451545.0
    g = math.radians((357.528 + 0.9856003 * n) % 360)
    lam = math.radians((280.460 + 0.9856474 * n + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    eps = math.radians(23.439 - 4e-7 * n)
    return (math.cos(lam), math.cos(eps) * math.sin(lam), math.sin(eps) * math.sin(lam))


def look(sat: Satrec, t: datetime, lat: float, lon: float):
    """Højde over horisonten, azimut, solhøjde og om ISS er solbelyst."""
    jd, fr = _jd(t)
    err, r, _ = sat.sgp4(jd, fr)
    if err:
        return None
    theta = gmst(jd + fr) + math.radians(lon)
    phi = math.radians(lat)
    c = 1 / math.sqrt(1 - F * (2 - F) * math.sin(phi) ** 2)
    obs = (RE * c * math.cos(phi) * math.cos(theta), RE * c * math.cos(phi) * math.sin(theta),
           RE * c * (1 - F) ** 2 * math.sin(phi))
    d = [r[i] - obs[i] for i in range(3)]

    def topo(v):
        s = math.sin(phi) * math.cos(theta) * v[0] + math.sin(phi) * math.sin(theta) * v[1] - math.cos(phi) * v[2]
        e = -math.sin(theta) * v[0] + math.cos(theta) * v[1]
        z = math.cos(phi) * math.cos(theta) * v[0] + math.cos(phi) * math.sin(theta) * v[1] + math.sin(phi) * v[2]
        n = math.sqrt(s * s + e * e + z * z)
        return math.degrees(math.asin(z / n)), math.degrees(math.atan2(e, -s)) % 360

    el, az = topo(d)
    sun = sun_vector(jd + fr)
    sun_el, _ = topo(sun)
    along = sum(r[i] * sun[i] for i in range(3))
    perp = math.sqrt(max(0, sum(x * x for x in r) - along * along))
    return el, az, sun_el, along > 0 or perp > RE


def passes(fields: dict, lat: float, lon: float, start: datetime | None = None,
           hours: int = 48, min_el: float = 10, limit: int = 6) -> list[dict]:
    sat = satrec(fields)
    t = start or datetime.now(timezone.utc)
    end, step = t + timedelta(hours=hours), timedelta(seconds=20)
    out, cur = [], None
    while t < end and len(out) < limit:
        res = look(sat, t, lat, lon)
        if res and res[0] >= min_el:
            el, az, sun_el, lit = res
            if cur is None:
                cur = {"start": t.isoformat(), "start_az": round(az), "max_el": el, "max_at": t.isoformat(), "visible": False}
            if el > cur["max_el"]:
                cur["max_el"], cur["max_at"] = el, t.isoformat()
            cur["visible"] = cur["visible"] or (lit and sun_el < -6)
            cur["end"], cur["end_az"] = t.isoformat(), round(az)
        elif cur:
            cur["max_el"] = round(cur["max_el"])
            out.append(cur)
            cur = None
        t += step
    return out
