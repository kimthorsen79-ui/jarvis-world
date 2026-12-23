"""Generelle steder, som navigation og rejseruten kan slå op. Ingen private data."""
import re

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


# Lande og store steder i nyheder: navn, bredde, længde og de ordstammer, som overskrifter på dansk og engelsk bruger.
# Slås op her først, fordi en almindelig stedsøgning kan ramme en by med samme navn (Usa i Japan, Georgia i USA).
COUNTRIES = [
    ("USA", 39.5, -98.4, "usa|amerikansk\\w*|trump\\w*|det hvide hus|pentagon|u\\.s\\.|united states|white house|washington"),
    ("Ukraine", 48.6, 31.2, "ukrain\\w*|zelenskyj?\\w*|kyiv|kiev"), ("Rusland", 58.0, 45.0, "rusland\\w*|russisk\\w*|putin\\w*|kreml|moskva|russia\\w*|moscow"),
    ("Kina", 35.0, 104.0, "kina\\w*|kinesisk\\w*|beijing|china|chinese"), ("Taiwan", 23.7, 121.0, "taiwan\\w*"), ("Japan", 36.5, 138.0, "japan\\w*"),
    ("Sydkorea", 36.4, 127.9, "sydkorea\\w*|south korea\\w*|seoul"), ("Nordkorea", 40.2, 127.2, "nordkorea\\w*|north korea\\w*"),
    ("Gaza", 31.42, 34.36, "gaza\\w*|hamas"), ("Vestbredden", 31.95, 35.25, "vestbredden|west bank"), ("Israel", 31.4, 35.0, "israel\\w*|netanyahu\\w*"),
    ("Libanon", 33.9, 35.8, "libanon\\w*|libanesisk\\w*|hizbollah|hezbollah|beirut|lebanon|lebanese"), ("Syrien", 35.0, 38.5, "syri\\w*|damaskus"),
    ("Iran", 32.5, 54.0, "iran\\w*|teheran|tehran"), ("Irak", 33.1, 43.7, "irak\\w*|iraq\\w*|bagdad"), ("Yemen", 15.6, 47.6, "yemen\\w*|houthi\\w*"),
    ("Saudi-Arabien", 24.0, 45.0, "saudi\\w*"), ("Qatar", 25.3, 51.2, "qatar\\w*|doha"), ("Emiraterne", 24.0, 54.0, "emirat\\w*|uae"), ("Jordan", 31.2, 36.5, "jordan(?:sk\\w*|ian)?"),
    ("Tyrkiet", 39.0, 35.2, "tyrk\\w*|erdogan\\w*|turkey|turkish"), ("Egypten", 26.8, 30.0, "egypt\\w*|cairo|kairo"), ("Libyen", 27.0, 17.0, "liby\\w*"),
    ("Tunesien", 34.0, 9.5, "tunesi\\w*|tunisia\\w*"), ("Algeriet", 28.0, 2.6, "algeri\\w*"), ("Marokko", 31.8, -6.5, "marokk\\w*|morocc\\w*"),
    ("Sydsudan", 7.3, 30.3, "sydsudan\\w*|south sudan\\w*"), ("Sudan", 15.6, 30.2, "sudan\\w*|darfur|khartoum"), ("Etiopien", 9.1, 40.5, "etiopi\\w*|ethiopia\\w*"),
    ("Somalia", 5.2, 46.2, "somali\\w*"), ("Kenya", 0.2, 37.9, "keny\\w*|nairobi"), ("Uganda", 1.4, 32.3, "uganda\\w*"), ("Rwanda", -1.9, 29.9, "rwand\\w*"),
    ("DR Congo", -2.9, 23.7, "congo\\w*"), ("Nigeria", 9.1, 8.7, "nigeria\\w*"), ("Mali", 17.6, -4.0, "mali(?:sk\\w*|an)?"), ("Niger", 17.6, 8.1, "niger"),
    ("Burkina Faso", 12.2, -1.6, "burkina\\w*"), ("Ghana", 7.9, -1.0, "ghan\\w*"), ("Mozambique", -18.7, 35.5, "mozambi\\w*"), ("Sydafrika", -30.6, 22.9, "sydafrik\\w*|south africa\\w*"),
    ("Afghanistan", 33.9, 67.7, "afghan\\w*|taliban|kabul"), ("Pakistan", 30.4, 69.3, "pakistan\\w*"), ("Indien", 21.0, 78.0, "indien|indisk\\w*|modi|new delhi|india|indian"),
    ("Bangladesh", 23.7, 90.4, "bangladesh\\w*|dhaka"), ("Sri Lanka", 7.9, 80.8, "sri lanka\\w*"), ("Nepal", 28.4, 84.1, "nepal\\w*"), ("Myanmar", 21.0, 96.0, "myanmar\\w*"),
    ("Thailand", 15.9, 101.0, "thai\\w*|bangkok"), ("Cambodja", 12.6, 105.0, "cambodj\\w*|cambodia\\w*"), ("Vietnam", 14.1, 108.3, "vietnam\\w*"),
    ("Filippinerne", 12.9, 121.8, "filippin\\w*|philippine\\w*|manila"), ("Indonesien", -2.5, 118.0, "indonesi\\w*|jakarta"), ("Malaysia", 4.2, 102.0, "malaysi\\w*"),
    ("Singapore", 1.35, 103.8, "singapore"), ("Australien", -25.3, 133.8, "australi\\w*|sydney"), ("New Zealand", -41.0, 174.0, "new zealand\\w*|newzealandsk\\w*"),
    ("Grønland", 70.0, -42.0, "grønland\\w*|grønlandsk\\w*|greenland\\w*|nuuk"), ("Færøerne", 62.0, -6.9, "færø\\w*"), ("Island", 64.9, -18.6, "island|islandsk\\w*|iceland\\w*|reykjavik"),
    ("Norge", 61.5, 9.0, "norge|norsk\\w*|oslo|norway|norwegian"), ("Sverige", 60.1, 15.5, "sverige\\w*|svensk\\w*|stockholm|sweden|swedish"), ("Finland", 62.5, 26.0, "finland|finsk\\w*|helsinki|finnish"),
    ("Danmark", 56.0, 9.6, "danmark|denmark|danish"), ("Tyskland", 51.1, 10.4, "tysk\\w*|berlin|german\\w*"), ("Frankrig", 46.6, 2.4, "frankrig|fransk\\w*|macron\\w*|paris|france|french"),
    ("Storbritannien", 53.5, -2.0, "storbritannien|britisk\\w*|england|engelsk\\w*|london|britain|british|uk"), ("Skotland", 56.8, -4.2, "skotland|skotsk\\w*|scotland|scottish"), ("Irland", 53.2, -7.9, "irland|irsk\\w*|dublin|ireland|irish"),
    ("Holland", 52.2, 5.4, "holland|hollandsk\\w*|nederland\\w*|amsterdam|dutch|netherlands"), ("Bruxelles", 50.85, 4.35, "bruxelles|nato\\w*|eu|eu-\\w+|von der leyen|brussels"), ("Belgien", 50.6, 4.6, "belgi\\w*"),
    ("Schweiz", 46.8, 8.2, "schweiz\\w*|genève|switzerland|swiss|geneva"), ("Østrig", 47.6, 14.1, "østrig\\w*|wien|austria\\w*|vienna"), ("Italien", 42.8, 12.6, "italien\\w*|rom|meloni\\w*|ital(?:y|ian)"),
    ("Vatikanet", 41.9, 12.45, "vatikan\\w*|pave\\w*|vatican|pope"), ("Spanien", 40.2, -3.6, "spanien|spansk\\w*|madrid|barcelona|spain|spanish"), ("Portugal", 39.6, -8.0, "portug\\w*|lissabon"),
    ("Polen", 52.1, 19.4, "polen|polsk\\w*|warszawa|poland|polish"), ("Tjekkiet", 49.8, 15.5, "tjekk\\w*|prag|czech"), ("Slovakiet", 48.7, 19.7, "slovak\\w*"), ("Ungarn", 47.2, 19.4, "ungar\\w*|orbán\\w*|hungar\\w*"),
    ("Rumænien", 45.9, 25.0, "rumæn\\w*|romania\\w*"), ("Bulgarien", 42.7, 25.5, "bulgar\\w*"), ("Serbien", 44.0, 20.9, "serb\\w*"), ("Kosovo", 42.6, 20.9, "kosov\\w*"), ("Grækenland", 39.1, 22.0, "græ[ks]\\w*|athen|greece|greek"),
    ("Moldova", 47.2, 28.5, "moldov\\w*"), ("Belarus", 53.7, 28.0, "belarus\\w*|hviderus\\w*|minsk"), ("Estland", 58.7, 25.5, "estland|estisk\\w*|estonia\\w*"), ("Letland", 56.9, 24.9, "letland|lettisk\\w*|latvia\\w*"), ("Litauen", 55.3, 23.9, "litau\\w*|lithuania\\w*"),
    ("Georgien", 42.2, 43.5, "georgien|georgisk\\w*|tbilisi"), ("Armenien", 40.2, 44.9, "armen\\w*"), ("Aserbajdsjan", 40.3, 47.7, "aserbajdsj\\w*|azerbaijan\\w*"), ("Kasakhstan", 48.0, 67.0, "kasakh\\w*|kazakh\\w*"),
    ("Canada", 56.1, -106.3, "canad\\w*|ottawa"), ("Mexico", 23.6, -102.5, "mexi[ck]\\w*"), ("Cuba", 21.6, -79.0, "cuba\\w*|havana"), ("Haiti", 19.0, -72.4, "haiti\\w*"), ("Guatemala", 15.7, -90.3, "guatemal\\w*"),
    ("Panama", 8.6, -80.0, "panama\\w*"), ("Venezuela", 7.0, -66.0, "venezuel\\w*|maduro\\w*|caracas"), ("Colombia", 4.0, -73.0, "colombia\\w*"), ("Ecuador", -1.4, -78.4, "ecuador\\w*"), ("Peru", -9.2, -75.0, "peru\\w*"),
    ("Brasilien", -10.0, -53.0, "brasil\\w*|brazil\\w*"), ("Argentina", -35.0, -65.0, "argentin\\w*|milei\\w*"), ("Chile", -33.0, -71.0, "chile\\w*"), ("Bolivia", -16.7, -64.7, "bolivia\\w*"),
]
_ALSO = {"amerika": "USA", "de forenede stater": "USA", "kongo": "DR Congo", "den demokratiske republik congo": "DR Congo", "england": "Storbritannien", "nederlandene": "Holland",
         "de forenede arabiske emirater": "Emiraterne", "gazastriben": "Gaza", "vatikanstaten": "Vatikanet", "hviderusland": "Belarus"}
_BY_NAME = {n.lower(): (n, a, b) for n, a, b, _ in COUNTRIES}
_IN_TEXT = [(re.compile(rf"(?<![\wæøå])(?:{rx})(?![\wæøå])", re.I), n) for n, _, _, rx in COUNTRIES]


def country(name: str) -> dict | None:
    """Et landenavn fra tabellen, som sted på kloden."""
    hit = _BY_NAME.get(_ALSO.get(name.strip().lower(), name.strip()).lower())
    return {"name": hit[0], "lat": hit[1], "lon": hit[2], "wide": hit[0] not in ("Bruxelles", "Vatikanet", "Gaza", "Singapore")} if hit else None


def in_text(*texts: str) -> dict | None:
    """Det land, der nævnes først. Overskriften prøves før uddraget."""
    for t in texts:
        hits = [(m.start(), n) for rx, n in _IN_TEXT if (m := rx.search(t or ""))]
        if hits:
            return country(min(hits)[1])
    return None
