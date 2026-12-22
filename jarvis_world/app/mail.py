"""Mail til JARVIS. Læser gennem Home Assistants IMAP. Kan hverken sende, flytte eller slette.

Mailene ligger kun i hukommelsen. På disken gemmes alene nummeret på den nyeste mail, så listen kan hentes igen efter en genstart.
"""
import asyncio
import html
import json
import logging
import re

from .cache import SourceError

log = logging.getLogger("jwc.mail")
KEEP, TEXT = 40, 6000
WORD = r"\b(mails?|mailen|mailene|e-?mails?|indbakken?|gmail)\b"
LIST = re.compile(r"^(vis|åbn|har (jeg|vi) fået|er der( kommet)?|læs)( mig)?( mine| nogen| de)?( nye| nyeste| seneste)? (mails?|mailene|indbakken)( i dag)?$")
SUM = re.compile(rf"(?=.*{WORD}).*\b(vigtig\w*|opsummer\w*|overblik\w*|resum\w*|haster)\b|^er der (noget |nyt )?vigtigt( nyt)?( i dag)?$")
REPLY = re.compile(r"^(skriv (et )?(udkast til )?(et )?svar|lav (et )?(udkast til )?(et )?svar|svar (?!mig|os|kort|ja|nej)\S)")
QUERY = re.compile(r"^hvad (skrev|skriver|svarede|ville) |^har .+ (skrevet|svaret|sendt)\b|^hvornår kommer (min |vores |den |en )?pakken?\b")
ASKING = re.compile(r"^(hvad|hvornår|hvem|hvor|hvorfor|hvilke\w*|hvordan|har|er|skal|kan|find|står)\b")
STOP = set("hvad hvem hvor hvornår hvorfor hvilken hvilke har fået skrev skriver skrevet svarede svaret sendt mail mails mailen mailene emails indbakke indbakken gmail svar skriv udkast til fra den det der som min mine mit vores jeg han hun dem og med for når kommer sidste seneste nyeste nye står ved lave lav find skal kan ville vil være blev noget nogen pakke pakken".split())
CARRIERS = re.compile(r"\b(postnord|gls|dao|bring|dhl|ups|fedex|instabox|budbee|din pakke|your parcel|your package|forsendelse|track ?(&|and|og) ?trace)\b", re.I)
BILLS = re.compile(r"\b(faktura|regning|betalingsservice|kvittering|abonnement|invoice|forfald\w*|rykker|girokort)\b", re.I)


def strip(t: str) -> str:
    """Fjerner HTML i ét gennemløb, så en underlig mail ikke kan få JARVIS til at gå i stå."""
    low, out, i = t.lower(), [], 0
    while (j := t.find("<", i)) >= 0:
        out.append(t[i:j])
        skip = next((s for s in ("!--", "style", "script", "head>", "title") if low.startswith(s, j + 1)), None)
        end = low.find("-->" if skip == "!--" else "</" + skip.rstrip(">"), j) if skip else j
        k = t.find(">", end) if end >= 0 else -1
        if k < 0:
            return "".join(out)
        out.append("\n" if re.match(r"</?(br|p|div|tr|h\d|li)\b", low[j:j + 6]) else " ")
        i = k + 1
    return "".join(out) + t[i:]


def clean(t: str) -> str:
    """Ren tekst: ingen HTML, ingen lange sporingslinks."""
    t = t[:400_000]
    if re.search(r"<(html|body|div|table|p|br|span)\b", t, re.I):
        t = strip(t)
    t = re.sub(r"[\u200b-\u200f\u034f\u00ad\ufeff]", "", html.unescape(t))[:60_000]
    t = re.sub(r"https?://\S{50,}", "[link]", t)
    return re.sub(r"\n[ \n]+", "\n\n", re.sub(r"[ \t\r\xa0]+", " ", t)).strip()[:TEXT]


def words(t: str) -> list[str]:
    return [w[:max(4, len(w) - 2)] if len(w) > 5 else w for w in re.findall(r"[\wæøå]{3,}", t.lower()) if w not in STOP]


def loose_json(t: str) -> dict:
    m = re.search(r"\{.*\}", t, re.S)
    try:
        d = json.loads(m[0]) if m else {}
    except ValueError:
        d = {}
    return d if isinstance(d, dict) else {}


class Mail:
    def __init__(self, ha, path):
        self.ha, self.path = ha, path
        self.box: dict[str, dict] = {}
        self.walked: set[str] = set()
        self.jobs: set[asyncio.Task] = set()
        self.finds = lambda: []  # aftaler og frister, vagten har fundet
        self.cache: tuple | None = None  # (mailene, resuméet), så samme indbakke ikke sendes til AI to gange
        try:
            self.last = {str(k): int(v) for k, v in json.loads(path.read_text("utf-8")).items()}
        except (OSError, ValueError, AttributeError, TypeError):
            self.last = {}

    # ---------- Hent ----------
    def _bg(self, coro):
        t = asyncio.create_task(coro)
        self.jobs.add(t)
        t.add_done_callback(self.jobs.discard)

    def put(self, entry: str, uid: str, d: dict) -> dict:
        key = f"{entry}:{uid}" if entry else uid
        old = self.box.get(key, {})
        head = d.get("headers") or {}
        heavy = any("high" in str(v).lower() or str(v).lstrip("['\"").startswith("1") for k, v in head.items() if k.lower() in ("importance", "x-priority"))
        text = clean(str(d.get("text") or ""))
        self.box[key] = m = {"uid": key, "n": int(uid) if uid.isdigit() else 0, "from": str(d.get("sender") or old.get("from") or "")[:160],
                             "subject": str(d.get("subject") or old.get("subject") or "(uden emne)")[:240], "at": str(d.get("date") or old.get("at") or "").replace(" ", "T", 1) or None,
                             "important": heavy or old.get("important", False), "text": max(text, old.get("text", ""), key=len)}
        for k in [x["uid"] for x in self.all()[KEEP:]]:
            self.box.pop(k)
        return m

    def on_event(self, d: dict):
        uid, entry = str(d.get("uid") or ""), str(d.get("entry_id") or "")
        if not uid:
            return
        self.put(entry, uid, d)
        if entry and uid.isdigit():
            if int(uid) > self.last.get(entry, 0):
                self.last[entry] = int(uid)
                try:
                    self.path.write_text(json.dumps(self.last), "utf-8")
                except OSError as err:
                    log.warning("Mailnummer kunne ikke gemmes: %s", err)
            self._bg(self.fetch(entry, int(uid)))
            self.start(entry)

    def ready(self):
        """Efter en genstart: hent de seneste mails igen."""
        for entry in self.last:
            self.start(entry)

    def start(self, entry: str):
        if entry not in self.walked:
            self.walked.add(entry)
            self._bg(self.walk(entry, self.last[entry]))

    async def fetch(self, entry: str, uid: int) -> bool:
        try:
            r = (await self.ha.service("imap", "fetch", {"entry": entry, "uid": str(uid)}, response=True, timeout=30))["response"]
        except (RuntimeError, ConnectionError, TimeoutError, KeyError, TypeError):
            return False
        if not r or not (r.get("sender") or r.get("subject")):
            return False
        self.put(entry, str(uid), r)
        return True

    async def walk(self, entry: str, top: int):
        """Først det, der kom, mens appen var lukket, så bagud. Én ad gangen, for hver hentning er et login."""
        miss, n = 0, top
        while miss < 4:
            n += 1
            miss = 0 if await self.fetch(entry, n) else miss + 1
        got = miss = 0
        for n in range(top, max(0, top - 80), -1):
            ok = await self.fetch(entry, n)
            got, miss = got + ok, 0 if ok else miss + 1
            if got >= 25 or miss >= 20:
                break
            await asyncio.sleep(.2)
        if not got:
            self.walked.discard(entry)
        log.info("Mail: hentede %d tidligere mails", got)

    # ---------- Vis ----------
    def all(self) -> list[dict]:
        return sorted(self.box.values(), key=lambda m: m["n"], reverse=True)

    def connected(self) -> bool:
        return bool(self.box) or any(p == "imap" for p in self.ha.platform_of.values())

    def view(self, **more) -> dict:
        pub = [{k: v for k, v in m.items() if k not in ("text", "n")} for m in self.all()]
        return {"connected": self.connected(), "mails": pub, "parcels": [m for m in pub if CARRIERS.search(m["from"] + " " + m["subject"])],
                "bills": [m for m in pub if BILLS.search(m["subject"])], "finds": self.finds(), **more}

    def say(self, tab: str = "mail") -> str:
        if not self.connected():
            return "Mail er ikke forbundet endnu, så jeg kan ikke se mails eller pakker."
        v = self.view()
        if tab == "pakker":
            return f"{len(v['parcels'])} mails handler om pakker. Den nyeste er {v['parcels'][0]['subject']}." if v["parcels"] else "Der er ingen nye mails om pakker."
        if tab == "regninger":
            return f"{len(v['bills'])} mails ligner regninger eller abonnementer."
        return "De nyeste mails: " + ". ".join(m["subject"].rstrip(".") for m in v["mails"][:3]) + "." if v["mails"] else "Jeg har ikke modtaget nogen mails endnu."

    # ---------- Forstå ----------
    def intent(self, t: str) -> str | None:
        if LIST.match(t):
            return None
        if SUM.search(t):
            return "sum"
        if REPLY.match(t):
            return "svar"
        if QUERY.match(t) or (re.search(WORD, t) and ASKING.match(t)):
            return "find"
        return None

    def find(self, t: str) -> list[tuple[int, dict]]:
        ws = words(t)
        hit = [(sum(4 * (w in m["from"].lower()) + 3 * (w in m["subject"].lower()) + (w in m["text"].lower()) for w in ws), m) for m in self.all()]
        return sorted((h for h in hit if h[0]), key=lambda h: (-h[0], -h[1]["n"]))

    @staticmethod
    def sheet(ms: list[dict], size: int) -> str:
        return "\n\n".join(f"[{i}] Fra: {m['from']}\nDato: {m['at'] or 'ukendt'}\nEmne: {m['subject']}\n{m['text'][:size]}" for i, m in enumerate(ms, 1))

    async def summary(self, write, today: str) -> dict:
        ms = self.all()[:25]
        if not ms:
            return {"text": self.say(), "top": []}
        key = tuple(m["uid"] for m in ms) + (today,)
        if self.cache and self.cache[0] == key:
            return self.cache[1]
        r = loose_json(await write(f"I dag er det {today}. Du er sekretær. Find de højst 3 mails, der kræver handling eller er personligt vigtige. Reklamer, nyhedsbreve og kvitteringer er ikke vigtige. "
                                   'Svar kun med JSON: {"tekst": "højst 3 korte sætninger, der kan læses højt", "vigtige": [{"nr": 1, "hvorfor": "højst 12 ord, med frist hvis den fremgår"}]}. Er intet vigtigt, så skriv det i tekst, og lad listen være tom.', self.sheet(ms, 700)))
        if not r.get("tekst"):
            raise SourceError("Resuméet kunne ikke læses")
        top = [{"uid": ms[int(x["nr"]) - 1]["uid"], "why": str(x.get("hvorfor") or "")[:160]} for x in r.get("vigtige") or []
               if isinstance(x, dict) and str(x.get("nr", "")).isdigit() and 1 <= int(x["nr"]) <= len(ms)][:3]
        out = {"text": str(r["tekst"])[:600], "top": top}
        self.cache = (key, out)
        return out

    async def answer(self, write, t: str, question: str, today: str) -> dict | None:
        """Svar på et frit spørgsmål. None betyder, at ingen mail handler om det."""
        ms = [m for _, m in self.find(t)[:8]]
        ms += [m for m in self.all() if m not in ms][:20 - len(ms)]
        if not ms:
            return None
        r = loose_json(await write(f"I dag er det {today}. Svar på spørgsmålet ud fra mailene. Spørgsmål: {question!r}. "
                                   'Svar kun med JSON: {"svar": "højst 3 korte sætninger, der kan læses højt", "nr": [numrene på de mails, svaret bygger på]}. Findes svaret ikke i mailene, så svar {"svar": "", "nr": []}.',
                                   self.sheet(ms[:8], 3000) + ("\n\n" + "\n".join(f"[{i}] Fra: {m['from']} | Emne: {m['subject']}" for i, m in enumerate(ms[8:], 9)) if ms[8:] else "")))
        if not r.get("svar"):
            return None
        nr = [int(x) for x in r.get("nr") or [] if str(x).isdigit() and 1 <= int(x) <= len(ms)] if isinstance(r.get("nr"), list) else []
        return {"text": str(r["svar"])[:700], "focus": [ms[i - 1]["uid"] for i in nr]}

    def target(self, t: str) -> dict | None:
        """Hvilken mail skal besvares? Kun afsender og emne tæller, så han aldrig svarer på den forkerte."""
        who = re.split(r"\s(?:at|og sig|og skriv|med)\s", t, maxsplit=1)[0]
        ws = words(who)
        if not ws:
            return next(iter(self.all()), None)
        return next((m for m in self.all() if any(w in (m["from"] + " " + m["subject"]).lower() for w in ws)), None)

    async def draft(self, write, uid: str, wish: str = "") -> str:
        m = self.box.get(uid)
        if not m:
            raise SourceError("Mailen er ikke længere i hukommelsen")
        return await write("Skriv et kort, venligt og professionelt udkast til svar på mailen, skrevet som modtageren. Skriv kun selve svaret. Hvis noget skal afgøres af modtageren, så skriv det i [kantede parenteser].",
                           f"Fra: {m['from']}\nEmne: {m['subject']}\n\n{m['text']}\n\nModtagerens ønske til svaret: {wish or 'ingen'}")
