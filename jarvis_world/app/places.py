"""Generelle steder, som navigation og rejseruten kan slå op. Ingen private data."""
PLACES = {
    "ronne_havn": ("Rønne Havn", 55.0985, 14.6905, "Europe/Copenhagen", ["rønne havn"]),
    "ystad": ("Ystad", 55.4270, 13.8260, "Europe/Stockholm", ["ystad"]),
    "cph": ("Københavns Lufthavn", 55.6179, 12.6560, "Europe/Copenhagen", ["københavns lufthavn", "kastrup", "copenhagen airport", "københavn cph"]),
    "saw": ("Istanbul Sabiha Gökçen", 40.8986, 29.3092, "Europe/Istanbul", ["sabiha", "istanbul", "saw"]),
    "auh": ("Zayed International Airport", 24.4534, 54.6404, "Asia/Dubai", ["zayed international", "abu dhabi auh"]),
    "abudhabi": ("Abu Dhabi", 24.4539, 54.3773, "Asia/Dubai", ["abu dhabi"]),
    "dubai": ("Dubai", 25.1972, 55.2744, "Asia/Dubai", ["dubai"]),
    "dxb": ("Dubai International Airport", 25.2528, 55.3644, "Asia/Dubai", ["dubai international", "dubai dxb", "dxb"]),
    "ritz": ("Ritz-Carlton Grand Canal", 24.4117, 54.4849, "Asia/Dubai", ["ritz"]),
    "atlantis": ("Atlantis The Palm", 25.1304, 55.1172, "Asia/Dubai", ["atlantis"]),
    "versace": ("Palazzo Versace Dubai", 25.2272, 55.3419, "Asia/Dubai", ["versace"]),
    "dubaimall": ("Dubai Mall", 25.1972, 55.2797, "Asia/Dubai", ["dubai mall", "dubai fountain"]),
    "globalvillage": ("Global Village", 25.0717, 55.3084, "Asia/Dubai", ["global village"]),
    "ferrariworld": ("Ferrari World", 24.4844, 54.6077, "Asia/Dubai", ["ferrari world"]),
    "goldengate": ("Golden Gate Bridge", 37.8199, -122.4783, "America/Los_Angeles", ["golden gate"]),
    "seaworld": ("SeaWorld Abu Dhabi", 24.4858, 54.6188, "Asia/Dubai", ["seaworld"]),
}


# Navne, som nyheder på engelsk bruger om stedet.
ALIASES = {"dubai": ["Emirates", "Emirati", "Emirater", "UAE"], "abu dhabi": ["Emirates", "Emirati", "Emirater", "UAE"], "københavn": ["Copenhagen"]}


def as_dict(key: str) -> dict:
    name, lat, lon, tz, _ = PLACES[key]
    return {"key": key, "name": name, "lat": lat, "lon": lon, "tz": tz}


def match(text: str) -> dict | None:
    """Det længste kendte navn vinder, så 'Dubai Mall' ikke bliver til 'Dubai'."""
    t = text.lower()
    best = max(((len(a), k) for k, p in PLACES.items() for a in p[4] if a in t), default=None)
    return as_dict(best[1]) if best else None
