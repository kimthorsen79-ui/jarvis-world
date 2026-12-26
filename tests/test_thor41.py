"""THOR 4.1: rettelser, afbrydelser, dubletter, privatliv, påmindelser og tale. Syntetiske data, styret tid, ingen netværk.

Kør: PYTHONPATH=jarvis_world pytest tests/test_thor41.py
"""
import asyncio, importlib, json, os, tempfile
from pathlib import Path
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import pytest
os.environ.setdefault("JWC_DATA", tempfile.mkdtemp())
from app import core as core_mod, data as data_mod, settings
TZ = ZoneInfo("Europe/Copenhagen"); MON = datetime(2027, 1, 4, 9, 0, tzinfo=TZ); SECRET = "Syntetisk-Zebra-7731"
OWN, FAM = "calendar.egen", "calendar.familie"


class HA:
    """Efterligner Home Assistant. mode styrer, hvordan en skrivning ender."""
    def __init__(self):
        self.calls, self.events, self.items, self.mode, self.delay = [], {OWN: [], FAM: []}, [], "ok", 0
        s = lambda e, v="off", **a: {"entity_id": e, "state": v, "attributes": {"friendly_name": e.split(".")[1], **a}}
        self.states = {x["entity_id"]: x for x in (s(OWN), s(FAM), s("conversation.claude", "unknown"), s("conversation.gemini", "unknown"), s("todo.huskeliste"), s("notify.mobil", "unknown"))}
        self.platform_of = {"conversation.claude": "anthropic", "conversation.gemini": "google_generative_ai_conversation", "notify.mobil": "mobile_app"}
        self.area_of, self.config, self.connected, self.script = {}, {}, True, []
    async def call(self, t, **k): return {"pipelines": [{"id": a, "conversation_engine": f"conversation.{a}", "tts_engine": "tts.x", "tts_voice": ""} for a in ("claude", "gemini")]}
    async def service(self, d, s, data, target=None, response=False, timeout=60):
        self.calls.append((d, s, data, target))
        if s == "get_events":
            if self.mode == "læs-fejl": raise ConnectionError("Home Assistant er ikke forbundet")
            return {"response": {e: {"events": [x for x in self.events.get(e, []) if x["end"] > data["start_date_time"] and x["start"] < data["end_date_time"]]} for e in target["entity_id"]}}
        if s == "get_items": return {"response": {e: {"items": [{"summary": x, "uid": x, "status": "needs_action"} for x in self.items]} for e in (target["entity_id"] if isinstance(target["entity_id"], list) else [target["entity_id"]])}}
        if s in ("create_event", "add_item"):
            if self.delay: await asyncio.sleep(self.delay)
            if self.mode == "afvist": raise RuntimeError("Kalenderen afviste aftalen")
            if self.mode != "væk-før":
                if s == "create_event": self.events[target["entity_id"]].append({"summary": data["summary"], "start": data.get("start_date_time") or data["start_date"], "end": data.get("end_date_time") or data["end_date"]})
                else: self.items.append(data["item"])
            if self.mode in ("væk-efter", "væk-før"): raise ConnectionError("Home Assistant er ikke forbundet")
            if self.mode == "timeout": raise TimeoutError
        if d == "notify" and self.mode == "notify-timeout": raise TimeoutError
        if d == "notify" and self.mode == "notify-fejl": raise RuntimeError("afvist")
        return {"response": {}}
    async def stream(self, t, wait, /, **p):
        self.calls.append(("ai", p["pipeline"], p["input"]["text"], None)); yield {"type": "run-start", "data": {"conversation_id": "C", "tts_output": {"url": "/x/y.wav"}}}
        for ev in self.script or [{"type": "intent-end", "data": {"intent_output": {"response": {"response_type": "action_done", "speech": {"plain": {"speech": "Svar"}}}, "conversation_id": "C"}}}]: yield ev
        yield {"type": "run-end"}
    def made(self, s="create_event"): return [c for c in self.calls if c[1] == s]


class Sock:
    def __init__(self, user=""): self.out, self.headers = [], {"x-remote-user-id": user} if user else {}
    async def send_json(self, m): self.out.append(m)
    async def receive_text(self): await asyncio.sleep(3600)
    def said(self): return [m.get("text") or m.get("say") or m.get("title") for m in self.out if m["type"] in ("say", "approve", "error")]


class World:
    def __init__(self, mp, tmp, **opts):
        self.t = MON; mp.setattr(settings, "DATA_DIR", tmp)
        for m in (core_mod, data_mod): mp.setattr(m, "now", lambda: self.t)
        self.ha = HA(); self.o = {**settings.DEFAULTS, "conversation_agent": "conversation.claude", "conversation_agent_2": "conversation.gemini", "calendars": [FAM], "own_calendar": OWN, "todo_lists": ["todo.huskeliste"], "reminders": True, **opts}
        self.mp = mp; self.new()
    def new(self):
        """Ny kerne med samme disk: en genstart."""
        class Src:
            class c:
                health = {}
                @staticmethod
                async def get(k, ttl, f, source=""): return {"data": await f()}
        class D: tour = (0, [])
        self.core = core_mod.Core(self.ha, None, Src, self.o, D(), lambda: []); self.core.clock = lambda: self.t; return self.core
    def screen(self, kind="pc", user="", known=True):
        s = core_mod.Screen(Sock(user)); self.core.screens[s.id] = s
        if known: s.kind, s.real = kind, kind; setattr(s, "known", True)
        return s
    async def say(self, s, *lines):
        for x in lines: s.sock.out.clear(); await self.core.guard(s, x, False)
        return s.sock.said()


@pytest.fixture
def w(monkeypatch, tmp_path): return World(monkeypatch, tmp_path)
def go(c): return asyncio.run(c)
def rem(w, who=None): return [r for r in w.core.rem.all() if who is None or r["owner"] == who]
def local(r): return [datetime.fromtimestamp(x, TZ) for x in r]


# ---------- Rettelser af en ventende aftale (afsnit 09) ----------
def test_pending_event_is_corrected_not_duplicated(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14"); a = await w.say(s, "Nej, torsdag i stedet"); assert not w.ha.made() and "torsdag" in a[-1], a
        await w.say(s, "ja"); return w.ha.events[OWN]
    ev = go(run()); assert [e["start"][:16] for e in ev] == ["2027-01-07T14:00"], ev
def test_pending_event_time_is_corrected(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14", "Nej, klokken 15 i stedet", "ja"); return w.ha.events[OWN]
    ev = go(run()); assert [(e["start"][:16], e["end"][:16]) for e in ev] == [("2027-01-08T15:00", "2027-01-08T16:00")], ev
def test_yes_to_ai_does_not_approve_an_old_event(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14", "Hvem skrev Hamlet", "ja"); return w.ha.made()
    assert go(run()) == [], "et ja til AI'ens spørgsmål må ikke oprette den gamle aftale"


# ---------- Uklar udførelse og dubletter (T03) ----------
@pytest.mark.parametrize("mode", ["væk-efter", "timeout"])
def test_lost_answer_is_checked_and_never_doubled(w, mode):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14"); w.ha.mode = mode; a = await w.say(s, "ja"); w.ha.mode = "ok"
        assert "ikke oprettet" not in a[-1], a
        await w.say(s, "Sæt tandlæge på fredag klokken 14", "ja"); return w.ha.events[OWN]
    assert len(go(run())) == 1
def test_unknown_result_is_said_plainly(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14"); w.ha.mode = "væk-før"; return await w.say(s, "ja")
    a = go(run()); assert "Jeg kan ikke se, om det lykkedes. Jeg har ikke prøvet igen." in a[-1], a
def test_rejected_event_is_a_clear_failure(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14"); w.ha.mode = "afvist"; return await w.say(s, "ja")
    assert "ikke oprettet" in go(run())[-1]
def test_interrupting_speech_does_not_lose_track_of_a_write(w):
    async def run():
        s = w.screen(); await w.say(s, "Sæt tandlæge på fredag klokken 14"); w.ha.delay = .1; s.sock.out.clear()
        s.job = w.core.bg(w.core.guard(s, "ja", False)); await asyncio.sleep(.03); w.core.stop(s); await asyncio.sleep(.25); w.ha.delay = 0
        a = await w.say(s, "Sæt tandlæge på fredag klokken 14", "ja"); return w.ha.events[OWN], w.ha.made(), a
    ev, made, a = go(run()); assert len(ev) == 1 and len(made) == 1, (ev, a)
def test_same_item_is_not_added_twice(w):
    async def run():
        s = w.screen(); w.ha.mode = "timeout"; await w.say(s, "Tilføj mælk til huskelisten"); w.ha.mode = "ok"; await w.say(s, "Tilføj mælk til huskelisten"); return w.ha.items
    assert go(run()) == ["mælk"]
def test_no_second_agent_after_a_tool_was_used(w):
    async def run():
        s = w.screen(); w.ha.script = [{"type": "intent-progress", "data": {"chat_log_delta": {"tool_calls": [{"tool_name": "HassTurnOn"}]}}}, {"type": "error", "data": {"code": "timeout"}}]
        a = await w.say(s, "Hvem skrev Hamlet"); return a, [c[1] for c in w.ha.calls if c[0] == "ai"]
    a, ai = go(run()); assert ai == ["claude"] and "om det lykkedes" in a[-1], (a, ai)


# ---------- Privatliv (T05, T07) ----------
def secret(w): w.ha.events[OWN].append({"summary": SECRET, "start": "2027-01-04T12:00:00+01:00", "end": "2027-01-04T13:00:00+01:00"})
def test_screen_is_not_private_before_it_has_said_what_it_is(w):
    async def run():
        secret(w); s = w.screen(known=False); await w.say(s, "Vis min kalender"); return json.dumps(s.sock.out)
    assert SECRET not in go(run())
@pytest.mark.parametrize("kind", ["tv", "ipad"])
def test_secret_never_reaches_a_shared_screen(w, kind, caplog):
    async def run():
        secret(w); s = w.screen(kind); pc = w.screen("pc"); await w.say(s, "Vis min kalender", "Hvad skal jeg i dag"); a = json.dumps(s.sock.out)
        await w.say(pc, "Vis min kalender på alle skærme"); return a + json.dumps(s.sock.out)
    assert SECRET not in go(run()) + caplog.text
def test_owner_can_see_his_own(w):
    async def run():
        secret(w); s = w.screen("pc"); await w.say(s, "Vis min kalender"); return json.dumps(s.sock.out)
    assert SECRET in go(run())
def test_only_chosen_users_are_private(monkeypatch, tmp_path):
    w = World(monkeypatch, tmp_path, private_users=["U-KIM"])
    async def run():
        secret(w); a, b = w.screen("pc", "U-KIM"), w.screen("pc", "U-GÆST"); await w.say(a, "Vis min kalender"); await w.say(b, "Jeg er Kim, vis min kalender"); return json.dumps(a.sock.out), json.dumps(b.sock.out)
    a, b = go(run()); assert SECRET in a and SECRET not in b


# ---------- Svarnumre (T06) ----------
def test_answers_carry_the_number_of_their_question(w):
    async def run():
        s = w.screen(); s.sock.out.clear(); await w.core.guard(s, "Hvem skrev Hamlet", False, 7); return [m.get("rid") for m in s.sock.out]
    r = go(run()); assert r and set(r) == {7}


# ---------- Påmindelser (afsnit 09 og 11, T04, T05, T08) ----------
def test_kims_example(w):
    async def run():
        s = w.screen(); a = await w.say(s, "Mind mig om at ringe fredag klokken 10."); i = rem(w)[0]["id"]; b = await w.say(s, "Nej, torsdag i stedet."); return i, a, b
    i, a, b = go(run()); r = rem(w); assert len(r) == 1 and r[0]["id"] == i and local(r[0]["due"]) == [datetime(2027, 1, 7, 10, tzinfo=TZ)], r
    assert a[-1] == "Jeg minder dig om det fredag klokken 10." and b[-1] == "Så er den flyttet til torsdag klokken 10.", (a, b)
def test_another_user_can_neither_read_nor_change(w):
    async def run():
        a, b = w.screen("pc", "U1"), w.screen("pc", "U2"); await w.say(a, f"Mind mig om {SECRET} fredag klokken 10"); before = rem(w)
        x = [await w.say(b, q) for q in ("Hvilke påmindelser har jeg", "Flyt påmindelsen til torsdag", f"Slet påmindelsen om {SECRET}")]; return before, rem(w), json.dumps(x)
    a, b, x = go(run()); assert a == b and SECRET not in x
def test_two_candidates_ask_and_change_nothing(w):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe til Bo fredag klokken 10", "Mind mig om at købe ind fredag klokken 12"); w.t += timedelta(minutes=30); before = rem(w); a = await w.say(s, "Flyt påmindelsen til torsdag"); return before, rem(w), a
    a, b, said = go(run()); assert a == b and said[-1].startswith("Hvilken"), said
def test_late_correction_of_an_older_version_changes_nothing(w):
    async def run():
        a, b = w.screen("pc", "U1"), w.screen("mobil", "U1"); await w.say(a, "Mind mig om at ringe fredag klokken 10"); await w.say(b, "Flyt påmindelsen om at ringe til onsdag"); before = rem(w); said = await w.say(a, "Nej, torsdag i stedet"); return before, rem(w), said
    a, b, said = go(run()); assert a == b and "ændret i mellemtiden" in said[-1], said
def test_correction_after_a_dropped_connection(w):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe fredag klokken 10"); w.new(); s = w.screen(); return await w.say(s, "Flyt påmindelsen om at ringe til torsdag")
    go(run()); r = rem(w); assert len(r) == 1 and local(r[0]["due"])[0].day == 7
def test_same_reminder_twice_is_one(w):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe fredag klokken 10", "Mind mig om at ringe fredag klokken 10")
    go(run()); assert len(rem(w)) == 1
def test_shared_screen_cannot_hold_reminders(w):
    async def run():
        s = w.screen("ipad"); return await w.say(s, f"Mind mig om {SECRET} fredag klokken 10")
    a = go(run()); assert not rem(w) and SECRET not in a[-1]

PARK = "Mind mig om parkeringsskiven klokken 11, 13 og 14 alle hverdage"
def days(w, n=9):
    out = []
    for d in range(n): w.t = MON.replace(hour=0, minute=1) + timedelta(days=d); w.core.rem.plan(w.t.timestamp()); out += [x for x in w.core.rem.occ()]
    return sorted({(datetime.fromtimestamp(x["due"], TZ).strftime("%a %H")) for x in out}), len({x["id"] for x in out})
def test_parking_disc_is_one_group(w):
    async def run(): return await w.say(w.screen(), PARK)
    go(run()); r = rem(w); assert len(r) == 1
    d, n = days(w, 7); assert d == sorted(f"{x} {h}" for x in ("Mon", "Tue", "Wed", "Thu", "Fri") for h in (11, 13, 14)), d
def test_snoozing_one_leaves_the_others(w):
    async def run():
        s = w.screen(); await w.say(s, PARK); w.t = MON.replace(hour=11, minute=0, second=5); await w.core.rem_tick(); q = await w.say(s, "Udsæt 10 minutter"); return q
    q = go(run()); x = {datetime.fromtimestamp(o["due"], TZ).hour: o for o in w.core.rem.occ() if datetime.fromtimestamp(o["due"], TZ).day == 4}
    assert x[11]["state"] == "DEFERRED" and round(x[11]["next"] - w.t.timestamp()) == 600 and x[13]["state"] == x[14]["state"] == "SCHEDULED" and x[13]["next"] == x[13]["due"], (q, x)
def grab(x):
    import os
    from app.reminders import Reminders
    return [{**r, "pid": os.getpid()} for r in Reminders(x[0]).reserve(x[1])]
def test_two_processes_only_one_may_send(w):
    from app.reminders import Reminders
    async def run(): await w.say(w.screen(), "Mind mig om at ringe i dag klokken 10")
    go(run()); a, b = w.core.rem, Reminders(settings.DATA_DIR / "reminders.db"); t = MON.replace(hour=10).timestamp() + 1
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(4) as p: got = list(p.map(grab, [(str(settings.DATA_DIR / "reminders.db"), t)] * 32))
    assert sum(len(x) for x in got) == 1
def run_due(w, mode="ok", screen=True):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe i dag klokken 10"); w.t = MON.replace(hour=10, second=3)
        if not screen: w.core.screens.clear()
        w.ha.mode = mode; s.sock.out.clear(); await w.core.rem_tick(); return s
    return go(run())
def test_delivery_and_receipt_are_separate(w):
    s = run_due(w); assert w.core.rem.occ()[0]["state"] == "SENT" and [m["title"] for m in s.sock.out if m["type"] == "approve"] == ["Husk at ringe"]
    go(w.say(s, "ja")); assert w.core.rem.occ()[0]["state"] == "ACKNOWLEDGED"
def test_restart_before_sending_still_sends_once(w):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe i dag klokken 10"); w.new(); s = w.screen(); w.t = MON.replace(hour=10, minute=4); await w.core.rem_tick(); await w.core.rem_tick(); return s
    s = go(run()); assert sum(m["type"] == "approve" for m in s.sock.out) == 1
@pytest.mark.parametrize("ack", [False, True])
def test_restart_after_sending_does_not_repeat(w, ack):
    s = run_due(w); ack and go(w.say(s, "ja")); w.new(); s = w.screen(); go(w.core.rem_tick()); assert not s.sock.out and w.core.rem.occ()[0]["state"] == ("ACKNOWLEDGED" if ack else "SENT")
def test_crash_while_sending_is_unknown_and_not_repeated(w):
    async def run(): await w.say(w.screen(), "Mind mig om at ringe i dag klokken 10")
    go(run()); t = MON.replace(hour=10).timestamp(); assert len(w.core.rem.reserve(t + 1)) == 1; w.new(); s = w.screen(); w.t = MON.replace(hour=10, minute=10); go(w.core.rem_tick()); assert w.core.rem.occ()[0]["state"] == "UNKNOWN" and not s.sock.out
PHONE = {"private_users": ["U1"], "notify_entity": "notify.mobil"}
@pytest.mark.parametrize("mode,state,n", [("ok", "SENT", 1), ("notify-timeout", "UNKNOWN", 1), ("notify-fejl", "SCHEDULED", 3)])
def test_phone_outcomes(monkeypatch, tmp_path, mode, state, n):
    w = World(monkeypatch, tmp_path, **PHONE)
    async def run():
        s = w.screen("pc", "U1"); await w.say(s, "Mind mig om at ringe i dag klokken 10"); w.core.screens.clear(); w.ha.mode = mode
        for m in range(4): w.t = MON.replace(hour=10, minute=m, second=5 + m); await w.core.rem_tick()
    go(run()); got = w.core.rem.occ()[0]["state"]; sent = [c for c in w.ha.calls if c[0] == "notify"]; assert len(sent) == n and (got == state or mode == "notify-fejl" and got == "FAILED"), (got, sent)
def test_nobody_to_tell_waits_then_expires_and_is_listed(w):
    s = run_due(w, screen=False); assert w.core.rem.occ()[0]["state"] == "SCHEDULED"; w.t = MON.replace(hour=11, minute=30); go(w.core.rem_tick()); assert w.core.rem.occ()[0]["state"] == "EXPIRED"
    s = w.screen(); assert "nåede ikke" in go(w.say(s, "Hvilke påmindelser har jeg"))[-1]
def test_pause_and_resume(w):
    async def run():
        s = w.screen(); await w.say(s, PARK, "Sæt påmindelsen om parkeringsskiven på pause"); w.t = MON.replace(hour=11, second=9); s.sock.out.clear(); await w.core.rem_tick(); a = len(s.sock.out)
        await w.say(s, "Genoptag påmindelsen om parkeringsskiven"); w.t = MON.replace(hour=13, second=9); s.sock.out.clear(); await w.core.rem_tick(); return a, sum(m["type"] == "approve" for m in s.sock.out)
    assert go(run()) == (0, 1)
def test_stop_talking_is_not_stop_reminder(w):
    async def run():
        s = w.screen(); await w.say(s, PARK, "Stop"); a = len(rem(w)); await w.say(s, "Stop med at tale"); b = len(rem(w)); x = await w.say(s, "Stop min påmindelse"); return a, b, len(rem(w)), x
    a, b, c, x = go(run()); assert (a, b, c) == (1, 1, 0), x
@pytest.mark.parametrize("day,want", [("den 28/3/2027", ["03:30 +0200"]), ("den 31/10/2027", ["02:30 +0200"]), ("den 27/3/2027", ["02:30 +0100"])])
def test_clock_changes(w, day, want):
    async def run(): return await w.say(w.screen(), f"Mind mig om test {day} klokken 2.30 om natten")
    a = go(run()); r = rem(w); assert [x.strftime("%H:%M %z") for x in local(r[0]["due"])] == want, (r, a)
    w.t = datetime(2027, 11, 2, tzinfo=TZ); t = r[0]["due"][0]; assert len(w.core.rem.reserve(t + 1)) == 1 and w.core.rem.reserve(t + 3700) == []
def test_daily_reminder_keeps_local_time_across_clock_change(w):
    async def run(): await w.say(w.screen(), "Mind mig om medicin klokken 8 hver dag")
    go(run()); h = set()
    for d in (27, 28, 29): w.core.rem.plan(datetime(2027, 3, d, 1, tzinfo=TZ).timestamp()); h |= {datetime.fromtimestamp(o["due"], TZ).strftime("%H:%M") for o in w.core.rem.occ()}
    assert h == {"08:00"}


# ---------- Stilletilstand (T11) ----------
def test_do_not_disturb_expires_also_after_restart(w):
    async def run():
        s = w.screen(); a = await w.say(s, "Forstyr mig ikke den næste time"); w.new(); x = w.core.rem.mode(w.t.timestamp()); w.t += timedelta(minutes=61); return a, x, w.core.rem.mode(w.t.timestamp())
    a, x, y = go(run()); assert x == "DO NOT DISTURB" and y == "ACTIVE", (a, x, y)
@pytest.mark.parametrize("say,aloud", [("Du må gerne tale igen", True), ("Vær stille", False)])
def test_quiet_shows_but_does_not_speak(w, say, aloud):
    async def run():
        s = w.screen(); await w.say(s, "Mind mig om at ringe i dag klokken 10", say); w.t = MON.replace(hour=10, second=3); s.sock.out.clear(); await w.core.rem_tick(); return next(m for m in s.sock.out if m["type"] == "approve")
    assert bool(go(run()).get("silent")) is not aloud


# ---------- Kalenderfejl (T09) ----------
def test_calendar_error_is_never_an_empty_day(w):
    async def run():
        w.ha.mode = "læs-fejl"; s = w.screen(); return await w.say(s, "Vis min kalender")
    a = go(run()); assert a and "ikke noget i kalenderen" not in a[-1] and "Jeg kan ikke hente kalenderen lige nu." in a[-1], a


# ---------- Tale (T10) ----------
@pytest.mark.parametrize("text,want", [
    ("I Rønne er der −2,5 °C.", "I Rønne er der minus to komma fem grader."),
    ("Din påmindelse er flyttet til torsdag den 7. januar kl. 10.05.", "Din påmindelse er flyttet til torsdag den syvende januar klokken ti nul fem."),
    ("Beløbet er 1.249,50 kr.", "Beløbet er tusind to hundrede og niogfyrre kroner og halvtreds øre."),
    ("Jeg kunne ikke bekræfte, at lyset blev slukket.", "Jeg kunne ikke bekræfte, at lyset blev slukket."),
    ("Klokken 13.00 til 14.30.", "Klokken tretten til fjorten tredive."), ("Elprisen er 2,33 kr./kWh", "Elprisen er to komma treogtredive kroner pr. kilowatttime"),
    ("Mødet er kl. 9 på Echo 2", "Mødet er klokken ni på Echo 2"), ("Der er 0 °C og 85 % fugt", "Der er nul grader og femogfirs procent fugt"), ("Saldo: -0,75 kr.", "Saldo: minus femoghalvfjerds øre."),
    ("Version 5.6.0 kører på 192.168.1.2", "Version 5.6.0 kører på 192.168.1.2"), ("Afstanden er 4.850 km", "Afstanden er fire tusind otte hundrede og halvtreds kilometer"), ("Ring 56 95 00 00", "Ring 56 95 00 00"),
    ("**Vigtigt:** se [siden](https://x.dk/a)", "Vigtigt: se siden"), ("Den 21/12 kl. 08:15", "Den enogtyvende december klokken otte femten"), ("Prisen er 1 kr.", "Prisen er en krone."), ("Fra 5-7 °C", "Fra fem til syv grader"),
    ("Det koster 100 kr. i dag", "Det koster hundrede kroner i dag"), ("Vind 12,0 m/s", "Vind tolv komma nul meter i sekundet"), ("I 2027 er der 3 aftaler", "I 2027 er der 3 aftaler")])
def test_speech(text, want):
    from app.speech import spoken
    assert spoken(text) == want


# ---------- Fundet ved gennemgang ----------
@pytest.mark.parametrize("x,want", [
    ("at vende stegen om 20 minutter", "i dag klokken 9.20"), ("at hente børn om to timer", "i dag klokken 11"), ("at ringe om en halv time", "i dag klokken 9.30"), ("at ringe om et kvarter", "i dag klokken 9.15"),
    ("at ringe i aften klokken 8", "i dag klokken 20"), ("at ringe i eftermiddag klokken 3", "i dag klokken 15"), ("at ringe i nat klokken 2", "i morgen klokken 2"), ("at ringe i morgen aften klokken 9", "i morgen klokken 21"),
    ("at ringe i morgen tidlig klokken 6", "i morgen klokken 6"), ("at ringe fredag aften klokken 8", "fredag klokken 20"), ("at tage medicin hver aften klokken 9", "hver dag klokken 21"),
    ("at ringe hver mandag og onsdag klokken 9", "hver mandag og onsdag klokken 9")])
def test_when_is_understood(x, want):
    from app import reminders as R
    p = R.parse(x, MON.replace(hour=9, minute=0, second=0, microsecond=0)); assert R.when(p["rule"], MON.date()) == want and p["title"].split()[0] == "at" and len(p["title"].split()) <= 3, p
@pytest.mark.parametrize("x", ["at ringe i weekenden klokken 9", "at ringe hver anden dag klokken 9", "at ringe hver måned klokken 9", "at ringe mandag og onsdag klokken 9", "at ringe hver time", "at ringe klokken 9 alle hverdage undtagen fredag"])
def test_unclear_repeat_asks_instead_of_guessing(w, x):
    said = go(w.say(w.screen(), "Mind mig om " + x)); assert "ikke holde præcist" in said[-1] and w.core.rem.all() == []
@pytest.mark.parametrize("word", ["ja", "Udsæt 10 minutter"])
def test_card_leaves_every_screen(w, word):
    async def run():
        a, b = w.screen(), w.screen(); await w.say(a, "Mind mig om at ringe i dag klokken 10"); w.t = MON.replace(hour=10, minute=0, second=5); await w.core.rem_tick()
        assert len(w.core.pending) == 2; b.sock.out.clear(); await w.say(a, word); return w.core.pending, [m["type"] for m in b.sock.out]
    left, out = go(run()); assert not left and out == ["approved"], (left, out)
def test_do_not_disturb_holds_phone_messages(w):
    async def run():
        s = w.screen(); await w.say(s, "Forstyr mig ikke den næste time"); wa = w.core.watch; wa.o = {**wa.o, "notify_entity": "notify.mobil"}; w.ha.platform_of = {"notify.mobil": "mobile_app"}; wa.tell("x", "T", "tekst")
        w.t = MON + timedelta(minutes=30); await wa.send(); held = len(wa.queue), len(w.ha.made("send_message")); w.t = MON + timedelta(minutes=61); await wa.send(); return held, len(wa.queue), len(w.ha.made("send_message"))
    assert go(run()) == ((1, 0), 0, 1)
def test_unknown_event_is_not_blindly_repeated_while_calendar_is_down(w):
    async def none(p): return None
    async def run():
        s = w.screen(); w.core.stands = none; w.ha.lose = True
        await w.say(s, "Sæt tandlæge på fredag klokken 14"); key = next(iter(w.core.pending.values())); e = key["event"]
        from app import agenda; from app.core import TZ as Z
        w.core.doubt.add((key["entity"], e["title"].casefold(), agenda.span(e, Z)[0].isoformat())); said = await w.say(s, "ja"); return said, w.ha.made()
    said, made = go(run()); assert "ikke prøvet igen" in said[-1] and not made
def test_app_config_is_valid():
    """Home Assistant afviser hele appen, hvis config.yaml ikke kan læses, eller en liste mangler en startværdi."""
    import yaml
    from app import VERSION
    c = yaml.safe_load((Path(__file__).parents[1] / "jarvis_world" / "config.yaml").read_text("utf-8")); o, sch = c["options"], c["schema"]
    assert c["version"] == VERSION and set(o) <= set(sch) and set(settings.DEFAULTS) - set(sch) <= {"home_name"}, set(settings.DEFAULTS) - set(sch)
    assert not [k for k, v in sch.items() if k not in o and not (isinstance(v, str) and v.endswith("?"))]
    assert o["private_users"] == [] and "reminders" not in o and settings.DEFAULTS["reminders"] is False


@pytest.mark.parametrize("on,answer,want", [(True, "Trist.", ["trist"]), (True, "neutral", []), (True, "Jeg vælger glad, fordi", []), (False, "glad", [])])
def test_feelings_never_touch_the_answer(w, on, answer, want):
    """Følelsen sendes særskilt. Svaret, der læses højt, er uændret, og er valget slået fra, bruges der ikke et ekstra kald."""
    w.core.o.update(feelings_ai=on, ai_task_entity="ai_task.claude"); real, asked = w.ha.service, []
    async def service(d, s, data, *a, **k):
        if s == "generate_data": asked.append(data); return {"response": {"data": answer}}
        return await real(d, s, data, *a, **k)
    w.ha.service = service
    async def go():
        s = w.screen(); sock = s.sock; assert await w.core.run_ai(s, "conversation.claude", "Claude", "hvad så", False) is None; await asyncio.sleep(.05)
        assert [m["text"] for m in sock.out if m["type"] == "final"] == ["Svar"]; assert [m["feel"] for m in sock.out if m["type"] == "feel"] == want; assert len(asked) == int(on)
    asyncio.run(go())
