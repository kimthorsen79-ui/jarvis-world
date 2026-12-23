// T12: når login eller forbindelse forsvinder, må private oplysninger ikke blive stående på skærmen.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 900, height: 600 } }); let sock, cut = false;
  await p.routeWebSocket(/api\/core$/, (ws) => { if (cut) return ws.close(); sock = ws; const s = ws.connectToServer(); ws.onMessage((m) => s.send(m)); s.onMessage((m) => ws.send(m)); });
  await p.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(); localStorage.setItem('jarvis.profil', 'eco'); localStorage.setItem('jarvis.voice', '0'); });
  await p.goto('http://127.0.0.1:8099/jarvis/core'); await p.click('text=Start uden mikrofon'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(2500);
  await p.keyboard.press('k'); await p.fill('.cmd input', 'vis min kalender'); await p.keyboard.press('Enter'); await p.waitForTimeout(3000);
  const before = (await p.textContent('body')).includes('Testaftale'); cut = true; await sock.close(); await p.waitForTimeout(18000);
  const after = (await p.textContent('body')).includes('Testaftale'); console.log(JSON.stringify({ synlig_før: before, synlig_efter: after })); await b.close(); process.exit(before && !after ? 0 : 1);
})().catch((e) => { console.log('FEJL', e.message.slice(0, 400)); process.exit(2); });
