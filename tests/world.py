import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-proxy-server"])
        pg = await b.new_page(viewport={"width": 1280, "height": 720}); bad = []
        pg.on("pageerror", lambda e: print("FEJL", str(e)[:200])); pg.on("response", lambda r: r.status == 404 and "udenfor" and bad.append(r.url))
        await pg.goto("http://127.0.0.1:8099/api/hassio_ingress/test-token/jarvis/core"); await pg.wait_for_timeout(1500)
        await pg.click("text=Start uden mikrofon"); await pg.keyboard.press("k"); await pg.fill(".cmd input", "flyv til rønne"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(800)
        await pg.evaluate("window.__core.comp.render=()=>{}")
        for i in range(40):
            await pg.wait_for_timeout(2000); f = next((x for x in pg.frames if x != pg.main_frame), None)
            t = await f.evaluate("[!!(window.__godsEyeView?.voiceCommands?.runner??window.__gevVoiceCommands?.runner),localStorage.getItem('jwc.wake'),document.querySelector('#jwc')?.innerText?.slice(0,120)]") if f else None
            if t and t[0] and i > 6: break
        print("klode klar", t, i * 2, "s"); await pg.wait_for_timeout(5000); await pg.screenshot(path="/home/claude/shots/world.jpg", type="jpeg", timeout=120000)
        print("kernen siger:", await pg.inner_text(".talk")); print("404:", bad[:5])
        await pg.click("text=Tilbage til JARVIS"); await pg.wait_for_timeout(600); print("tilbage:", await pg.evaluate("document.querySelector('.app').className")); await b.close()
asyncio.run(main())
