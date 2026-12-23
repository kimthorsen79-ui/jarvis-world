import json, os, httpx, pytest, websockets, asyncio
B = "http://127.0.0.1:8099/jarvis/api/"; F = "http://127.0.0.1:8123/"; H = httpx.Client(trust_env=False, timeout=30)
async def talk(*says, kind="pc", collect=None, first=None):
    out = []
    async with websockets.connect("ws://127.0.0.1:8099/jarvis/api/core") as w:
        await w.recv(); await w.send(json.dumps({"type": "screen", "kind": kind, "name": "T"}))
        for q in says:
            await w.send(json.dumps(q if isinstance(q, dict) else {"type": "ask", "text": q})); got = []
            while True:
                try: m = json.loads(await asyncio.wait_for(w.recv(), 1.2 if got else 25))
                except TimeoutError: break
                if m["type"] not in ("screens",): got.append(m)
            out.append(got)
    return out
run = lambda *a, **k: asyncio.run(talk(*a, **k))
def last(g, t): return next((m for m in reversed(g) if m["type"] == t), None)
@pytest.mark.parametrize("say,view,word", [("Vis min kalender", "kalender", "Testaftale A"), ("Hvad skal jeg i morgen?", "kalender", "Testaftale C"), ("Hvordan bliver vejret i morgen?", "vejr", "regn"),
    ("Hvad er elprisen?", "energi", "2,33 kroner"), ("Vis musikken", "musik", "Testnummer"), ("Vis mine opgaver", "opgaver", "Huskeliste"), ("Status på huset", "hus", "topvindue"),
    ("Vis mine mails", "mail", "ikke forbundet"), ("Er der pakker på vej", "pakker", None), ("Executive mode", "executive", "arbejdskalender"), ("Systemstatus", "system", "svarer"), ("Hvad er fjernvarmeforbruget", "energi", "ingen måler")])
def test_views(say, view, word):
    g = run(say)[0]; assert last(g, "show")["view"] == view, g
    if word: assert word in last(g, "say")["text"], g
def test_stream_and_routing():
    g = run("Jarvis, tænd lyset i kælderen")[0]
    assert last(g, "final")["ai"] == "Claude" and last(g, "tts")["url"] == "testtoken.wav" and sum(m["type"] == "delta" for m in g) > 4
    assert {m["state"] for m in g if m["type"] == "state"} >= {"analyse", "henter", "modtager"}
    assert last(run("Hvem opfandt telefonen")[0], "final")["ai"] == "Claude"
    assert last(run("Hvad er temperaturen i stuen")[0], "final")["ai"] == "Claude"
def test_failover():
    H.post(F + "fail/claude/1"); assert last(run("Hvem skrev Hamlet")[0], "final")["ai"] == "Gemini"; H.post(F + "fail/claude/0")
    H.post(F + "fail/claude/1"); g = run("Hvad laver mine børn")[0]; H.post(F + "fail/claude/0")
    assert last(g, "error") and not last(g, "final"), "private spørgsmål må ikke gå til nummer to"
def test_mode():
    assert last(run("Brug Gemini", "tænd lyset")[1], "final")["ai"] == "Gemini"; run("skift til auto"); assert "ikke forbundet" in last(run("brug openai")[0], "say")["text"]
def test_stop_cancels():
    n = sum(c[0] == "unsub" for c in H.get(F + "calls").json()); run("fortæl en lang historie om vikinger", ) 
    async def go():
        async with websockets.connect("ws://127.0.0.1:8099/jarvis/api/core") as w:
            await w.send(json.dumps({"type": "ask", "text": "fortæl noget langt"})); await asyncio.sleep(.8); await w.send(json.dumps({"type": "stop"})); await asyncio.sleep(.5)
    asyncio.run(go()); assert sum(c[0] == "unsub" for c in H.get(F + "calls").json()) > n
def test_scene_needs_approval_once():
    ran = lambda: sum(c[:2] == ["script", "turn_on"] for c in H.get(F + "calls").json())
    a = run("Gør huset klar til en hyggelig aften", "nej"); assert last(a[0], "approve") and "Dæmper" in last(a[0], "approve")["about"] and ran() == 0
    a = run("Gør huset klar til en hyggelig aften", "ja"); assert ran() == 1 and "sat i gang" in last(a[1], "say")["text"]
    a = run("Gør huset klar til en hyggelig aften"); assert ran() == 2 and not last(a[0], "approve")
def test_kitchen_blocked():
    assert H.post(B + "tap", json={"kind": "music", "entity": "media_player.kokken", "value": "media_play"}).status_code != 200
    assert H.post(B + "tap", json={"kind": "music", "entity": "media_player.kaelder", "value": "media_stop"}).status_code != 200
    assert H.post(B + "tap", json={"kind": "lock", "entity": "lock.x", "value": "unlock"}).status_code == 403
    assert H.post(B + "tap", json={"kind": "done", "entity": "todo.fremmed", "value": "1"}).status_code == 403
    run("pause musikken"); assert ["media_player", "media_pause", {}, {"x": 0}][:2] in [c[:2] for c in H.get(F + "calls").json()]
def test_add_item():
    run("Tilføj Rød maling til indkøbslisten"); assert any(c[1:3] == ["add_item", {"item": "Rød maling"}] for c in H.get(F + "calls").json() if len(c) > 2)
def test_two_screens():
    async def go():
        async with websockets.connect("ws://127.0.0.1:8099/jarvis/api/core") as tv:
            await tv.send(json.dumps({"type": "screen", "kind": "tv", "name": "TV"})); await asyncio.sleep(.2); g = (await talk("Vis min kalender på fjernsynet"))[0]; got = []
            while True:
                try: got.append(json.loads(await asyncio.wait_for(tv.recv(), .5)))
                except TimeoutError: return g, got
    g, got = asyncio.run(go()); assert last(got, "show")["view"] == "kalender" and not last(g, "show") and "fjernsynet" in last(g, "say")["text"]
    assert "ikke åben" in last(run("Vis min kalender på ipaden")[0], "say")["text"]
def test_alert_and_mail():
    async def go():
        async with websockets.connect("ws://127.0.0.1:8099/jarvis/api/core") as w:
            async with httpx.AsyncClient(trust_env=False) as c:
                for s in ("on", "off"): await c.post(F + "event/state_changed", json={"entity_id": "binary_sensor.smoke", "new_state": {"entity_id": "binary_sensor.smoke", "state": s, "attributes": {"device_class": "smoke", "friendly_name": "Kælder"}}})
                await c.post(F + "event/imap_content", json={"uid": "7", "sender": "noreply@postnord.dk", "subject": "Din pakke er på vej", "text": "hemmelig tekst"})
            got = []
            while True:
                try: got.append(json.loads(await asyncio.wait_for(w.recv(), .6)))
                except TimeoutError: return got
    a = [m["alerts"] for m in asyncio.run(go()) if m["type"] == "alerts"]; assert "Røgalarm" in a[0][0]["text"] and a[1] == []
    assert H.get(B + "view/pakker").status_code == 503, "uden en privat skærm"
    m = last(run("Er der pakker på vej")[0], "show")["data"]; assert m["parcels"][0]["subject"] and "hemmelig" not in json.dumps(m)
    assert H.post(B + "draft", json={"kind": "svar", "uid": "7"}).status_code == 503, "uden en privat skærm"
    async def draft():
        async with websockets.connect("ws://127.0.0.1:8099/jarvis/api/core") as w:
            i = json.loads(await w.recv())["id"]; await w.send(json.dumps({"type": "screen", "kind": "pc", "name": "T"})); await asyncio.sleep(.2)
            async with httpx.AsyncClient(trust_env=False, timeout=30) as c: return (await c.post(B + "draft", json={"kind": "svar", "uid": "7", "s": i})).json()["text"]
    assert "Testkladde" in asyncio.run(draft())
def test_briefing():
    b = last(run("Godaften Jarvis")[0], "briefing"); assert [s["view"] for s in b["steps"] if s["view"] != "nyheder"] == ["kalender", "vejr", "hus"]
    b = last(run("Godmorgen")[0], "briefing"); assert {"vejr", "kalender", "opgaver", "energi"} <= {s["view"] for s in b["steps"]}
def test_document():
    assert H.post(B + "document?name=a.txt", content="Referat fra testmøde med beslutninger".encode()).json()["chars"] > 20
    assert H.post(B + "document?name=a.exe", content=b"x" * 50).status_code == 503
def test_budget():
    r = [last(g, "say") for g in run(*["tænd lampen"] * 1)]
    o = H.get(B + "view/system").json()["data"]["usage"]; assert o["used"] <= o["limit"] and o["by"]
def test_tts(): assert H.get(B + "tts/testtoken.wav").content[:4] == b"RIFF" and H.get(B + "tts/..%2Fx").status_code in (404, 422, 502)

def test_asgard_modules():
    g = run("Vis sikkerheden")[0]; d = last(g, "show")["data"]; assert last(g, "show")["view"] == "sikkerhed" and [c["name"] for c in d["cameras"]] == ["Baghave", "Skur", "Terrasse"] and "frakoblet" in last(g, "say")["text"], g
    f = H.get(B + "view/hus").json()["data"]; assert [x["name"] for x in f["floors"]] == ["Loft", "1. sal", "Stueetage", "Kælder"] and f["lights_on"] == 3
    n = {x["name"]: x["ok"] for x in H.get(B + "view/system").json()["data"]["nodes"]}; assert n["Home Assistant"] and n["Claude"] and n["Windows-pc"] and n["Stemme"]
    assert H.get(B + "camera/camera.baghave").headers["content-type"] == "image/jpeg" and H.get(B + "cover/media_player.kaelder").status_code == 200
    for bad in ("camera/camera.fremmed", "camera/light.stue1", "cover/media_player.kokken", "cover/camera.baghave"): assert H.get(B + bad).status_code == 404, bad
def test_myth_names():
    for say, view in (("Mjølner", "sikkerhed"), ("Åbn Yggdrasil", "system"), ("Vis Valhalla", "musik"), ("Åbn Asgard", "hus"), ("Vis Odin", "kalender")): assert last(run(say)[0], "show")["view"] == view, say
def test_destination():
    g = run("Flyv til Dubai")[0]; d = last(g, "dest")["dest"]; assert last(g, "show")["view"] == "verden" and d["name"] == "Dubai" and d["km"] > 4000 and d["time"], g
def test_no_sensitive_actions():
    for q in ("lås op", "deaktiver alarmen", "send en mail"):
        run(q)
    bad = {"lock", "alarm_control_panel", "notify", "calendar"}; assert not [c for c in H.get(F + "calls").json() if c[0] in bad and c[1] != "get_events"]
@pytest.mark.parametrize("say,word", [("Start håndstyring", "knappen HÅND"), ("Jarvis, styr kloden med hænderne", "knappen HÅND"), ("Slå håndstyring til", "knappen HÅND"), ("Sluk håndstyring", "slukket"), ("Slå håndstyringen fra", "slukket")])
def test_hands(say, word):
    g = run(say)[0]; assert last(g, "show")["view"] == "verden" and word in last(g, "say")["text"], g
@pytest.mark.parametrize("say", ["Top 10 nyheder i verden", "Giv mig de ti vigtigste nyheder i verden"])
def test_world_news_opens_globe(say):
    assert last(run(say)[0], "show")["view"] == "verden"
