"""Efterligner Home Assistants WebSocket- og REST-svar med de formater, den rigtige sendte 21/12-2026. Værdierne er testdata."""
import asyncio, io, json, math, struct, wave
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from zoneinfo import ZoneInfo
import uvicorn
from fastapi import FastAPI, WebSocket, Response, WebSocketDisconnect
TZ = ZoneInfo("Europe/Copenhagen"); app = FastAPI(); calls = []; sub = {}
iso = lambda d: d.isoformat()
def st(e, s, **a): return {"entity_id": e, "state": str(s), "attributes": {"friendly_name": e.split(".")[1].replace("_", " ").capitalize(), **a}, "last_updated": iso(datetime.now(timezone.utc)), "last_changed": iso(datetime.now(timezone.utc) - timedelta(minutes=len(e) * 7))}
def prices(off):
    d = datetime.now(TZ).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=off)
    return [{"hour": iso(d + timedelta(hours=h)), "price": round(1.7 + .7 * math.sin((h - 9) / 24 * 12.6) + (.5 if 17 <= h < 21 else 0), 3)} for h in range(24)]
STATES = [st("weather.hjem", "cloudy", temperature=5.9, humidity=95, wind_speed=27.4, wind_speed_unit="km/h", wind_bearing=200, attribution="Met.no"),
    st("sensor.power", 1478, device_class="power", unit_of_measurement="W"), st("sensor.today", 30030, unit_of_measurement="Wh"), st("sensor.price", 2.3297, unit_of_measurement="DKK/kWh", raw_today=prices(0), raw_tomorrow=prices(1)),
    st("sensor.cost_h", 2.64, unit_of_measurement="kr/t"), st("sensor.cost_d", 83.8, unit_of_measurement="kr"), st("sensor.cost_m", 1497.52, unit_of_measurement="kr."),
    st("sensor.server_power", 245, device_class="power", unit_of_measurement="W", friendly_name="Server Elektrisk effekt"), st("sensor.tv_power", 113, device_class="power", unit_of_measurement="W", friendly_name="Stue-TV Elektrisk effekt"), st("sensor.aircon", .3, device_class="power", unit_of_measurement="kW", friendly_name="Aircondition effekt rå"),
    st("conversation.claude", "unknown", friendly_name="Jarvis"), st("conversation.gemini", "unknown"), st("ai_task.claude", "unknown"), st("calendar.familie", "off", friendly_name="Fælleskalender"), st("calendar.helligdage", "off", friendly_name="Helligdage"),
    st("todo.indkobsliste", 1, friendly_name="Indkøbsliste"), st("todo.huskeliste", 3, friendly_name="Huskeliste"), st("script.hygge", "off", friendly_name="Jarvis – hyggelig aften"),
    st("binary_sensor.smoke", "off", device_class="smoke"), st("binary_sensor.window", "on", device_class="window", friendly_name="Køkken topvindue"), st("binary_sensor.door", "off", device_class="door", friendly_name="Hoveddør"),
    st("alarm_control_panel.alarmo", "disarmed"), st("person.kim", "home"), st("person.sine", "not_home"), st("sensor.batteri", 12, device_class="battery", friendly_name="Bevægelsessensor"),
    st("media_player.kaelder", "playing", friendly_name="Kælder", entity_picture="/api/media_player_proxy/media_player.kaelder?token=x", media_title="Testnummer", media_artist="Testkunstner", volume_level=.3, media_duration=240, media_position=60, media_position_updated_at=iso(datetime.now(timezone.utc))),
    *[st("camera." + n.lower(), "idle", friendly_name=n) for n in ("Baghave", "Terrasse", "Skur")], st("binary_sensor.jarvis_pc", "on"), st("tts.x", "unknown"), st("stt.x", "unknown"), *[st("light." + n, v, friendly_name=n) for n, v in (("stue1", "on"), ("stue2", "on"), ("kaelder1", "off"), ("v1", "on"))],
    st("sensor.kaelder_t", 18.4, device_class="temperature", unit_of_measurement="°C"), st("sensor.loft_t", 11.2, device_class="temperature", unit_of_measurement="°C"),
    st("media_player.kokken", "paused", friendly_name="Køkken")] + [st(f"climate.r{i}", "heat", friendly_name=n, current_temperature=t, temperature=g, hvac_action="heating" if t < g else "idle") for i, (n, t, g) in enumerate([("Stor stue", 22, 22), ("Bryggers", 19.4, 20), ("Soveværelse", 18.2, 18), ("Værelse 1", 20.6, 21.5), ("Værelse 2", 20.1, 19), ("Værelse 3", 19.9, 20), ("Badeværelse", 22.4, 22), ("Køkken", 21.3, 21)])]
PLAT = {"conversation.claude": "anthropic", "conversation.gemini": "google_generative_ai_conversation", "media_player.kaelder": "sonos", "media_player.kokken": "sonos"}
AREAS = {"stue": ("Stor stue", "s"), "bryg": ("Bryggers", "s"), "kel": ("Kælder", "k"), "lof": ("Loft", "l"), **{n.lower().replace(" ", ""): (n, "e") for n in ("Værelse 1", "Værelse 2", "Værelse 3")}, "sov": ("Soveværelse", "s"), "kok": ("Køkken", "s"), "bad": ("Bad", "e")}
AREA = {"light.stue1": "stue", "light.stue2": "stue", "light.kaelder1": "kel", "light.v1": "værelse1", "sensor.kaelder_t": "kel", "sensor.loft_t": "lof", "binary_sensor.window": "kok"}
FAIL = {"claude": False}
def tone():
    b = io.BytesIO(); w = wave.open(b, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes(b"".join(struct.pack("<h", int(9000 * abs(math.sin(i / 2600)) * (math.sin(i * .07) + .5 * math.sin(i * .19)))) for i in range(40000))); w.close(); return b.getvalue()
NEWS = [("Rumænien", "Sortehavet", "Testnyhed om Sortehavet og en lang overskrift, der skal forkortes"), ("Serbien", "Fabrik", "Testnyhed om en fabrik i Serbien"), ("Paris", "Demonstration", "Testnyhed om en demonstration i Paris"),
    ("Libanon", "Fredsbevarere", "Testnyhed om fredsbevarende styrker"), ("Cuba", "Cuba", "Testnyhed om Cuba"), ("DR Congo", "Sundhed", "Testnyhed om sundhed i Congo"), ("Bangladesh", "Valg", "Testnyhed om valg i Bangladesh"),
    ("USA", "Handel", "Testnyhed om handel"), ("Japan", "Jordskælv", "Testnyhed om et jordskælv"), ("INGEN", "Klima", "Testnyhed uden sted")]
def service(m):
    d, s, data = m["domain"], m["service"], m["service_data"]; t = (m.get("target") or {}).get("entity_id"); calls.append([d, s, data, t]); n = datetime.now(TZ)
    if s == "get_events":
        ev = lambda dd, h, x, l=1, **k: {"start": iso((n + timedelta(days=dd)).replace(hour=h, minute=0, second=0, microsecond=0)), "end": iso((n + timedelta(days=dd)).replace(hour=h + l, minute=0, second=0, microsecond=0)), "summary": x, **k}
        al = {"calendar.familie": [ev(0, 9, "Testaftale A"), ev(0, 14, "Testaftale B", 2, location="Rønne"), ev(1, 10, "Testaftale C"), ev(3, 17, "Testaftale D", 3), ev(5, 12, "Testaftale E")], "calendar.helligdage": [{"start": (n + timedelta(days=3)).date().isoformat(), "end": (n + timedelta(days=4)).date().isoformat(), "summary": "Juleaften"}]}
        return {i: {"events": al.get(i, [])} for i in t}
    if s == "get_items": return {i: {"items": [{"summary": x, "uid": str(k), "status": "needs_action"} for k, x in enumerate(["CR2450-batterier"] if "indk" in i else ["Test: bestil tid", "Test: ring tilbage", "Test: pak kuffert"])]} for i in t}
    if s == "get_forecasts":
        k = ["cloudy", "rainy", "partlycloudy", "sunny", "snowy", "windy"]
        if data["type"] == "daily": return {"weather.hjem": {"forecast": [{"condition": k[i], "datetime": iso((n + timedelta(days=i)).replace(hour=12).astimezone(timezone.utc)), "temperature": 6 + i % 3, "templow": 3 + i % 2, "precipitation": [0, 4.8, .2, 0, 2, 1][i], "wind_speed": 20 + 6 * i, "wind_gust_speed": 35 + 6 * i} for i in range(6)]}}
        return {"weather.hjem": {"forecast": [{"condition": "cloudy", "datetime": iso((n + timedelta(hours=i)).replace(minute=0).astimezone(timezone.utc)), "temperature": round(5 + 2 * math.sin(i / 4), 1), "precipitation": max(0, round(math.sin(i / 3), 1)), "wind_speed": 25} for i in range(48)]}}
    if s == "generate_data" and data["task_name"] == "Dagens verdensnyheder":
        if FAIL.get("nyheder"): return {"data": "Beklager"}
        return {"data": "\n".join(f"{2 * k}|{x[0]}|{x[1]}|{x[2]}|Testresumé nummer {k + 1}. Det er ikke en rigtig nyhed." for k, x in enumerate(NEWS))}
    if s == "generate_data": return {"data": "Testkladde\n- punkt et\n- punkt to"}
    return {}
@app.websocket("/ws")
async def ws(w: WebSocket):
    await w.accept(); await w.send_json({"type": "auth_required"}); await w.receive_json(); await w.send_json({"type": "auth_ok"}); runs = {}
    async def run(i, m):
        agent = m["pipeline"]; ev = lambda k, d=None: w.send_json({"id": i, "type": "event", "event": {"type": k, "data": d}})
        await ev("run-start", {"conversation_id": "C-" + agent, "tts_output": {"url": "/api/tts_proxy/testtoken.wav", "stream_response": True}}); await ev("intent-start", {})
        if FAIL.get(agent): await ev("error", {"code": "intent-failed"}); return await ev("run-end")
        await asyncio.sleep(.3); await ev("intent-progress", {"chat_log_delta": {"role": "assistant"}}); await ev("intent-progress", {"chat_log_delta": {"tool_calls": [{"tool_name": "x"}]}}); await asyncio.sleep(.3); await ev("intent-progress", {"chat_log_delta": {"role": "tool_result", "tool_result": {}}}); await ev("intent-progress", {"chat_log_delta": {"role": "assistant"}})
        words = f"Testsvar fra {agent} på: {m['input']['text']}. Andet?".split(" ")
        for k, x in enumerate(words): await ev("intent-progress", {"chat_log_delta": {"content": (" " if k else "") + x}, **({"tts_start_streaming": True} if k == 3 else {})}); await asyncio.sleep(.06)
        await ev("intent-end", {"intent_output": {"response": {"response_type": "action_done", "speech": {"plain": {"speech": " ".join(words)}}}, "conversation_id": "C-" + agent, "continue_conversation": True}}); await ev("tts-end", {"tts_output": {"url": "/api/tts_proxy/testtoken.wav"}}); await ev("run-end")
    try:
        while True:
            m = await w.receive_json(); t, i, r = m["type"], m["id"], None
            if t == "get_states": r = STATES
            elif t == "get_config": r = {"latitude": 55.1, "longitude": 14.7, "time_zone": "Europe/Copenhagen", "version": "test", "location_name": "Rønne"}
            elif t == "config/entity_registry/list": r = [{"entity_id": s["entity_id"], "platform": PLAT.get(s["entity_id"], "x"), "area_id": AREA.get(s["entity_id"]) or next((k for k, n in AREAS.items() if s["entity_id"].startswith("climate.") and s["attributes"]["friendly_name"] == n[0]), None)} for s in STATES]
            elif t == "config/area_registry/list": r = [{"area_id": k, "name": n, "floor_id": f} for k, (n, f) in AREAS.items()]
            elif t == "config/floor_registry/list": r = [{"floor_id": k, "name": n, "level": l} for k, n, l in (("k", "Kælder", -1), ("s", "Stueetage", 0), ("e", "1. sal", 1), ("l", "Loft", 2), ("u", "Udendørs", None))]
            elif t.startswith("config/"): r = []
            elif t == "call_service": r = {"response": service(m)}
            elif t == "assist_pipeline/pipeline/list": r = {"pipelines": [{"id": a, "conversation_engine": "conversation." + a, "tts_engine": "tts.x", "tts_voice": "JeppeNeural"} for a in ("claude", "gemini")]}
            elif t == "script/config": r = {"config": {"description": "Dæmper lyset i stuen og ved spisebordet."}}
            elif t == "recorder/statistics_during_period":
                n = datetime.now().timestamp() // 3600 * 3600; r = {"sensor.power": [{"start": (n - 3600 * (24 - h)) * 1000, "mean": 900 + 700 * abs(math.sin(h / 4))} for h in range(24)]}
            elif t == "unsubscribe_events": calls.append(["unsub", m["subscription"]]); k = runs.pop(m["subscription"], None); k and k.cancel()
            elif t == "subscribe_events": sub[m["event_type"]] = (w, i)
            await w.send_json({"id": i, "type": "result", "success": True, "result": r})
            if t == "assist_pipeline/run": runs[i] = asyncio.create_task(run(i, m))
    except (WebSocketDisconnect, RuntimeError): pass
@app.get("/up/{host}/{path:path}")
async def up(host: str, path: str, name: str = ""):
    """Nyhedsfeeds og stedopslag med testdata."""
    if host == "geocoding-api.open-meteo.com": return {"results": [{"name": "Paris", "country": "Frankrig", "latitude": 48.85, "longitude": 2.35, "timezone": "Europe/Paris", "feature_code": "PPLC"}] if name.lower() == "paris" else []}
    if not path.endswith(("udland", "all.xml")): return Response(status_code=404)
    n, dr = datetime.now(timezone.utc), "dr.dk" in host
    it = "".join(f"<item><title>{'Testnyhed ' + str(k) + ' om ' + ('Ukraine', 'Kina', 'vejret')[k % 3] if dr else 'Test story ' + str(k)}</title><link>https://{host}/{k}</link><pubDate>{format_datetime(n - timedelta(minutes=9 * k))}</pubDate><description>Testuddrag {k}</description></item>" for k in range(14))
    return Response(f"<rss><channel>{it}</channel></rss>", media_type="application/xml")
@app.get("/calls")
async def c(): return calls
@app.post("/fail/{a}/{on}")
async def f(a: str, on: int): FAIL[a] = bool(on)
@app.post("/event/{kind}")
async def e(kind: str, body: dict):
    w, i = sub[kind]; await w.send_json({"id": i, "type": "event", "event": {"data": body}})
def testbillede(txt):
    from PIL import Image, ImageDraw
    b = io.BytesIO(); i = Image.new("RGB", (480, 270), (18, 34, 46)); d = ImageDraw.Draw(i); [d.line((x, 0, x - 120, 270), fill=(28, 52, 68), width=9) for x in range(0, 700, 36)]; d.text((20, 20), "TESTBILLEDE " + txt, fill=(200, 220, 230)); i.save(b, "JPEG"); return b.getvalue()
@app.get("/api/camera_proxy/{x}")
async def cam(x: str): return Response(testbillede(x), media_type="image/jpeg")
@app.get("/api/media_player_proxy/{x}")
async def cov(x: str): return Response(testbillede("COVER"), media_type="image/jpeg")
@app.post("/api/tts_get_url")
async def g(): return {"path": "/api/tts_proxy/testtoken.wav"}
@app.get("/api/tts_proxy/{x}")
async def tts(x: str): return Response(tone(), media_type="audio/wav")
@app.post("/api/stt/{x}")
async def stt(x: str): return {"result": "success", "text": "Jarvis, vis min kalender"}
if __name__ == "__main__": uvicorn.run(app, port=8123, log_level="warning")
