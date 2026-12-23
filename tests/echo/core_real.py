"""JARVIS-kernen mod rigtig Home Assistant Core 2026.12.3 med lokal kalender, lokal huskeliste og simuleret Claude."""
import asyncio, json, logging, os, sys, tempfile
from datetime import datetime, timedelta
from pathlib import Path
from types import MappingProxyType
import homeassistant  # skal indlæses før httpx
import httpx
TMP = Path(tempfile.mkdtemp()); CFG = TMP / "ha"; CFG.mkdir(); (TMP / "data").mkdir()
os.environ.update(ANTHROPIC_BASE_URL="http://127.0.0.1:8200", JWC_DATA=str(TMP / "data"), JWC_HA_WS="ws://127.0.0.1:8124/api/websocket", JWC_HA_REST="http://127.0.0.1:8124/api")
sys.path.insert(0, str(Path(__file__).parents[2] / "jarvis_world")); sys.path.insert(0, str(Path(__file__).parent))
(CFG / "configuration.yaml").write_text("homeassistant: {name: Test, language: da, country: DK, latitude: 55.1, longitude: 14.7, elevation: 1, unit_system: metric, time_zone: Europe/Copenhagen}\nhttp: {server_port: 8124}\napi:\nwebsocket_api:\nconfig:\nassist_pipeline:\nstt:\ntts:\n")


async def main():
    from homeassistant import bootstrap, runner
    from homeassistant.config_entries import ConfigEntry, ConfigSubentryData
    from ha_sim import stubs
    logging.disable(logging.CRITICAL)
    hass = await bootstrap.async_setup_hass(runner.RuntimeConfig(config_dir=str(CFG), skip_pip=True)); await hass.async_start(); await hass.async_block_till_done()
    from homeassistant.components.assist_pipeline import pipeline as pl
    ear, mouth = stubs(); await hass.data["stt"].async_add_entities([ear]); await hass.data["tts"].async_add_entities([mouth])

    async def entry(domain, data, version=(1, 1), subs=()):
        e = ConfigEntry(version=version[0], minor_version=version[1], domain=domain, title=domain, data=data, source="user", options={}, unique_id=None, subentries_data=list(subs), discovery_keys=MappingProxyType({}))
        await hass.config_entries.async_add(e); await hass.async_block_till_done(); return e
    await entry("local_calendar", {"calendar_name": "Egen", "storage_key": "egen", "import": "create_empty"}); await entry("local_todo", {"todo_list_name": "Huskeliste", "storage_key": "huskeliste"})
    await entry("anthropic", {"api_key": "syntetisk"}, (2, 5), [ConfigSubentryData(data=MappingProxyType({"recommended": True, "prompt": "Du er JARVIS."}), subentry_type="conversation", title="Jarvis", unique_id=None)])
    agent = next(s.entity_id for s in hass.states.async_all("conversation") if s.entity_id != "conversation.home_assistant")
    await hass.data[pl.KEY_ASSIST_PIPELINE].pipeline_store.async_create_item({"name": "J", "language": "da", "conversation_engine": agent, "conversation_language": "da", "stt_engine": "stt.sim", "stt_language": "da-DK", "tts_engine": "tts.sim", "tts_language": "da-DK", "tts_voice": None, "wake_word_entity": None, "wake_word_id": None, "prefer_local_intents": False})
    user = await hass.auth.async_create_system_user("test", group_ids=["system-admin"]); tok = await hass.auth.async_create_refresh_token(user); os.environ["SUPERVISOR_TOKEN"] = hass.auth.async_create_access_token(tok)

    from app import core as C, settings
    from app.ha import HomeAssistant
    from app.cache import Cache
    ha = HomeAssistant(); run = asyncio.create_task(ha.run())
    for _ in range(50):
        await asyncio.sleep(.1)
        if ha.connected: break
    cal, todo = "calendar.egen", "todo.huskeliste"; assert cal in ha.states and todo in ha.states, sorted(ha.states)
    o = {**settings.DEFAULTS, "own_calendar": cal, "todo_lists": [todo], "conversation_agent": agent, "reminders": True}
    class Src: c = Cache(TMP / "data" / "cache")
    class D: tour = (0, [])
    class Sock:
        headers = {}
        def __init__(self): self.out = []
        async def send_json(self, m): self.out.append(m)
    core = C.Core(ha, None, Src, o, D(), lambda: []); s = C.Screen(Sock()); s.known = True; core.screens[s.id] = s; res = []

    async def say(*x):
        for q in x: s.sock.out.clear(); await core.guard(s, q, False)
        return next((m.get("text") or m.get("say") for m in reversed(s.sock.out) if m["type"] in ("say", "error", "approve", "final")), None)
    async def events():
        n = datetime.now().astimezone(); r = await ha.service("calendar", "get_events", {"start_date_time": n.isoformat(), "end_date_time": (n + timedelta(days=20)).isoformat()}, {"entity_id": [cal]}, response=True); return r["response"][cal]["events"]
    def check(name, ok, got): res.append((name, bool(ok), got)); print("BESTÅET" if ok else "FEJLET", "|", name, "|", got, flush=True)
    day = lambda k: "mandag tirsdag onsdag torsdag fredag lørdag søndag".split()[(datetime.now() + timedelta(days=k)).weekday()]

    await say(f"Sæt tandlæge på {day(3)} klokken 14", f"Nej, {day(2)} i stedet"); line = await say("ja"); ev = await events()
    check("rettet aftale oprettes én gang i den rigtige kalender", len(ev) == 1 and ev[0]["start"][:10] == (datetime.now() + timedelta(days=2)).date().isoformat(), line)
    line = await say(f"Sæt tandlæge på {day(2)} klokken 14", "ja"); check("samme aftale igen giver ingen dublet", len(await events()) == 1, line)

    real = ha.call
    async def lost(t, timeout=30, **k):
        r = await real(t, timeout, **k)
        if k.get("service") in ("create_event", "add_item"): raise ConnectionError("Home Assistant er ikke forbundet")
        return r
    ha.call = lost; line = await say(f"Sæt frisør på {day(4)} klokken 10", "ja"); ha.call = real
    n = sum(e["summary"] == "Frisør" for e in await events()); check("svaret forsvinder efter oprettelsen, kalenderen kontrolleres", n == 1 and "står nu" in line, line)
    ha.call = lost; a = await say("Tilføj mælk til huskelisten"); ha.call = real; b = await say("Tilføj mælk til huskelisten")
    items = (await ha.service("todo", "get_items", {}, {"entity_id": [todo]}, response=True))["response"][todo]["items"]; check("tabt svar på huskelisten giver ingen dublet", len(items) == 1, f"{a} / {b}")
    async with httpx.AsyncClient(trust_env=False) as h:
        await h.post("http://127.0.0.1:8200/mode/ok"); line = await say("Hvor langt er der til månen"); check("spørgsmål til Claude gennem Assist", "384.400" in (line or ""), line)
        for m in ("nøgle", "kredit", "kvote"):
            await h.post(f"http://127.0.0.1:8200/mode/{m}"); line = await say("Hvor langt er der til månen"); check(f"fejl fra Claude ({m}) læses ikke op som teknisk tekst", line and "svarer ikke" in line and "API" not in line, line)
    print(f"{sum(x[1] for x in res)} af {len(res)} bestået"); sys.stdout.flush(); os._exit(0 if all(x[1] for x in res) else 1)

asyncio.run(main())
