import * as audio from './audio';
import { greet } from './greet';
import { get, guess, keep, save, set, type Kind, type Phase, type State } from './store';
import * as sfx from './sfx';
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let globe = false, trip = 0, destT = 0;
export const hooks = { spin: (_: number | null, _lat?: number) => {}, gold: () => {} };
export const api = (p: string) => new URL('api/' + p, location.href);
async function body(r: Response) { if (r.ok) return r; let m = `HTTP ${r.status}`; try { m = (await r.json()).error ?? m; } catch { /* ikke JSON */ } throw new Error(m); }
export const post = async (p: string, d: unknown) => (await body(await fetch(api(p), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) }))).json();
export const send = async (p: string, b: BodyInit) => (await body(await fetch(api(p), { method: 'POST', body: b }))).json();

let ws: WebSocket | null = null, turn = 0, spoken = false, rounds = 0, back = 0, wait = 1000, talking: Promise<void> | null = null, more = false, fails = 0;
const tell = (m: object) => ws?.readyState === 1 && (ws.send(JSON.stringify(m)), true);
const phase = (p: Phase) => set({ phase: p });
/** Serverens nummer på denne skærm. Mails udleveres kun til en skærm, serveren kender som pc eller mobil. */
let sid = '';
export const mine = () => sid;
export const report = () => tell({ type: 'screen', kind: get().kind, real: guess(), name: { pc: 'Pc', ipad: 'iPad', mobil: 'Mobil', tv: 'Fjernsyn' }[get().kind], view: get().view });

/** Er forbindelsen eller login væk i 15 sekunder, ryddes private visninger fra skærmen. */
let gone = 0;
const PERSONAL = new Set(['kalender', 'mail', 'pakker', 'regninger', 'opgaver', 'executive', 'morgen', 'aften', 'rejse']);
function forget() { turn++; audio.hush(); audio.cancelRecord(); set({ reply: '', heard: '', approval: null, finds: 0, briefing: false }); if (PERSONAL.has(get().view ?? '')) show(null); else if (!get().view) set({ data: null }); }
export function connect() {
  ws = new WebSocket(audio.wsUrl('core'));
  const beat = setInterval(() => tell({ type: 'ping' }), 25000);
  ws.onopen = () => { clearTimeout(gone); gone = 0; wait = 1000; set({ online: true }); report(); };
  ws.onmessage = (e) => void on(JSON.parse(e.data));
  ws.onclose = () => { gone ||= window.setTimeout(forget, 15000); clearInterval(beat); globe = false; set({ online: false, phase: 'klar' }); setTimeout(connect, wait); wait = Math.min(wait * 2, 20000); };
}
/** Visningen bliver stående, mens den bruges, og så vender skærmen tilbage til kernen. */
export function linger() {
  clearTimeout(back); const v = get().view; if (!v) return;
  const s = { verden: 240, executive: 900, model: 900, musik: 180 }[v] ?? 60;
  back = window.setTimeout(() => { if (get().phase !== 'klar' || get().approval) linger(); else show(null); }, s * 1000 * (get().kind === 'tv' ? 3 : 1));
}
export function show(view: string | null, data: unknown = null, from = '') {
  const was = get().view; set({ view, data, from, task: view ?? '', saver: false, ...(view === 'verden' ? { world: true } : { land: 0, rift: false, dest: null }) }); report(); linger();
  if (view === 'verden') { if (was !== 'verden') void bifrost(); } else { trip++; hooks.spin(null); setTimeout(() => { if (get().view !== 'verden') { globe = false; set({ world: false }); } }, 60000); }
}
/** Bifrost: ansigtet bliver til en klode, portalen åbner, og God's Eye overtager, når den melder sig klar. Kan afbrydes når som helst. */
async function bifrost() {
  const me = ++trip, here = () => me === trip && get().view === 'verden', t0 = performance.now(), quick = get().calm || get().only;
  await pause(quick ? 300 : 1900); if (!here()) return; if (!quick) { set({ rift: true }); sfx.portal(); }
  await pause(quick ? 0 : 1500); while (!globe && performance.now() - t0 < 16000) { await pause(150); if (!here()) return; }
  if (!here()) return; set({ land: 1 }); await pause(950); if (!here()) return; set({ land: 2, rift: false });
}
export async function open(view: string) {
  audio.hush(); turn++; set({ reply: '', heard: '', ai: '' });
  if (view === 'verden') return show('verden');
  set({ phase: 'modtager', task: view });
  try { const r = await (await body(await fetch(api('view/' + view + '?s=' + sid)))).json(); show(view, r.data); phase('klar'); }
  catch (e) { fault((e as Error).message); }
}
function fault(text: string) { const n = ++fails; set({ phase: 'fejl', reply: text }); setTimeout(() => { if (n === fails && get().phase === 'fejl') phase('klar'); }, 5000); }

/** Svar på et tidligere spørgsmål. De må hverken vises eller afspilles, når et nyt er stillet. */
const ANSWER = new Set(['state', 'show', 'dest', 'delta', 'tts', 'final', 'say', 'error', 'approve', 'briefing', 'idle', 'feel']);
async function on(m: any) {
  if (typeof m.rid === 'number' && m.rid !== turn && ANSWER.has(m.type)) { if (m.done && get().phase === 'klar') set({ reply: m.text }); return; }
  switch (m.type) {
    case 'hello': sid = m.id; set({ alerts: m.alerts, mode: m.mode, usage: m.usage, user: m.user ?? '' }); break;
    case 'globe': globe = true; break;
    case 'dest': set({ dest: m.dest }); hooks.spin(m.dest.lon, m.dest.lat); clearTimeout(destT); destT = window.setTimeout(() => set({ dest: null }), 45000); break;
    case 'finds': set({ finds: m.n }); break;
    case 'screens': set({ screens: m.screens }); break;
    case 'mode': set({ mode: m.mode }); break;
    case 'alerts': if (m.alerts.length > get().alerts.length) sfx.alert(); set({ alerts: m.alerts }); break;
    case 'state': set({ phase: m.state, ...(m.ai ? { ai: m.ai } : {}), ...(m.task != null ? { task: m.task } : {}) }); break;
    case 'show': set({ approval: null, ...(m.text ? { reply: m.text } : {}) }); show(m.view, m.data, m.origin); if (get().phase === 'analyse') phase('modtager'); break;
    case 'delta': set({ reply: get().reply + m.text, ai: m.ai }); break;
    case 'tts': if (loud()) talking = speakUrl(api('tts/' + m.url).href); break;
    case 'final': more = m.more; set({ reply: m.text, ai: m.ai, usage: m.usage }); setTimeout(() => void after(turn), 120); break;
    case 'feel': set({ aiFeel: m.feel }); break;
    case 'say': more = false; if (m.ok !== false && (m.brief || m.done || get().phase === 'udfører')) { hooks.gold(); sfx.success(); } set({ reply: m.text, ai: '' }); if (m.ok === false) { fault(m.text); break; } if (loud() && !m.silent && !m.brief) talking = say(m.text); else if (m.brief) audio.chime(); await after(turn); break;
    case 'error': fault(m.text); if (loud()) { talking = say(m.text); await after(turn, true); } break;
    case 'approve': set({ approval: m, phase: 'klar', reply: '' }); talking = loud() && !m.silent ? say(m.say || m.title) : null; more = true; await after(turn); break;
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
  const mine = turn; set({ reply: m.hello, briefing: true }); if (loud() && !m.silent) await say(m.hello);
  for (const s of m.steps) {
    if (mine !== turn) return set({ briefing: false });
    show(s.view, s.data); set({ reply: s.text });
    const t0 = performance.now(); if (loud() && !m.silent) await say(s.text);
    await new Promise((r) => setTimeout(r, loud() && !m.silent ? Math.max(700, 3200 - (performance.now() - t0)) : 3500 + s.text.length * 45));
  }
  set({ briefing: false }); if (mine !== turn) return; show(null); set({ reply: '' }); await after(mine);
}
/** Skærmens egne indstillinger kan også siges. De sendes aldrig til en AI. */
const PACE = 1.2;
const pace = () => { const k = +keep('tempo', String(PACE)); return k >= .8 && k <= 1.6 ? k : PACE; };
audio.pace(pace());
/** "Du taler for langsomt" betyder hurtigere, "tal langsomt" betyder langsommere. */
function speed(m: RegExpMatchArray): [Partial<State>, string] {
  const was = pace(), up = m[2].startsWith('hurtig') !== !!m[1], k = m[2] === 'normalt' ? PACE : Math.round(Math.max(.8, Math.min(1.6, was + (up ? .1 : -.1))) * 10) / 10;
  save('tempo', String(k)); audio.pace(k); return [{}, m[2] === 'normalt' ? 'Så taler jeg i mit normale tempo.' : k === was ? `${up ? 'Hurtigere' : 'Langsommere'} kan jeg ikke tale.` : `Så taler jeg lidt ${up ? 'hurtigere' : 'langsommere'}.`];
}
/** "Bliv sur", "grin" og "lad det sne" prøver et udtryk eller et vejr et øjeblik. Derefter følger han igen svaret og det rigtige vejr. */
const FEEL: Record<string, string> = { glad: 'glad', smil: 'glad', smile: 'glad', grin: 'griner', grine: 'griner', sur: 'sur', vred: 'sur', rasende: 'rasende', undrende: 'undrende', overrasket: 'overrasket', trist: 'trist', 'ked af det': 'trist', græd: 'græder', græde: 'græder', træt: 'træt', skeptisk: 'skeptisk', stolt: 'stolt' };
const SKY: Record<string, string> = { 'det sne': 'sne', 'det regne': 'regn', 'det storme': 'storm', 'solen skinne': 'sol', 'nordlyset danse': 'nordlys' };
const LOCAL: [RegExp, (m: RegExpMatchArray) => [Partial<State>, string]][] = [
  [/^(?:slå )?natt?ilstand( fra| af)?$|^night mode( off| fra)?$/, (m) => opt('night', !(m[1] || m[2]), 'Nattilstand')], [/^(?:start |vis )?(?:pauseskærm(?:en)?|screensaver)$/, () => [{ saver: true }, '']],
  [/^(?:prøv at |kan du |vil du |du må gerne )?(?:(?:vær|være|bliv|blive|se|vis mig du er) )?(glad|sur|vred|rasende|undrende|overrasket|trist|ked af det|træt|skeptisk|stolt)(?: ud)?$|^(?:prøv at |kan du |vil du )?(smil|smile|grin|grine|græd|græde)$/, (m) => [{ feel: FEEL[m[1] ?? m[2]], feelTo: Date.now() + 9000 }, '']],
  [/^lad (det sne|det regne|det storme|solen skinne|nordlyset danse)$/, (m) => [{ skyTry: SKY[m[1]], skyTo: Date.now() + 60000 }, '']], [/^(?:vis (?:det )?rigtige? vejr|slap af|vær dig selv)$/, () => [{ feelTo: 0, skyTo: 0 }, '']],
  [/^(?:kun stemme|voice only|sluk (?:for )?grafikken)$/, () => opt('only', true, 'Kun stemme')], [/^(?:tænd (?:for )?grafikken|vis ansigtet|kom frem)$/, () => opt('only', false, 'Kun stemme')],
  [/^(tænd|sluk)(?: for)? (?:lynet|lynene|lyn)$/, (m) => opt('bolts', m[1] === 'tænd', 'Lyn')], [/^(tænd|sluk)(?: for)? lydeffekter(?:ne)?$/, (m) => opt('sfx', m[1] === 'tænd', 'Lydeffekter')],
  [/^(?:du )?(?:skal )?(?:tal|tale|taler|snak|snakke|snakker) (?:lidt |meget )?(for )?(hurtigere|langsommere|normalt|hurtigt|langsomt)$/, speed],
  [/^(?:rolige animationer|reducer bevægelse|rolig tilstand)( fra| af)?$/, (m) => opt('calm', !m[1], 'Rolige animationer')], [/^(?:sæt )?grafik(?:ken)?(?: til| på)? (auto|eco|balanced|high|ultra|cinematic)$/, (m) => { save('profil', m[1]); return [{ profile: m[1] }, `Grafikken står på ${m[1]}.`]; }],
];
const KEY = { night: 'nat', only: 'kunstemme', bolts: 'lyn', sfx: 'sfx', calm: 'ro', idle: 'pause' } as const;
function opt(k: keyof typeof KEY, v: boolean, name: string): [Partial<State>, string] { save(KEY[k], v ? '1' : '0'); return [{ [k]: v }, `${name} er slået ${v ? 'til' : 'fra'}.`]; }
export const toggle = (k: keyof typeof KEY) => set(opt(k, !get()[k], '')[0]);
export const setProfile = (p: string) => { save('profil', p); set({ profile: p }); };
export function ask(text: string, bySpeech = false) {
  const plain = text.toLowerCase().replace(/^\s*(hey |hej )?jarvis[, ]*/, '').replace(/[.!?]+$/, '').trim();
  for (const [rx, f] of LOCAL) { const m = plain.match(rx); if (m) { audio.hush(); audio.cancelRecord(); turn++; tell({ type: 'stop' }); const [p, line] = f(m); set({ ...p, aiFeel: '', heard: p.feelTo != null || p.skyTo != null ? '' : text, reply: line, ai: '', task: '', phase: 'klar' }); if (line) { spoken = bySpeech; talking = loud() ? say(line) : null; more = false; void after(turn); } return; } }
  audio.hush(); audio.cancelRecord(); turn++; talking = null; more = false; spoken = bySpeech; if (!bySpeech) rounds = 0;
  set({ heard: text, reply: '', ai: '', task: '', aiFeel: '', phase: 'analyse' });
  if (!tell({ type: 'ask', text, voice: loud(), rid: turn })) fault('Forbindelsen til Home Assistant er væk. Jeg prøver igen.');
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
  audio.hush(); audio.cancelRecord(); turn++; rounds = 0; tell({ type: 'stop' }); set({ heard: '', reply: '', saver: false, boot: false, briefing: false }); document.querySelector('iframe')?.contentWindow?.dispatchEvent(new Event('jwc-hush'));
  audio.chime(); await new Promise((r) => setTimeout(r, 60)); await hear(6);
}
/** Stopper alt med det samme: tale, optagelse og det igangværende AI-svar. */
export function stop() { turn++; rounds = 99; audio.hush(); audio.cancelRecord(); tell({ type: 'stop' }); document.querySelector('iframe')?.contentWindow?.dispatchEvent(new Event('jwc-hush')); set({ phase: 'klar', approval: null, reply: '', boot: false, briefing: false }); if (get().view === 'verden' && get().land < 2) show(null); }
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
function welcome() {
  let used: string[] = []; try { used = JSON.parse(keep('hilsner', '[]')); } catch { /* begynd forfra */ } const now = new Date();
  const g = greet({ user: get().user, alerts: get().alerts, finds: get().finds, last: +keep('sidst', '0'), used, now }); save('hilsner', JSON.stringify(g.used)); save('sidst', String(now.getTime())); return g.text;
}
export async function start(withMic: boolean) {
  set({ awake: true }); try { await audio.unlock(); } catch { /* uden lyd */ }
  if (get().kind !== 'mobil') document.documentElement.requestFullscreen?.().catch(() => {});
  const lock = () => (navigator as any).wakeLock?.request('screen').catch(() => {}); void lock(); document.addEventListener('visibilitychange', () => { if (!document.hidden) void lock(); });
  // Opstart: emblemet opløses, ansigtet samles, øjnene tændes, og så hilser han. Et klik eller Esc springer over.
  const mine = ++turn; set({ boot: true }); sfx.activate(); const m = withMic ? mic(true) : Promise.resolve();
  for (let i = 0; i < 34 && get().boot; i++) await pause(100); await m; if (mine !== turn) return set({ boot: false });
  const line = !get().online ? 'Jeg har ikke forbindelse til Home Assistant endnu.' : welcome();
  set({ reply: line, boot: false }); spoken = withMic; more = true; rounds = 0; if (loud() && get().online) await say(line); if (mine === turn) await after(mine);
}
export const setKind = (k: Kind) => { save('kind', k); set({ kind: k }); if (k === 'tv') audio.micOff(); report(); };
export const setVoice = (v: boolean) => { save('voice', v ? '1' : '0'); set({ voice: v }); if (!v) audio.hush(); };
/** Et forslag fra en mail: gå videre til godkendelse, eller skjul det. */
export const find = (id: string, ok: boolean) => { audio.hush(); audio.cancelRecord(); turn++; spoken = false; tell({ type: 'find', id, ok, rid: turn }); };
export const answer = (ok: boolean) => { const a = get().approval; if (!a) return; audio.hush(); audio.cancelRecord(); turn++; set({ approval: null, phase: 'analyse' }); tell({ type: 'answer', id: a.id, ok, rid: turn }); };
