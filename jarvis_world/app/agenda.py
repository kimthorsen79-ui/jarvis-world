"""Forstår en ny aftale sagt på dansk: "Sæt tandlæge på torsdag klokken 14". Rene regler, ingen AI. Aftalen læses altid op og skal godkendes."""
import re
from datetime import date, datetime, timedelta

DAYS = ["mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"]
MONTHS = ["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"]
WORDS = {w: i for i, w in enumerate("et to tre fire fem seks syv otte ni ti elleve tolv".split(), 1)} | {"en": 1, "én": 1, "ét": 1}
NUM = r"(?:\d{1,2}|" + "|".join(sorted(WORDS, key=len, reverse=True)) + ")"
VERB = r"^(?:kan du |vil du |vær sød at )?(?:sæt|skriv|opret|tilføj|læg|book|put|indsæt|planlæg|lav)\b"
CAL = r"(?:min |mit |vores |familiens |den |din )?(?P<shared>fælles|familie)?\s?kalender(?:en)?"
START = re.compile(VERB, re.I)
ABOUT = re.compile(r"kalender|\baftale\b|\bmøde\b", re.I)
# Ord, der viser, at sætningen handler om huset, lister, mails eller musik og ikke om en aftale.
OTHER = re.compile(r"\b(lys\w*|lampe\w*|varme\w*|temperatur\w*|gardin\w*|støvsug\w*|vaskemaskine\w*|tørretumbler\w*|opvaskemaskine\w*|lad(er|ing|ningen)|alarm\w*|vækkeur\w*|timeren|(en|et|min) timer|nedtælling|påmind\w*|musik\w*|sang\w*|radio\w*|volumen|lyden|\w*list\w*|mails?|mailen|scene\w*|automation\w*)\b", re.I)
CHANGE = re.compile(r"^(?:kan du )?(?:flyt|slet|fjern|aflys|ret|ændr?e?)\b.*(?:\baftale|\bmøde|kalender)", re.I)
MONTH = "|".join(MONTHS)
WHEN = [
    ("rel", r"\b(?:i )?(?P<rel>overmorgen)\b|\bi (?P<rel2>dag|morgen|aften)\b(?! kl\w* \w+ om)"),
    ("date", rf"\b(?:på )?(?:(?:{'|'.join(DAYS)})\s+)?(?:den |d\.? ?)?(?P<d>\d{{1,2}})\.?\s*(?P<m>{MONTH})(?:\s+(?P<y>20\d\d))?\b"),
    ("slash", rf"\b(?:på )?(?:(?:{'|'.join(DAYS)})\s+)?(?:den |d\.? ?)?(?P<d>\d{{1,2}})/(?P<m>\d{{1,2}})(?:[/-](?P<y>20\d\d))?\b"),
    ("dom", rf"\b(?:på )?(?:(?:{'|'.join(DAYS)})\s+)?(?:den|d\.) ?(?P<d>\d{{1,2}})\b\.?(?!\s*(?:kl|:|\.\d))"),
    ("in", rf"\bom (?P<n>{NUM}) (?P<u>dage?|uger?)\b"),
    ("day", rf"\b(?:på |nu på )?(?P<next>næste )?(?:på )?(?P<day>{'|'.join(DAYS)})(?P<week> i næste uge)?\b"),
]
HM = rf"(?:(?P<half@>halv )|(?P<q@>kvart (?:over|i) ))?(?P<h@>{NUM})(?:[.:](?P<mi@>[0-5]\d))?"
PART = r"(?:\s*om (?P<part>morgenen|formiddagen|eftermiddagen|aftenen|natten))?"
TIME = [
    rf"\b(?:fra )?(?:klokken|kl\.?)\s*{HM.replace('@', '1')}(?:\s*(?:til|-|–)\s*(?:klokken |kl\.? )?{HM.replace('@', '2')})?\b{PART}",
    rf"\bfra {HM.replace('@', '1')}\s*(?:til|-|–)\s*{HM.replace('@', '2')}\b{PART}",
    rf"\b(?P<h1>\d{{1,2}})[.:](?P<mi1>[0-5]\d)(?:\s*(?:til|-|–)\s*(?P<h2>\d{{1,2}})(?:[.:](?P<mi2>[0-5]\d))?)?\b{PART}",
]
LONG = rf"\b(?:i|på|varer?)?\s*(?:(?P<halfh>en halv time)|(?P<oneh>halvanden time)|(?P<n>{NUM}|\d{{2,3}}) (?P<u>timer?|minutter|min)(?P<plus> og en halv)?)\b"


def number(x: str) -> int:
    return int(x) if x.isdigit() else WORDS[x]


def on(y: int, m: int, d: int) -> date | None:
    try:
        return date(y, m, d)
    except ValueError:
        return None


def find_date(low: str, today: date) -> tuple[date | None, tuple[int, int] | None]:
    """Datoen og hvor i teksten den står. En dato uden årstal er altid den næste, der kommer."""
    for kind, rx in WHEN:
        m = re.search(rx, low)
        if not m:
            continue
        g, got = m.groupdict(), None
        if kind == "rel":
            got = today + timedelta(days=2 if g["rel"] else {"dag": 0, "aften": 0, "morgen": 1}[g["rel2"]])
        elif kind in ("date", "slash"):
            mo = MONTHS.index(g["m"]) + 1 if kind == "date" else int(g["m"])
            got = on(int(g["y"] or today.year), mo, int(g["d"]))
            if not g["y"] and (got is None or got < today):
                got = next((x for k in range(1, 5) if (x := on(today.year + k, mo, int(g["d"])))), None)
        elif kind == "dom":
            for k in range(13):
                y, mo = today.year + (today.month - 1 + k) // 12, (today.month - 1 + k) % 12 + 1
                got = on(y, mo, int(g["d"]))
                if got and got >= today:
                    break
                got = None
        elif kind == "in":
            got = today + timedelta(days=number(g["n"]) * (7 if g["u"].startswith("uge") else 1))
        else:
            k = DAYS.index(g["day"])
            got = today + timedelta(days=(7 - today.weekday() + k) if g["next"] or g["week"] else ((k - today.weekday() - 1) % 7 + 1))
        if got:
            return got, m.span()
    return None, None


def minutes(g: dict, n: int, part: str | None) -> int | None:
    h, mi = number(g[f"h{n}"]), int(g.get(f"mi{n}") or 0)
    if h > 24 or (h == 24 and mi):
        return None
    if g.get(f"half{n}"):
        h, mi = h - 1, 30
    elif g.get(f"q{n}"):
        h, mi = (h, 15) if "over" in g[f"q{n}"] else (h - 1, 45)
    if h < 12 and (part in ("eftermiddagen", "aftenen") or (part is None and 1 <= h < 7)):
        h += 12  # "klokken to" er om eftermiddagen, medmindre andet bliver sagt
    return h * 60 + mi


def wants(text: str, today: date) -> bool:
    if not START.search(text):
        return False
    if ABOUT.search(text):
        return True
    return not OTHER.search(text) and find_date(text.lower(), today)[0] is not None


def parse(text: str, today: date) -> dict:
    """{"title", "day", "start", "end", "shared"}. start og end er minutter efter midnat, eller None for hele dagen."""
    text = re.sub(r"[!?,;]+", " ", text).strip().rstrip(".")
    low = text.lower()
    keep = [True] * len(text)

    def drop(a: int, b: int):
        keep[a:b] = [False] * (b - a)
    rest = lambda: "".join(c if k else " " for c, k in zip(low, keep))
    m = START.search(low)
    if m:
        drop(*m.span())
    m = re.search(r"\b(?:i|på|til|ind i)\s+" + CAL, low)
    shared = bool(m and (m["shared"] or re.search(r"vores|familiens", m[0])))
    if m:
        drop(*m.span())
    start = end = part = None
    for rx in TIME:
        m = re.search(rx, rest())
        if m:
            g, part = m.groupdict(), m["part"]
            start = minutes(g, 1, part)
            if start is not None and g.get("h2"):
                end = minutes(g, 2, part or ("formiddagen" if start < 720 else None))
                while end is not None and end <= start:
                    end += 720
            drop(*m.span())
            break
    day, span = find_date(rest(), today)
    if span:
        if "aften" in low[slice(*span)] and start is not None and start < 720:
            start, end = start + 720, end and end + 720
        drop(*span)
    m = re.search(LONG, rest()) if start is not None else None
    if m:
        size = 30 if m["halfh"] else 90 if m["oneh"] else number(m["n"]) * (60 if m["u"].startswith("time") else 1) + (30 if m["plus"] else 0)
        end = end or start + size
        drop(*m.span())
    m = re.search(r"\b(?:hele dagen|heldags)\b", rest())
    if m:
        start = end = None
        drop(*m.span())
    title = " ".join("".join(c if k else " " for c, k in zip(text, keep)).split())
    old = None
    while title != old:
        old = title
        title = re.sub(r"^(?:ind|at|jeg skal|vi skal|til|på|om|der hedder|som hedder|en ny|et nyt|en|et|ny|nyt|:|-)\s+", "", title, flags=re.I)
        title = re.sub(r"^(?:aftale|begivenhed)\s+(?:om|der hedder|som hedder|:)\s*", "", title, flags=re.I)
        title = re.sub(r"(?:^|\s+)(?:på|til|i|den|d|kl|klokken|om|fra|og|ind|-)$", "", title, flags=re.I).strip(" .:-")
    if re.fullmatch(r"(?:aftale|begivenhed)", title, re.I):
        title = ""
    return {"title": title[:1].upper() + title[1:120], "day": day, "start": start, "end": end if end is not None or start is None else start + 60, "shared": shared}


def span(p: dict, tz) -> tuple[datetime, datetime]:
    base = datetime(p["day"].year, p["day"].month, p["day"].day, tzinfo=tz)
    at = lambda m: (base.replace(tzinfo=None) + timedelta(minutes=m)).replace(tzinfo=tz)
    return (base, at(1440)) if p["start"] is None else (at(p["start"]), at(p["end"]))


def say_when(p: dict) -> str:
    d = p["day"]
    line = f"{DAYS[d.weekday()]} den {d.day}. {MONTHS[d.month - 1]}"
    hm = lambda m: f"{m // 60 % 24}" + (f".{m % 60:02d}" if m % 60 else "")
    return line + (" hele dagen" if p["start"] is None else f" klokken {hm(p['start'])} til {hm(p['end'])}")
