// T06 i en rigtig browser: afbryd et svar, send forsinkede pakker fra det gamle, og mål hvor hurtigt afspilleren stopper.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 900, height: 600 } }), got = []; let sock;
  p.on('request', (r) => r.url().includes('/tts/') && got.push(r.url().split('/').pop()));
  await p.routeWebSocket(/api\/core$/, (ws) => { sock = ws; const s = ws.connectToServer(); ws.onMessage((m) => s.send(m)); s.onMessage((m) => ws.send(m)); });
  await p.addInitScript(() => { window.log = []; for (const k of ['play', 'pause']) { const f = HTMLMediaElement.prototype[k]; HTMLMediaElement.prototype[k] = function () { log.push([k, performance.now()]); return f.call(this); }; }
    Element.prototype.requestFullscreen = () => Promise.reject(); localStorage.setItem('jarvis.profil', 'eco'); });
  await p.goto('http://127.0.0.1:8099/jarvis/core'); await p.click('text=Start uden mikrofon'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(3500);
  const ask = async (t) => { if (!(await p.$('.cmd input'))) await p.keyboard.press('k'); await p.fill('.cmd input', t); await p.evaluate(() => { window.t0 = performance.now(); }); await p.keyboard.press('Enter'); };
  const n = Number(process.argv[2] || 6), first = [], stop = []; let old = 0, fresh = 0;
  for (let i = 0; i < n; i++) {
    await p.evaluate(() => { log.length = 0; }); await ask('fortæl en historie om vikinger'); await p.waitForFunction(() => log.some((x) => x[0] === 'play'), null, { timeout: 15000 });
    first.push(await p.evaluate(() => log.find((x) => x[0] === 'play')[1] - t0)); await p.waitForTimeout(250); got.length = 0; await p.evaluate(() => { log.length = 0; });
    await ask('hvem skrev Hamlet'); sock.send(JSON.stringify({ type: 'delta', rid: 0, text: 'GAMMELT', ai: 'Claude' })); sock.send(JSON.stringify({ type: 'tts', rid: 0, url: 'gammel.wav' }));
    stop.push(await p.evaluate(() => { const x = log.find((y) => y[0] === 'pause'); return x ? x[1] - t0 : null; }));
    await p.waitForTimeout(2600); const page = await p.textContent('.talk'); if (page.includes('GAMMELT') || got.includes('gammel.wav')) old++; if (page.includes('Hamlet') && got.includes('testtoken.wav')) fresh++;
  }
  const q = (a, x) => { const s = a.filter((v) => v !== null).sort((c, d) => c - d); return s.length ? +s[Math.min(s.length - 1, Math.ceil(x * s.length) - 1)].toFixed(1) : null; };
  console.log(JSON.stringify({ forsøg: n, gamle_pakker_sluppet_igennem: old, nyt_svar_leveret: fresh, afspilning_start_ms: { median: q(first, .5), p95: q(first, .95) }, afspiller_stoppet_ms: { median: q(stop, .5), p95: q(stop, .95), mangler: stop.filter((v) => v === null).length } }));
  await b.close(); process.exit(old || fresh < n ? 1 : 0);
})().catch((e) => { console.log('FEJL', e.message.slice(0, 600)); process.exit(2); });
