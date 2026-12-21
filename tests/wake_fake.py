"""Taler openWakeWords protokol og 'hører' ordet efter 40 lydstykker, én gang pr. forbindelse."""
import asyncio, json
async def h(r, w):
    n = 0
    def s(t, d): w.write(json.dumps({"type": t, "data": d}).encode() + b"\n")
    try:
        while line := await r.readline():
            e = json.loads(line); await r.readexactly(e.get("payload_length") or 0)
            if e["type"] == "describe": s("info", {"wake": [{"models": [{"name": "hey_jarvis"}]}]})
            if e["type"] == "audio-chunk":
                n += 1
                if n == 40: s("detection", {"name": "hey_jarvis"})
            await w.drain()
    except Exception: pass
async def main():
    async with await asyncio.start_server(h, "127.0.0.1", 10400) as s: await s.serve_forever()
asyncio.run(main())
