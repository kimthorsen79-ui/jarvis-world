import asyncio, wave, math, struct
from playwright.async_api import async_playwright
# 5 s stilhed, 1.6 s "tale", stilhed
with wave.open("/tmp/mic.wav", "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
    w.writeframes(b"".join(struct.pack("<h", int((9000 * math.sin(i * .03) * abs(math.sin(i / 3000)) if 4.2 < i / 48000 < 6 else 20 * math.sin(i)))) for i in range(48000 * 25)))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-audio-capture=/tmp/mic.wav%noloop", "--no-proxy-server"])
        pg = await b.new_page(viewport={"width": 1280, "height": 720}); pg.on("pageerror", lambda e: print("FEJL", e))
        await pg.add_init_script("window.requestAnimationFrame=()=>0"); await pg.goto("http://127.0.0.1:8099/jarvis/core"); await pg.wait_for_timeout(500); await pg.click("text=Væk Jarvis"); last = ""; peak = 0
        for i in range(110):
            t = await pg.evaluate("(()=>{const q=s=>document.querySelector(s)?.textContent??'';window.__core.comp.render=()=>{};window.__core.step(30);return [q('.ph'),q('.mic'),q('.heard'),q('.reply'),q('.stage h2'),window.__core.u.lv.value.toFixed(2)]})()")
            lv = float(t[5]); s = " | ".join(t[:5]); peak = max(peak, lv if "Taler" in s else 0)
            if s != last: print(f"{i*.2:4.1f}s lyd={lv:.2f}  {s}"); last = s
            await pg.wait_for_timeout(200)
        print("højeste lydniveau under tale:", peak)
        await pg.click("button.mic"); print("efter sluk:", await pg.inner_text(".mic")); await b.close()
asyncio.run(main())
