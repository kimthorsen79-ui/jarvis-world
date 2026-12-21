"""Skærmbilleder af rigtige tilstande mod testhuset. shots.py <bredde>x<højde> navn ..."""
import asyncio, sys, os
from playwright.async_api import async_playwright
U = "http://127.0.0.1:8099/jarvis/core"; O = os.environ.get("UD", "/home/claude/shots/")
SAY = {"kalender": "vis min kalender", "energi": "vis energi", "hus": "status på huset", "sikkerhed": "vis sikkerheden", "musik": "vis musik", "opgaver": "vis mine opgaver", "system": "systemstatus", "hygge": "gør huset klar til en hyggelig aften", "mail": "vis mails", "vejr": "hvordan er vejret", "executive": "executive mode"}
ADV = """([sec,lv])=>{const c=window.__core,r=c.comp.render;c.comp.render=()=>{};for(let i=0;i<sec*20;i++)c.step(50);delete c.comp.render;if(lv)c.u.lv.value=lv;c.step(16)}"""
async def main(size, names, prof):
    w, h = map(int, size.split("x"))
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-proxy-server"])
        pg = await b.new_page(viewport={"width": w, "height": h}); pg.set_default_timeout(200000); pg.on("pageerror", lambda e: print("FEJL", str(e)[:600])); pg.on("console", lambda m: m.type in ("error", "warning") and "GPU stall" not in m.text and print("KONSOL", m.text[:300]))
        await pg.add_init_script("window.requestAnimationFrame=()=>0;Element.prototype.requestFullscreen=()=>Promise.reject();localStorage.setItem('jarvis.profil','%s');localStorage.setItem('jarvis.voice','0');localStorage.setItem('jarvis.pause','0')" % prof)
        await pg.goto(U); await pg.wait_for_function("window.__core?.avatar.ready", polling=200)
        async def adv(s, lv=0): await pg.evaluate(ADV, [s, lv])
        async def shot(n): await pg.screenshot(path=f"{O}{n}.jpg", type="jpeg", quality=90); print(n, flush=True)
        for n in names:
            if n == "start": await adv(4); await pg.wait_for_timeout(4500); await shot(size + "_start"); continue
            if await pg.query_selector("text=Start uden mikrofon"):
                await pg.click("text=Start uden mikrofon"); await pg.wait_for_timeout(200)
                if n == "boot": await adv(.8); await shot(size + "_boot")
                await pg.keyboard.press("Escape"); await pg.wait_for_timeout(500); await adv(4)
                if n == "boot": continue
            if n in SAY:
                await pg.keyboard.press("k"); await pg.fill(".cmd input", SAY[n]); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(1900); await adv(2.6); await pg.evaluate("0"); await shot(size + "_" + n)
                if n == "hygge": await pg.click("text=Afvis")
                await pg.wait_for_timeout(3200); await adv(3); 
                if n in ("hus",): await shot(size + "_" + n + "_ansigt")
            elif n == "klar": await adv(1); await shot(size + "_klar")
            elif n == "menu": await pg.mouse.move(w * .5, h * .2); await pg.wait_for_timeout(1300); await pg.click("text=Indstil"); await pg.wait_for_timeout(500); await adv(.5); await shot(size + "_menu"); await pg.click("text=Skjul")
            elif n == "rejse": await pg.keyboard.press("k"); await pg.fill(".cmd input", "flyv til Dubai"); await pg.keyboard.press("Enter"); await pg.wait_for_timeout(1300); await adv(2.2); await shot(size + "_rejse1"); await pg.wait_for_timeout(1700); await adv(1.1); await shot(size + "_rejse2"); await pg.keyboard.press("Escape"); await pg.wait_for_timeout(400); await adv(4)
        print("overløb", await pg.evaluate("document.documentElement.scrollWidth>innerWidth")); await b.close()
asyncio.run(main(sys.argv[1], sys.argv[2:], os.environ.get("PROFIL", "high")))
