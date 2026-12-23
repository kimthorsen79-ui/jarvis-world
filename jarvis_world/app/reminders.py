"""Påmindelser: én gruppe pr. ønske og en forekomst pr. tidspunkt. Slås til med indstillingen reminders.

Oprettelse, afsendelse og kvittering er adskilt. En forekomst reserveres i databasen, før den sendes, så to processer
aldrig kan sende den samme. Er det uklart, om den kom frem, bliver den UNKNOWN og sendes ikke igen.
SQLite bruges, fordi en reservation skal være atomisk på tværs af processer og overleve en genstart.
"""
import json
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from . import agenda

TZ = ZoneInfo("Europe/Copenhagen")
LEASE, LATE, TRIES = 90, 3600, 3  # sekunder til afsendelse, hvor forsinket den må komme, og forsøg efter en sikker fejl
DAYS = agenda.DAYS
SCHEMA = """
CREATE TABLE IF NOT EXISTS grp(id TEXT PRIMARY KEY, owner TEXT, title TEXT, rule TEXT, version INTEGER, state TEXT, made REAL);
CREATE UNIQUE INDEX IF NOT EXISTS same ON grp(owner, title, rule) WHERE state != 'DELETED';
CREATE TABLE IF NOT EXISTS occ(id TEXT PRIMARY KEY, grp TEXT, due REAL, next REAL, state TEXT, lease REAL, tries INTEGER DEFAULT 0, sent REAL, acked REAL);
CREATE TABLE IF NOT EXISTS mode(one INTEGER PRIMARY KEY CHECK(one=1), name TEXT, until REAL);
"""


def stamp(d: date, minute: int) -> float:
    """Lokal tid til tidsstempel. Findes tidspunktet ikke (marts), bruges samme tid efter skiftet: 02.30 bliver 03.30.
    Forekommer det to gange (oktober), bruges det første."""
    return datetime(d.year, d.month, d.day, minute // 60 % 24, minute % 60, tzinfo=TZ).timestamp()


class Reminders:
    def __init__(self, path):
        self.path = str(path)
        with self.db() as c:
            c.executescript(SCHEMA)

    @contextmanager
    def db(self, write: bool = False):
        c = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        c.row_factory = sqlite3.Row
        try:
            if write:
                c.execute("BEGIN IMMEDIATE")
            yield c
            if write:
                c.execute("COMMIT")
        except BaseException:
            if c.in_transaction:
                c.execute("ROLLBACK")
            raise
        finally:
            c.close()

    # ---------- Grupper ----------
    def add(self, owner: str, title: str, rule: dict, t: float) -> tuple[dict, bool]:
        """Samme påmindelse to gange giver den, der allerede findes."""
        r = json.dumps(rule, sort_keys=True)
        with self.db(True) as c:
            old = c.execute("SELECT * FROM grp WHERE owner=? AND title=? AND rule=? AND state!='DELETED'", (owner, title, r)).fetchone()
            if old:
                return dict(old), False
            i = secrets.token_hex(5)
            c.execute("INSERT INTO grp VALUES(?,?,?,?,1,'ACTIVE',?)", (i, owner, title, r, t))
            self._plan(c, t, i)
            return dict(c.execute("SELECT * FROM grp WHERE id=?", (i,)).fetchone()), True

    def change(self, owner: str, i: str, version: int, t: float, rule: dict | None = None, state: str | None = None) -> dict | None:
        """Ændrer kun, hvis ejeren og versionen passer. Ellers None, og intet er ændret."""
        with self.db(True) as c:
            g = c.execute("SELECT * FROM grp WHERE id=? AND owner=? AND version=? AND state!='DELETED'", (i, owner, version)).fetchone()
            if not g:
                return None
            c.execute("UPDATE grp SET rule=?, state=?, version=version+1 WHERE id=?", (json.dumps(rule, sort_keys=True) if rule else g["rule"], state or g["state"], i))
            if rule or state in ("DELETED", "PAUSED"):
                c.execute("DELETE FROM occ WHERE grp=? AND state IN ('SCHEDULED','DEFERRED')", (i,))
            self._plan(c, t, i)
            return dict(c.execute("SELECT * FROM grp WHERE id=?", (i,)).fetchone())

    def find(self, owner: str, words: str = "") -> list[dict]:
        """Ejerens aktive og pausede påmindelser. Uden ord: alle."""
        with self.db() as c:
            rows = [dict(r) for r in c.execute("SELECT * FROM grp WHERE owner=? AND state!='DELETED' ORDER BY made", (owner,))]
            left = {r[0] for r in c.execute("SELECT DISTINCT grp FROM occ WHERE state IN ('SCHEDULED','DEFERRED','RESERVED')")}
        rows = [r for r in rows if r["id"] in left or json.loads(r["rule"])["days"] or r["state"] == "PAUSED"]
        w = [x for x in re.findall(r"\w+", words.lower()) if x not in ("at", "til", "min", "mit", "den", "det", "en", "et", "mig", "om")]
        return [r for r in rows if all(x in r["title"].lower() for x in w)] if w else rows

    # ---------- Forekomster ----------
    def _plan(self, c, t: float, only: str | None = None):
        today = datetime.fromtimestamp(t, TZ).date()
        for g in c.execute("SELECT * FROM grp WHERE state='ACTIVE'" + (" AND id=?" if only else ""), (only,) if only else ()).fetchall():
            rule = json.loads(g["rule"])
            days = [date.fromisoformat(rule["date"])] if rule.get("date") else [d for k in range(2) if (d := today + timedelta(days=k)).weekday() in rule["days"]]
            for d in days:
                for m in rule["times"]:
                    due = stamp(d, m)
                    if due >= g["made"] - 60 and due > t - LATE and (rule.get("date") or due > t or due > g["made"]):
                        c.execute("INSERT OR IGNORE INTO occ(id,grp,due,next,state) VALUES(?,?,?,?,'SCHEDULED')", (f"{g['id']}:{d.isoformat()}:{m}", g["id"], due, due))

    def plan(self, t: float):
        with self.db(True) as c:
            self._plan(c, t)

    def reserve(self, t: float) -> list[dict]:
        """Tager de forekomster, der skal sendes nu. Kun én proces kan få den samme."""
        with self.db(True) as c:
            # En afbrudt afsendelse kan være nået frem. Den gentages ikke.
            c.execute("UPDATE occ SET state='UNKNOWN' WHERE state='RESERVED' AND lease<?", (t,))
            c.execute("UPDATE occ SET state='EXPIRED' WHERE state IN ('SCHEDULED','DEFERRED') AND max(due,CASE state WHEN 'DEFERRED' THEN next ELSE due END)<?", (t - LATE,))
            rows = [dict(r) for r in c.execute("SELECT occ.*, grp.owner, grp.title FROM occ JOIN grp ON grp.id=occ.grp WHERE occ.state IN ('SCHEDULED','DEFERRED') AND occ.next<=? AND grp.state='ACTIVE' ORDER BY occ.next", (t,))]
            for r in rows:
                c.execute("UPDATE occ SET state='RESERVED', lease=? WHERE id=?", (t + LEASE, r["id"]))
            return rows

    def settle(self, r: dict, result: str, t: float):
        """SENT, UNKNOWN, WAIT (ingen at sende til endnu) eller FAILED (sikkert afvist, prøves igen op til tre gange)."""
        with self.db(True) as c:
            if result == "WAIT":
                c.execute("UPDATE occ SET state=?, lease=NULL WHERE id=? AND state='RESERVED'", (r["state"], r["id"]))
            elif result == "FAILED" and r["tries"] + 1 < TRIES:
                c.execute("UPDATE occ SET state=?, next=?, tries=tries+1 WHERE id=? AND state='RESERVED'", (r["state"], t + 60, r["id"]))
            else:
                c.execute("UPDATE occ SET state=?, sent=?, tries=tries+1 WHERE id=? AND state='RESERVED'", (result, t if result == "SENT" else None, r["id"]))

    def ack(self, i: str, t: float) -> bool:
        with self.db(True) as c:
            return c.execute("UPDATE occ SET state='ACKNOWLEDGED', acked=? WHERE id=? AND state='SENT'", (t, i)).rowcount == 1

    def snooze(self, owner: str, i: str, until: float) -> bool:
        """Udsætter kun denne ene forekomst."""
        with self.db(True) as c:
            return c.execute("UPDATE occ SET state='DEFERRED', next=?, tries=0 WHERE id=? AND state IN ('SENT','SCHEDULED','DEFERRED') AND grp IN (SELECT id FROM grp WHERE owner=?)", (until, i, owner)).rowcount == 1

    def recent(self, owner: str, t: float, span: float = 1800) -> list[dict]:
        with self.db() as c:
            return [dict(r) for r in c.execute("SELECT occ.*, grp.title FROM occ JOIN grp ON grp.id=occ.grp WHERE owner=? AND occ.state='SENT' AND sent>? ORDER BY sent DESC", (owner, t - span))]

    def missed(self, owner: str, t: float) -> list[dict]:
        with self.db() as c:
            return [dict(r) for r in c.execute("SELECT occ.*, grp.title FROM occ JOIN grp ON grp.id=occ.grp WHERE owner=? AND occ.state IN ('EXPIRED','UNKNOWN','FAILED') AND due>? ORDER BY due", (owner, t - 86400))]

    def occ(self) -> list[dict]:
        with self.db() as c:
            return [dict(r) for r in c.execute("SELECT * FROM occ ORDER BY due")]

    def all(self) -> list[dict]:
        with self.db() as c:
            return [{**dict(r), "due": [x[0] for x in c.execute("SELECT due FROM occ WHERE grp=? ORDER BY due", (r["id"],))]} for r in c.execute("SELECT * FROM grp WHERE state!='DELETED' ORDER BY made").fetchall()]

    # ---------- Tilstand ----------
    def set_mode(self, name: str, until: float | None):
        with self.db(True) as c:
            c.execute("INSERT INTO mode VALUES(1,?,?) ON CONFLICT(one) DO UPDATE SET name=excluded.name, until=excluded.until", (name, until))

    def mode(self, t: float | None = None) -> str:
        t = time.time() if t is None else t
        with self.db() as c:
            r = c.execute("SELECT * FROM mode").fetchone()
        return r["name"] if r and (r["until"] is None or r["until"] > t) else "ACTIVE"


# ---------- Forstå ----------
NUM = agenda.NUM
NEW = re.compile(r"^(?:kan du |vil du |husk at )?(?:mind mig|påmind mig|husk mig)(?: lige)? (?:om|på)\s+(?P<x>.+)$", re.I)
MANY = re.compile(rf"\b(?:klokken|kl\.?)\s*(?P<l>{NUM}(?:[.:][0-5]\d)?(?:\s*,\s*{NUM}(?:[.:][0-5]\d)?)*\s*(?:,|og)\s*{NUM}(?:[.:][0-5]\d)?)(?![\w.:]*\d)", re.I)
REPEAT = [("hverdage", re.compile(r"\b(?:alle|på|hver)?\s*hverdage?\b", re.I), [0, 1, 2, 3, 4]), ("hver dag", re.compile(r"\b(?:hver dag|dagligt|alle dage)\b", re.I), list(range(7))), ("weekender", re.compile(r"\b(?:i |alle )?weekender(?:ne)?\b", re.I), [5, 6])]
DAY = f"(?:{'|'.join(DAYS)})"
WEEKLY = re.compile(rf"\b(?:hver|alle)\s+(?P<d>{DAY}e?(?:(?:\s*,\s*|\s+og\s+)(?:hver )?{DAY}e?)*)\b", re.I)
# Gentagelser og dage, der ikke kan holdes præcist. Så spørger JARVIS i stedet for at gætte.
UNSURE = re.compile(rf"\bhver(?:t)? (?:anden|andet|tredje|fjerde|måned|uge|år|time|kvarter|halve)\b|\bundtagen\b|\bmåneden\b|\bi weekenden\b|{DAY}(?:\s*,\s*|\s+og\s+){DAY}|\bhver\b", re.I)
SOON = re.compile(rf"\bom (?:(?P<half>en halv time)|(?P<q>et kvarter)|(?P<oneh>halvanden time)|(?P<n>{NUM}|\d{{1,3}}) (?P<u>minutter|minut|min|timer?|time)(?P<plus> og en halv)?)\b", re.I)
PART = re.compile(rf"(?P<day>\bi\s+morgen\s+|\bi\s+|\b{DAY}\s+)(?P<p>tidlig|formiddag|eftermiddag|aften|nat)\b", re.I)
FIX = re.compile(r"^(?:nej|nå nej|hov|ikke det)[\s,]+(?!tak\b)(?P<x>.+)$|^(?P<y>.+?)\s+i stedet(?: for.*)?$|^(?:ret|flyt|lav|skift|udsæt) (?:den|det|aftalen|påmindelsen)(?: om)? til (?P<z>.+)$", re.I)
ABOUT = r"(?:min |den |alle mine )?påmindelse(?:n|r|rne)?(?: om (?:at )?(?P<w>.+?))?"
MOVE = re.compile(rf"^(?:flyt|ret|ændr|skift) {ABOUT} til (?P<to>.+)$", re.I)
DROP = re.compile(rf"^(?:slet|fjern|stop|annuller|aflys) {ABOUT}$", re.I)
PAUSE = re.compile(rf"^(?:sæt {ABOUT} på pause|pause {ABOUT.replace('<w>', '<w2>')})$", re.I)
RESUME = re.compile(rf"^(?:genoptag|genaktiver|start) {ABOUT}(?: igen)?$", re.I)
LIST = re.compile(r"^(?:hvilke påmindelser|hvad er mine påmindelser|vis (?:mig )?(?:mine )?påmindelser|har jeg (?:nogen )?påmindelser|mine påmindelser)", re.I)
SNOOZE = re.compile(rf"^(?:udsæt|snooze|vent)(?: den| det| påmindelsen)?(?: (?:i|med))?(?: |$)(?:(?P<n>{NUM}|\d{{1,3}}) (?P<u>minutter|minut|min|timer?|time|kvarter)|til (?P<at>.+))$", re.I)
SPEAK = re.compile(r"^(?:du må (?:gerne )?tale(?: igen)?|slå (?:forstyr ikke|stilletilstand) fra|aktiv tilstand)$", re.I)
HUSH = re.compile(r"^(?:vær stille|slå stilletilstand til|kun skærm(?: og telefon)?)$", re.I)
DND = re.compile(rf"^(?:forstyr mig ikke|forstyr ikke)(?: (?:(?:i )?(?:den|de) næste (?:(?P<n>{NUM}|\d{{1,3}}) )?|i (?P<n2>{NUM}|\d{{1,3}}) )(?P<u>time|timer|minutter|min)| før (?P<at>.+)| indtil (?P<at2>.+))?$", re.I)


def amount(n: str | None, u: str) -> int:
    k = 1 if not n else int(n) if n.isdigit() else agenda.WORDS[n.lower()]
    return k * (3600 if u.startswith("time") else 900 if u == "kvarter" else 60)


def _one(x: str) -> int | None:
    m = re.fullmatch(agenda.HM.replace("@", "1"), x.strip(), re.I)
    return agenda.minutes(m.groupdict(), 1, None) if m else None


def part_of(x: str) -> tuple[str, str]:
    """Tager "i aften", "i morgen tidlig" og lignende ud. Dagen bliver stående i sætningen."""
    m = PART.search(x)
    if not m:
        return x, ""
    day = m["day"] if len(m["day"].split()) > 1 or m["day"].strip().lower() != "i" else "i dag "
    return x[:m.start()] + day + x[m.end():], m["p"].lower()


def shift(t: int, part: str) -> int:
    """agenda lægger 12 timer til klokken 1-6. Er det nat eller tidlig morgen, trækkes de fra igen."""
    if part in ("nat", "tidlig", "formiddag") and 780 <= t < 1140:
        return t - 720
    return t + 720 if part in ("eftermiddag", "aften") and t < 720 or part == "nat" and 480 <= t < 720 else t


def parse(x: str, now: datetime) -> dict:
    """{"title", "rule"}, og "missing": "tid", "titel" eller "uklar", når noget mangler."""
    x = re.sub(r"[!?]+", "", x).strip().rstrip(".")
    m = SOON.search(x)
    if m:
        k = 1800 if m["half"] else 900 if m["q"] else 5400 if m["oneh"] else amount(m["n"], m["u"].lower()) + (1800 if m["plus"] else 0)
        at, title = datetime.fromtimestamp(now.timestamp() + k + 59, TZ), " ".join((x[:m.start()] + " " + x[m.end():]).split())
        if not title or title == "at":
            return {"title": "", "missing": "titel"}
        return {"title": title[:1].lower() + title[1:], "rule": {"days": [], "date": at.date().isoformat(), "times": [at.hour * 60 + at.minute]}}
    m = re.search(r"\bhver (morgen|formiddag|eftermiddag|aften|nat)\b", x, re.I)
    x, part = (x[:m.start()] + "hver dag" + x[m.end():], {"morgen": "tidlig"}.get(m[1].lower(), m[1].lower())) if m else part_of(x)
    days = None
    for _, rx, d in REPEAT:
        if rx.search(x):
            days, x = d, rx.sub(" ", x)
            break
    m = WEEKLY.search(x) if days is None else None
    if m:
        days, x = sorted({DAYS.index(d.lower()) for d in re.findall(DAY, m["d"], re.I)}), x[:m.start()] + " " + x[m.end():]
    if UNSURE.search(x):
        return {"title": "", "missing": "uklar"}
    times = None
    m = MANY.search(x)
    if m:
        times = [_one(p) for p in re.split(r"\s*(?:,|\bog\b)\s*", m["l"]) if p]
        x = x[:m.start()] + " " + x[m.end():]
    p = agenda.parse("sæt " + x, now.date())
    if not times and p["start"] is not None:
        times = [p["start"]]
    title = re.sub(r"^at\s+", "at ", " ".join(p["title"].split()))
    title = title[:1].lower() + title[1:]
    if re.search(r"^\s*at\s", x, re.I) and not title.startswith("at "):
        title = "at " + title
    if not times or None in times:
        return {"title": title, "missing": "tid"}
    if not title or title == "at ":
        return {"title": "", "missing": "titel"}
    times = sorted({shift(t, part) for t in times})
    if days is not None:
        return {"title": title, "rule": {"days": days, "times": times}}
    day = p["day"]
    if part == "nat" and day == now.date() and times[0] < 360 and stamp(day, times[0]) <= now.timestamp():
        day += timedelta(days=1)
    day = day or (now.date() if stamp(now.date(), times[0]) > now.timestamp() else now.date() + timedelta(days=1))
    return {"title": title, "rule": {"days": [], "date": day.isoformat(), "times": times}}


def amend(rule: dict, x: str, now: datetime) -> dict | None:
    """Retter dag, klokkeslæt eller begge dele. Det, der ikke nævnes, bliver stående. None: der er ingen tid i sætningen."""
    x, part = part_of(x)
    if UNSURE.search(x):
        return None
    x = "sæt " + re.sub(r"[!?,]+", " ", re.sub(r"\bi stedet(?: for.*)?\b", " ", x)).strip().rstrip(".")
    p = agenda.parse(x, now.date())
    if p["day"] is None and p["start"] is None or len(p["title"].split()) > 3:
        return None
    if p["start"] is not None and len(rule["times"]) > 1 or p["day"] and rule["days"]:
        return None  # uklart, hvilken af forekomsterne der menes
    new = {**rule, "times": [shift(p["start"], part)] if p["start"] is not None else rule["times"]}
    if p["day"]:
        new["date"] = p["day"].isoformat()
    return new


def hm(m: int) -> str:
    return f"{m // 60 % 24}" + (f".{m % 60:02d}" if m % 60 else "")


def when(rule: dict, today: date) -> str:
    t = [hm(m) for m in rule["times"]]
    clock = "klokken " + (t[0] if len(t) == 1 else ", ".join(t[:-1]) + " og " + t[-1])
    d = rule["days"]
    if d:
        name = {5: "alle hverdage", 7: "hver dag"}.get(len(d)) or ("i weekender" if d == [5, 6] else "hver " + " og ".join(DAYS[k] for k in d))
        return f"{name} {clock}"
    x = date.fromisoformat(rule["date"])
    n = (x - today).days
    day = "i dag" if n == 0 else "i morgen" if n == 1 else DAYS[x.weekday()] if 1 < n < 7 else f"{DAYS[x.weekday()]} den {x.day}. {agenda.MONTHS[x.month - 1]}"
    return f"{day} {clock}"


def gap_note(rule: dict) -> str:
    """Fortæller, når uret bliver stillet, så klokkeslættet flytter sig eller findes to gange."""
    if rule["days"]:
        return ""
    d = date.fromisoformat(rule["date"])
    for m in rule["times"]:
        got = datetime.fromtimestamp(stamp(d, m), TZ)
        if got.hour * 60 + got.minute != m:
            return f" Uret bliver stillet frem den nat, så den kommer klokken {hm(got.hour * 60 + got.minute)}."
        a = datetime(d.year, d.month, d.day, m // 60 % 24, m % 60, tzinfo=TZ)
        if a.utcoffset() != a.replace(fold=1).utcoffset():
            return " Uret bliver stillet tilbage den nat. Jeg bruger det første tidspunkt."
    return ""
