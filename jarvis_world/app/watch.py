"""Vagten: finder aftaler og frister i nye mails, vælger de vigtige nyheder og giver besked på mobilen, når noget ikke kan vente.

Den skriver aldrig i kalenderen og sender aldrig mails. Den lægger forslag frem, og brugeren godkender dem ét ad gangen.
På disken gemmes kun numre på behandlede mails og antal beskeder, aldrig indhold.
"""
import asyncio
import json
import logging
import os
import re
import time
from datetime import date, datetime, timedelta

from . import agenda
from .cache import SourceError
from .mail import BILLS, CARRIERS, loose_json

log = logging.getLogger("jwc.watch")
FAILS = (SourceError, ConnectionError, RuntimeError, TimeoutError, KeyError, ValueError)
TICK = float(os.getenv("JWC_WATCH_TICK", "30"))
SCANS, NOTICES, DAY = 25, 3, (7, 22)  # AI-kald til mails og beskeder pr. døgn, og hvornår mobilen må forstyrres
BULK = re.compile(r"\b(afmeld|frameld|unsubscribe|nyhedsbrev|newsletter|se mailen i din browser|view in browser)\w*", re.I)
REAL = re.compile(r"\b(din tid|din aftale|appointment|booking|reservation|bekræft\w*|indkald\w*|møde\w*|frist|senest den|tilmeld\w*|afhent\w*|leveres?|flyttet|aflyst|ændret)\b", re.I)
BIG = re.compile(r"varsl|varsel|beredskab|strømsvigt|strømafbryd|uden strøm|færge|aflys|indstil|evakuer|sirene|orkan|storm|sneføg|skybrud|oversvøm|eksplosion|terror|drikkevand|kog vand|giftig røg|vejen er spærret|spærret|eftersøg|jordskælv", re.I)
NTH = {"første": 0, "øverste": 0, "anden": 1, "næste": 1, "tredje": 2, "sidste": -1}
MORE = re.compile(r"^(?:fortæl|sig|læs|uddyb)(?: mig)?(?: lidt)?(?: mere)?(?: om)? (?:den |nyhed(?:en)? |nummer )*(?P<n>første|øverste|anden|næste|tredje|sidste|et|en|to|tre|1|2|3)(?: nyhed(?:en)?)?$")
ASK = re.compile(r"vigtig\w* nyhed|\boverskrift|\bdagens nyheder$")
GO = re.compile(r"^(?:ja )?(?:vis |læs |gennemgå |tag )?(?:mig )?(?:de |mine )?(?:(?:nye |fundne |foreslåede )*forslag(?:ene)?|(?:nye |fundne |foreslåede )+(?:aftaler|frister)|(?:aftaler|frister)(?= (?:fra|i) ))(?: (?:fra|i) (?:mine |min )?(?:mails?|mailene|indbakken))?$|^(?:er der|har du fundet|fandt du)\b.*\b(?:aftaler|forslag|frister)\b.*\bmail")


def short(x, n: int) -> str:
    return re.sub(r"\s+", " ", re.sub(r"https?://\S+", "", str(x or ""))).strip()[:n]


def when(x) -> int | None:
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})", str(x or "").strip())
    return int(m[1]) * 60 + int(m[2]) if m and int(m[1]) < 24 and int(m[2]) < 60 else None


class Watch:
    def __init__(self, core, path):
        self.core, self.path = core, path
        self.o, self.ha, self.mail = core.o, core.ha, core.data.mail
        self.finds: dict[str, dict] = {}
        self.top: dict = {}
        self.queue: list[tuple[float, str, str]] = []
        self.busy = asyncio.Lock()
        try:
            d = json.loads(path.read_text("utf-8"))
        except (OSError, ValueError):
            d = {}
        d = d if isinstance(d, dict) else {}
        self.state = {"mail": dict(d.get("mail") or {}), "told": list(d.get("told") or []), "day": d.get("day"), "scans": int(d.get("scans") or 0), "sent": int(d.get("sent") or 0)}
        self.fresh = not self.state["mail"]  # første gang: gennemgå indbakken uden at sende beskeder
        self.mail.finds = self.view
        self.news_at = 0.0
        self.failed = 0.0

    # ---------- Tilstand ----------
    def save(self):
        s = self.state
        s["mail"], s["told"] = dict(list(s["mail"].items())[-400:]), s["told"][-200:]
        try:
            self.path.write_text(json.dumps(s), "utf-8")
        except OSError as err:
            log.warning("Vagten kunne ikke gemme: %s", err)

    def today(self) -> date:
        d = self.core.clock().date()
        if self.state["day"] != d.isoformat():
            self.state.update(day=d.isoformat(), scans=0, sent=0)
        return d

    def on(self) -> bool:
        return bool(self.o["mail_watch"] and self.o["ai_task_entity"])

    def open(self) -> list[dict]:
        d = self.today()
        for k in [k for k, f in self.finds.items() if f["day"] < d]:
            self.close(k)
        return sorted(self.finds.values(), key=lambda f: (f["day"], f["start"] or 0))

    def view(self) -> list[dict]:
        return [{"id": f["id"], "uid": f["uid"], "kind": f["kind"], "title": f["title"], "when": agenda.say_when(f), "day": f["day"].isoformat(), "place": f["place"], "why": f["why"], "from": f["from"]} for f in self.open()]

    def close(self, key: str):
        f = self.finds.pop(key, None)
        if f and not any(x["uid"] == f["uid"] for x in self.finds.values()):
            self.state["mail"][f["uid"]] = "klar"
            self.save()

    # ---------- Mails ----------
    def skip(self, m: dict) -> bool:
        """Reklamer og nyhedsbreve bliver i huset og sendes ikke til AI."""
        body = m["subject"] + " " + m["text"]
        return len(m["text"]) < 15 or bool(BULK.search(body) and not (REAL.search(m["subject"]) or BILLS.search(m["subject"]) or CARRIERS.search(m["from"])))

    async def scan(self):
        if not self.on() or self.busy.locked() or time.time() - self.failed < 900:
            return
        today, st = self.today(), self.state["mail"]
        live = {f["uid"] for f in self.finds.values()}
        new = [m for m in self.mail.all() if m["text"] and (m["uid"] not in st or (st[m["uid"]] == "åben" and m["uid"] not in live))]
        for m in [m for m in new if self.skip(m)]:
            st[m["uid"]] = "sprunget"
            new.remove(m)
        if not new:
            return
        if self.state["scans"] >= SCANS:
            return
        async with self.busy:
            part = new[:6]
            old = {m["uid"] for m in part if st.get(m["uid"]) == "åben"}
            self.state["scans"] += 1
            try:
                now = self.core.clock()
                r = loose_json(await self.core.write(
                    f"I dag er det {agenda.DAYS[now.weekday()]} den {today.isoformat()}. Du er sekretær. Find konkrete aftaler og frister, som modtageren selv skal nå eller møde op til. "
                    "Medtag ikke reklamer, tilbud, arrangementer modtageren ikke er tilmeldt eller indkaldt til, eller datoer i fortiden. "
                    'Svar kun med JSON: {"fund": [{"nr": 1, "type": "aftale" eller "frist", "titel": "højst 6 ord", "dato": "ÅÅÅÅ-MM-DD", "tid": "TT:MM" eller null, "slut": "TT:MM" eller null, "sted": "" , '
                    '"hvorfor": "højst 14 ord", "haster": true kun hvis en tid er flyttet eller aflyst, eller fristen er inden for 2 dage}]}. En regning er en frist på forfaldsdagen. Er der ingen, så svar {"fund": []}.',
                    self.mail.sheet(part, 2500)))
                if not isinstance(r.get("fund"), list):
                    raise SourceError("svaret kunne ikke læses")
            except FAILS as err:
                self.failed = time.time()
                log.info("Mails blev ikke gennemgået: %s", err)
                self.save()
                return
            for m in part:
                st[m["uid"]] = "ingen"
            for x in r["fund"][:12]:
                f = self.read(x, part, today)
                if not f or await self.known(f):
                    continue
                self.finds[f["id"]] = f
                st[f["uid"]] = "åben"
                if x.get("haster") is True and not self.fresh and f["uid"] not in old:
                    self.tell(f"mail:{f['id']}", "Fra din mail", f"{f['title']}: {agenda.say_when(f)}. {f['why']}")
            if len(new) <= 6:
                self.fresh = False
            self.save()
        await self.push()

    @staticmethod
    def read(x, part: list[dict], today: date) -> dict | None:
        """AI-svaret er kun et forslag. Alt, der ikke er en rigtig dato i den nærmeste fremtid, bliver kasseret."""
        try:
            m, day = part[int(x["nr"]) - 1], date.fromisoformat(str(x["dato"]))
            title = short(x["titel"], 80)
            assert int(x["nr"]) > 0 and title and today <= day <= today + timedelta(days=550)
        except (KeyError, ValueError, IndexError, TypeError, AssertionError):
            return None
        a, b = when(x.get("tid")), when(x.get("slut"))
        kind = "frist" if x.get("type") == "frist" else "aftale"
        if kind == "frist":
            title, a = title if title.lower().startswith("frist") else "Frist: " + title, None
        return {"id": f"{m['uid']}/{day.isoformat()}/{a}", "uid": m["uid"], "kind": kind, "title": title[:1].upper() + title[1:], "day": day, "start": a, "end": (b if b and b > a else a + 60) if a is not None else None,
                "shared": False, "place": short(x.get("sted"), 100), "why": short(x.get("hvorfor"), 140), "from": m["from"], "subject": m["subject"]}

    async def known(self, f: dict) -> bool:
        """Står den allerede i kalenderen på samme dag, bliver den ikke foreslået igen."""
        if f["id"] in self.finds:
            return True
        try:
            c = await self.core.data.calendar(1, own=True, start=f["day"])
        except FAILS:
            return False
        ws = {w[:5] for w in re.findall(r"\w{4,}", f["title"].lower()) if w != "frist"}
        for e in c["events"]:
            a = datetime.fromisoformat(e["start"])
            same = ws & {w[:5] for w in re.findall(r"\w{4,}", e["title"].lower())}
            if same and (e["all_day"] or f["start"] is None or a.hour * 60 + a.minute == f["start"]):
                return True
        return False

    async def push(self):
        await self.core.cast([s for s in self.core.screens.values() if self.core.private(s)], type="finds", n=len(self.open()))

    # ---------- Nyheder ----------
    async def headlines(self) -> tuple[dict, str]:
        """Højst tre vigtige overskrifter. Samme svar genbruges i en time."""
        if self.top and time.time() - self.top["t"] < 3600:
            return self.top["data"], self.top["text"]
        got = await asyncio.gather(*(self.core.src.news(c, "24h") for c in ("bornholm", "danmark", "verden")), return_exceptions=True)
        items = [{**i, "area": n["label"]} for n, k in zip(got, (8, 14, 14)) if isinstance(n, dict) and not (n["widened"]) for i in n["items"][:k]]
        items = list({i["url"]: i for i in reversed(items)}.values())[::-1]  # samme historie kan stå under flere emner
        if not items:
            if all(isinstance(n, Exception) for n in got):
                raise SourceError("nyhedskilderne svarer ikke")
            return {"items": [], "top": 0}, "Ingen store nyheder i dag."
        pick = []
        try:
            r = loose_json(await self.core.write(
                "Du er nyhedsredaktør for en familie i Rønne på Bornholm. Vælg højst 3 nyheder, der er virkelig vigtige at kende i dag. Det, der rammer Bornholm direkte, kommer først: færger, strøm, vejr, veje og sikkerhed. "
                "Sport, kendte, kuriosa og enkeltstående ulykker er ikke vigtige. Er intet vigtigt, så lad listen være tom. "
                'Svar kun med JSON: {"vigtige": [{"nr": 1, "saetning": "én kort sætning, der kan læses højt"}]}',
                "\n".join(f"[{i}] {x['area']}: {x['title']}. {x['text'][:160]}" for i, x in enumerate(items, 1))))
            if not isinstance(r.get("vigtige"), list):
                raise SourceError("svaret kunne ikke læses")
            for x in r["vigtige"][:3]:
                if isinstance(x, dict) and str(x.get("nr", "")).isdigit() and 1 <= int(x["nr"]) <= len(items):
                    pick.append({**items[int(x["nr"]) - 1], "say": short(x.get("saetning"), 220) or items[int(x["nr"]) - 1]["title"]})
        except FAILS as err:
            log.info("Overskrifter uden AI: %s", err)
            pick = [{**i, "say": i["title"]} for i in items[:3]]
            return {"items": pick + items[3:9], "top": 0}, "Overskrifterne: " + " ".join(i["say"].rstrip(".") + "." for i in pick)
        rest = [i for i in items if i["url"] not in {p["url"] for p in pick}]
        data = {"items": pick + rest[:9 - len(pick)], "top": len(pick)}
        text = ("Vigtigt i dag: " if len(pick) > 1 else "En vigtig nyhed i dag: ") + " ".join(p["say"].rstrip(".") + "." for p in pick) if pick else "Ingen store nyheder i dag."
        self.top = {"t": time.time(), "data": data, "text": text}
        return data, text

    async def more(self, word: str) -> str:
        n = NTH.get(word, {"en": 0, "et": 0, "1": 0, "to": 1, "2": 1, "tre": 2, "3": 2}.get(word, 0))
        have = self.top.get("data", {"items": [], "top": 0})
        items = have["items"][:have["top"] or 3]
        if not items or n >= len(items):
            return ""
        i = items[n]
        return f"{i['title'].rstrip('.')}. {i['text'].rstrip('.')}. Kilden er {i['source']}, og hele artiklen kan åbnes på skærmen." if i["text"] else f"Jeg har kun overskriften: {i['title']}. Kilden er {i['source']}."

    async def big(self):
        """Holder øje med store hændelser. Kun overskrifter, der ligner et varsel, bliver sendt til AI."""
        if not (self.o["notify_entity"] and self.o["ai_task_entity"]) or time.time() - self.news_at < 1200:
            return
        self.news_at = time.time()
        got = await asyncio.gather(*(self.core.src.news(c, "24h") for c in ("bornholm", "danmark")), return_exceptions=True)
        new = [i for n in got if isinstance(n, dict) for i in n["items"] if time.time() - i["t"] < 3 * 3600 and BIG.search(i["title"] + " " + i["text"]) and "n:" + i["url"] not in self.state["told"]][:8]
        if not new:
            return
        self.state["told"] += ["n:" + i["url"] for i in new]
        self.save()
        r = loose_json(await self.core.write(
            "En familie i Rønne på Bornholm vil kun forstyrres på telefonen ved noget, der rammer dem direkte lige nu, eller en meget stor national hændelse. Aflyste færger til Bornholm, strømsvigt, farligt vejr, forurenet drikkevand og evakuering tæller. Almindelige nyheder tæller ikke. "
            'Svar kun med JSON: {"nr": nummeret eller 0 hvis ingen, "besked": "én kort sætning"}', "\n".join(f"[{i}] {x['title']}. {x['text'][:200]}" for i, x in enumerate(new, 1))))
        n = str(r.get("nr", "0"))
        if n.isdigit() and 1 <= int(n) <= len(new):
            self.tell("big:" + new[int(n) - 1]["url"], "Vigtig nyhed", short(r.get("besked"), 200) or new[int(n) - 1]["title"])

    # ---------- Beskeder på mobilen ----------
    def tell(self, key: str, title: str, text: str):
        if not self.o["notify_entity"] or key in self.state["told"]:
            return
        self.state["told"].append(key)
        self.queue.append((time.time(), title, text[:230]))

    def due(self):
        """Frister og aftaler fra mails, som stadig venter på svar, dagen før."""
        n = self.core.clock()
        if n.hour >= 8:
            for f in self.open():
                if (f["day"] - n.date()).days <= 1:
                    self.tell(f"due:{f['id']}", "Venter på dig", f"{f['title']}: {agenda.say_when(f)}. Den står ikke i kalenderen endnu.")

    async def send(self):
        e = self.o["notify_entity"]
        self.today()
        self.queue = [q for q in self.queue if time.time() - q[0] < 14 * 3600]  # gammelt nyt er ikke en besked værd
        if self.core.rem and self.core.rem.mode(self.core.clock().timestamp()) == "DO NOT DISTURB":
            return  # beskederne venter i køen, til der må forstyrres igen
        while self.queue and DAY[0] <= self.core.clock().hour < DAY[1] and self.state["sent"] < NOTICES:
            if self.ha.platform_of.get(e) != "mobile_app":
                log.warning("Beskeder sendes kun til Home Assistants mobilapp, ikke %s", e)
                self.queue.clear()
                return
            _, title, text = self.queue[0]
            await self.ha.service("notify", "send_message", {"title": f"Jarvis · {title}", "message": text}, {"entity_id": e})
            self.queue.pop(0)
            self.state["sent"] += 1
            self.save()

    async def run(self):
        while True:
            await asyncio.sleep(TICK)
            if not self.ha.connected:
                continue
            for job in (self.scan, self.big, self.send):
                try:
                    if job == self.send:
                        self.due()
                    await job()
                except asyncio.CancelledError:
                    raise
                except FAILS as err:
                    log.info("Vagten: %s: %s", type(err).__name__, err)
                except Exception:
                    log.exception("Uventet fejl i vagten")
