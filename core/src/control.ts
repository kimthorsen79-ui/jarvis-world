import * as audio from './audio';
import { get, save, set, type Kind, type Phase } from './store';
export const api = (p: string) => new URL('api/' + p, location.href);
async function body(r: Response) { if (r.ok) return r; let m = `HTTP ${r.status}`; try { m = (await r.json()).error ?? m; } catch { /* ikke JSON */ } throw new Error(m); }
export const post = async (p: string, d: unknown) => (await body(await fetch(api(p), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }))).json();
export const send = async (p: string, b: BodyInit) => (await body(await fetch(api(p), { method: 'POST', body: b }))).json();

let ws: WebSocket | null = null, turn = 0, spoken = false, rounds = 0, back = 0, wait = 1000, talking: Promise<void> | null = null, more = false, fails = 0;
const tell = (m: object) => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true);
const phase = (p: Phase) => set({ phase: p });
export const report = () => tell({ type: 'screen', kind: get().kind, name: { pc: 'Pc', ipad: 'iPad', mobil: 'Mobil', tv: 'Fjernsyn' }[get().kind], view: get().view });

export function connect() {
  ws = new WebSocket(audio.wsUrl('core'));
  const beat = setInterval(() => tell({ type: 'ping' }), 25000);
  ws.onopen = () => { wait = 1000; set({ online: true }); if (get().phase === 'fejl') phase('klar'); report(); };
  ws.onmessage = (e) => void on(JSON.parse(e.data));
  ws.onclose = () => { clearInterval(beat); set({ online: false, phase: 'fejl' }); setTimeout(connect, wait); wait = Math.min(wait * 2, 20000); };
}
/** Visningen bliver stående, mens den bruges, og så vender skærmen tilbage til kernen. */
export function linger() {
  clearTimeout(back); const v = get().view; if (!v) return;
  const s = { verden: 240, executive: 900, model: 900, musik: 180 }[v] ?? 60;
  back = window.setTimeout(() => { if (get().phase !== 'klar' || get().approval) linger(); else show(null); }, s * 1000 * (get().kind === 'tv' ? 3 : 1));
}
export function show(view: string | null, data: unknown = null, from = '') {
  set({ view, data, from, ...(view === 'verden' ? { world: true } : {}) }); report(); linger();
  if (view !== 'verden') setTimeout(() => { if (get().view !== 'verden') set({ world: false }); }, 60000);
}
export async function open(view: string) {
  audio.hush(); turn++; set({ reply: '', heard: '', ai: '' });
  if (view === 'verden') return show('verden');
  phase('modtager');
  try { const r = await (await body(await fetch(api('view/' + view)))).json(); show(view, r.data); phase('klar'); }
  catch (e) { fault((e as Error).message); }
}
function fault(text: string) { const n = ++fails; set({ phase: 'fejl', reply: text }); setTimeout(() => { if (n === fails && get().phase === 'fejl' && get().online) phase('klar'); }, 5000); }

async function on(m: any) {
  switch (m.type) {
    case 'hello': set({ alerts: m.alerts, mode: m.mode, usage: m.usage }); break;
    case 'screens': set({ screens: m.screens }); break;
    case 'mode': set({ mode: m.mode }); break;
    case 'alerts': set({ alerts: m.alerts }); break;
    case 'state': set({ phase: m.state, ...(m.ai ? { ai: m.ai } : {}) }); break;
    case 'show': set({ approval: null, ...(m.text ? { reply: m.text } : {}) }); show(m.view, m.data, m.origin); if (get().phase === 'analyse') phase('modtager'); break;
    case 'delta': set({ reply: get().reply + m.text, ai: m.ai }); break;
    case 'tts': if (loud()) talking = speakUrl(api('tts/' + m.url).href); break;
    case 'final': more = m.more; set({ reply: m.text, ai: m.ai, usage: m.usage }); setTimeout(() => void after(turn), 120); break;
    case 'say': more = false; set({ reply: m.text, ai: '' }); if (m.ok === false) { fault(m.text); break; } if (loud() && !m.silent && !m.brief) talking = say(m.text); else if (m.brief) audio.chime(); await after(turn); break;
    case 'error': fault(m.text); if (loud()) { talking = say(m.text); await after(turn, true); } break;
    case 'approve': set({ approval: m, phase: 'klar', reply: '' }); talking = loud() ? say(m.title) : null; more = true; await after(turn); break;
    case 'approved': if (get().approval?.id === m.id) set({ approval: null }); break;
    case 'idle': phase('klar'); if (m.bye) set({ reply: '', heard: '' }); rounds = 99; break;
    case 'briefing': await briefing(m); break;
  }
}
const loud = () => get().awake && get().voice && get().kind !== 'tv';
async function speakUrl(url: string) { phase('taler'); await audio.play(url); }
async function say(text: string) {
  const mine = turn;
  try {
    const r = await body(await fetch(api('voice'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text.slice(0, 1400) }) }));
    const u = URL.createObjectURL(await r.blob());
    if (mine === turn) await speakUrl(u); URL.revokeObjectURL(u);
  } catch { /* teksten står stadig på skærmen */ }
}
/** Når han er færdig med at tale: lyt videre uden "Hey Jarvis", hvis samtalen foregår med stemmen. */
async function after(mine: number, failed = false) {
  await talking; talking = null; if (mine !== turn) return;
  if (!failed) phase('klar'); linger();
  if (spoken && audio.micLive() && rounds < 6 && !failed) { rounds++; await hear(more ? 8 : 6); }
}
async function briefing(m: any) {
  const mine = turn; set({ reply: m.hello }); if (loud() && !m.silent) await say(m.hello);
  for (const s of m.steps) {
    if (mine !== turn) return;
    show(s.view, s.data); set({ reply: s.text });
    const t0 = performance.now(); if (loud() && !m.silent) await say(s.text);
    await new Promise((r) => setTimeout(r, loud() && !m.silent ? Math.max(700, 3200 - (performance.now() - t0)) : 3500 + s.text.length * 45));
  }
  if (mine !== turn) return; show(null); set({ reply: '' }); await after(mine);
}
export function ask(text: string, bySpeech = false) {
  audio.hush(); audio.cancelRecord(); turn++; talking = null; more = false; spoken = bySpeech; if (!bySpeech) rounds = 0;
  set({ heard: text, reply: '', ai: '', phase: 'analyse' });
  if (!tell({ type: 'ask', text, voice: loud() })) fault('Forbindelsen til Home Assistant er væk. Jeg prøver igen.');
}
async function hear(seconds: number) {
  const mine = turn; set({ phase: 'lytter', mic: 'optager' }); const wav = await audio.record(seconds);
  set({ mic: audio.micLive() ? 'venter' : 'fra' }); if (mine !== turn) return;
  if (!wav) { phase('klar'); return; }
  phase('analyse');
  try { const r = await send('listen', wav); if (mine !== turn) return; if (r.text) ask(r.text, true); else { phase('klar'); set({ reply: 'Det hørte jeg ikke tydeligt.' }); } }
  catch (e) { fault((e as Error).message); }
}
export async function wakeUp() {
  audio.hush(); audio.cancelRecord(); turn++; rounds = 0; tell({ type: 'stop' }); set({ heard: '', reply: '' }); document.querySelector('iframe')?.contentWindow?.dispatchEvent(new Event('jwc-hush'));
  audio.chime(); await new Promise((r) => setTimeout(r, 60)); await hear(6);
}
/** Stopper alt med det samme: tale, optagelse og det igangværende AI-svar. */
export function stop() { turn++; rounds = 99; audio.hush(); audio.cancelRecord(); tell({ type: 'stop' }); document.querySelector('iframe')?.contentWindow?.dispatchEvent(new Event('jwc-hush')); set({ phase: get().online ? 'klar' : 'fejl', approval: null, reply: '' }); }
export async function press() {
  const p = get().phase; if (p === 'taler' || p === 'lytter' || p === 'analyse' || p === 'henter') return stop();
  if (get().view === 'verden') return show(null);
  if (!audio.micLive()) await mic(true); if (audio.micLive()) await wakeUp();
}
export async function mic(on: boolean) {
  save('mic', on ? '1' : '0');
  if (!on) { audio.micOff(); set({ mic: 'fra', micNote: '' }); return; }
  try { await audio.unlock(); await audio.micOn(() => void wakeUp(), (why) => set({ mic: 'fejl', micNote: why })); set({ mic: 'venter', micNote: '' }); }
  catch (e) { set({ mic: 'fejl', micNote: (e as Error).message }); }
}
export async function start(withMic: boolean) {
  set({ awake: true }); try { await audio.unlock(); } catch { /* uden lyd */ }
  if (get().kind !== 'mobil') document.documentElement.requestFullscreen?.().catch(() => {});
  const lock = () => (navigator as any).wakeLock?.request('screen').catch(() => {}); void lock(); document.addEventListener('visibilitychange', () => { if (!document.hidden) void lock(); });
  audio.chime(); if (withMic) await mic(true);
}
export const setKind = (k: Kind) => { save('kind', k); set({ kind: k }); if (k === 'tv') audio.micOff(); report(); };
export const setVoice = (v: boolean) => { save('voice', v ? '1' : '0'); set({ voice: v }); if (!v) audio.hush(); };
export const answer = (ok: boolean) => { const a = get().approval; if (!a) return; audio.hush(); audio.cancelRecord(); turn++; set({ approval: null, phase: 'analyse' }); tell({ type: 'answer', id: a.id, ok }); };
