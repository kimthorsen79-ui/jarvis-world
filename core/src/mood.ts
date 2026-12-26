import { api, mine } from './control';
import { FEELINGS, live } from './life';
import type { Core } from './scene';
import { get, set, watch, type State } from './store';
import { task } from './task';
/** Vælger, hvad Thor føler, og hvilket vejr han står i. Alt afgøres her på skærmen ud fra det, der alligevel vises. Intet sendes videre, og ingen AI spørges. */
const SAID: [string, RegExp][] = [
  ['trist', /\bked af det\b|\bkondoler|\bomkom|\bdræbt|\bdødsfald|\bafgået ved døden|\btrist nyt\b/],
  ['sur', /\bstår åben|\bikke låst|\bulåst|\bindbrud|\bpas på\b/],
  ['undrende', /\bforst(od|år) (det |dig )?ikke|\bhørte? jeg ikke|\bved (jeg|det) ikke\b|\bkan jeg ikke finde|\bkan ikke finde|\bdesværre\b|\bbeklager\b/],
  ['griner', /\bha ?ha\b|\bvittighed|\bmorsom/],
  ['træt', /\bgod ?nat\b|\bsov godt/],
  ['overrasket', /\bwow\b|\butroligt\b|\bny rekord/],
  ['stolt', /\btordengud|\bson of thor\b|\bthors søn/],
  ['glad', /\btillykke|\bgodt gået|\bvelkommen|\bgodmorgen|\bgod morgen|\bfantastisk|\bdejlig|\bsikke en flot/],
];
/** Det, han siger, tæller mest. Spørger man om en joke, smiler han, mens han fortæller, og griner bagefter. */
export function tone(heard: string, reply: string, after = false): string {
  const h = heard.toLowerCase(), r = reply.toLowerCase(); if (/\bjeg er (så |meget |lidt )?(ked|trist)|\bhar mistet\b/.test(h)) return 'trist';
  if (/\bjoke|\bvittighed|noget sjovt|få mig til at grine/.test(h)) return after ? 'griner' : 'glad'; return SAID.find(([, rx]) => rx.test(r))?.[0] ?? '';
}
export function mood(s: State, sinceTalk: number): string {
  if (!s.awake || s.boot) return ''; if (s.alerts.length) return 'sur'; if (s.feel && Date.now() < s.feelTo) return s.feel;
  switch (s.phase) { case 'lytter': return 'lytter'; case 'analyse': case 'henter': return 'tænker'; case 'fejl': return 'undrende'; case 'taler': return tone(s.heard, s.reply); case 'klar': return sinceTalk < 5000 ? tone(s.heard, s.reply, true) : ''; default: return ''; }
}
/** Solens højde i grader. Nok til at vide, om det er dag. */
export function sun(lat: number, lon: number, d = new Date()): number {
  const R = Math.PI / 180, n = d.getTime() / 864e5 - 10957.5, g = (357.529 + .98560028 * n) * R, l = (280.459 + .98564736 * n + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.439 * R, dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), h = (18.697374558 + 24.06570982441908 * n) * 15 * R + lon * R - ra;
  return Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(h)) / R;
}
export function skyOf(state: string, wind: number, up: boolean): string {
  if (/lightning|hail/.test(state) || (wind >= 17 && /rain|pouring|wind/.test(state))) return 'storm'; if (/^snowy$/.test(state)) return 'sne'; if (/rain|pouring/.test(state)) return 'regn';
  return up && /^(sunny|partlycloudy|windy)$/.test(state) ? 'sol' : 'stille';
}
async function outside() {
  if (!get().awake || document.hidden || !get().online) return;
  try { const r = await fetch(api('view/vejr?s=' + mine())); if (!r.ok) throw 0; const { data } = await r.json(); set({ sky: skyOf(data.now.sky, data.now.wind ?? 0, sun(55.1, 14.7) > -.8) }); } catch { set({ sky: 'stille' }); }
}
export function moods(core: Core) {
  const life = live(core); let spoke = -1e9, tinted = false, finds = 0, last = 0, seen = false;
  const tick = () => {
    const s = get(), t = performance.now(); if (s.phase === 'taler') spoke = t; const m = mood(s, t - spoke), eyes = m !== '' && m === s.feel;
    life.feel(m, eyes); if (tinted && !eyes) core.look(task(s)); tinted = eyes;
    life.sky(Date.now() < s.skyTo ? s.skyTry : s.sky); life.music(s.awake && !m && s.view === 'musik' && !!s.data?.players?.some((p: { state: string }) => p.state === 'playing'));
    if (seen && s.finds > finds) life.ravens(); seen = s.awake; finds = s.finds; if (s.awake && t - last > 600000 || (!last && s.awake)) { last = t; void outside(); }
  };
  watch(tick); setInterval(tick, 400); document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = 0; } }); return life;
}
export { FEELINGS };
