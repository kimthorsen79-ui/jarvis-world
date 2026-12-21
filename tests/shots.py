import asyncio, sys, json
from playwright.async_api import async_playwright
U = "http://127.0.0.1:8099/jarvis/core"; O = "/home/claude/shots/"
WARM = """(o)=>{const c=window.__core,r=c.comp.render.bind(c.comp);c.comp.render=()=>{};for(let i=0;i<o.n;i++){if(o.lv)c.u.lv.value=o.lv;c.step(50)}c.comp.render=r;
 if(o.lv){c.u.lv.value=o.lv;const w=c.tw.image.data,b=c.tb.image.data;const s=c.step;for(let i=0;i<256;i++)w[i]=Math.sin(i*.35)*.22*Math.sin(i*.05)+Math.sin(i*.9)*.07;for(let i=0;i<64;i++)b[i]=200*Math.exp(-i/22)*(.6+.4*Math.sin(i));c.tw.needsUpdate=c.tb.needsUpdate=true;c.comp.render()}else c.step(16)}"""
async def main(names):
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-proxy-server"])
        async def page(w=1600, h=900, q="", **k):
            pg = await b.new_page(viewport={"width": w, "height": h}, **k); pg.on("pageerror", lambda e: print("FEJL", e)); pg.on("console", lambda m: m.type in ("error", "warning") and "GPU stall" not in m.text and print("KONSOL", m.text[:300]))
            await pg.add_init_script("window.requestAnimationFrame=()=>0"); await pg.goto(U + q); await pg.wait_for_function("window.__core"); await pg.wait_for_timeout(700); return pg
        async def wake(pg): await pg.click("text=Start uden mikrofon"); await pg.evaluate("document.exitFullscreen?.().catch(()=>{})"); await pg.wait_for_timeout(300)
        async def shot(pg, n, warm=60, lv=0): await pg.evaluate(WARM, {"n": warm, "lv": lv}); await pg.screenshot(path=O + n + ".jpg", type="jpeg", quality=88); print(n)
        if "start" in names: pg = await page(); await shot(pg, "start"); await pg.close()
        if "core" in names:
            pg = await page(); await wake(pg); await shot(pg, "idle", 90)
            await pg.mouse.move(300, 300); await pg.wait_for_timeout(1500); await pg.evaluate("window.__core.phase='taler'"); await shot(pg, "taler", 60, .45)
            await pg.evaluate("window.__core.phase='analyse'"); await shot(pg, "analyse", 60); await pg.evaluate("window.__core.phase='fejl'"); await shot(pg, "fejl", 60); await pg.close()
        vs = [n[2:] for n in names if n.startswith("v:")]
        if vs:
            pg = await page(); await wake(pg)
            for v in vs:
                await pg.keyboard.press("k"); await pg.fill(".cmd input", {"kalender": "vis min kalender", "vejr": "hvordan er vejret", "energi": "vis energi", "hus": "status på huset", "musik": "vis musik", "opgaver": "vis mine opgaver", "mail": "vis mails", "system": "systemstatus", "executive": "executive mode", "hygge": "gør huset klar til en hyggelig aften", "nyheder": "vis nyhederne"}[v]); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2600); await shot(pg, v, 70)
                if v == "hygge": await pg.click("text=Afvis")
            await pg.close()
        for n in names:
            if n.startswith("m:") or n.startswith("i:"):
                w, h = (390, 844) if n[0] == "m" else (1180, 820); pg = await page(w, h, device_scale_factor=1); await wake(pg)
                if n[2:] != "core": await pg.evaluate("0"); await pg.mouse.move(200, 300); await pg.keyboard.press("k"); await pg.fill(".cmd input", "vis " + n[2:]); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(2600)
                else: await pg.mouse.move(200, 300); await pg.wait_for_timeout(1500)
                await shot(pg, n.replace(":", "_"), 70); print("overløb", await pg.evaluate("document.documentElement.scrollWidth>innerWidth")); await pg.close()
        await b.close()
asyncio.run(main(sys.argv[1:]))
