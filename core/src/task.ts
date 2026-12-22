import type { State } from './store';
/** Øjnenes farve følger den opgave, han faktisk er i gang med: det, der er sagt, serverens egen vurdering eller den visning, der er åben. */
export type Task = 'ro' | 'hus' | 'energi' | 'sikkerhed' | 'musik' | 'sekretær' | 'verden' | 'viden';
type RGB = [number, number, number];
/** a: dyb farve i iris, b: den lyse kerne, css: samme farve på skærmen. */
export const TASKS: Record<Task, { name: string; a: RGB; b: RGB; css: string }> = {
  ro: { name: '', a: [0, .45, 1], b: [.45, .92, 1], css: '#00c8ff' },
  hus: { name: 'Huset', a: [1, .30, .0], b: [1, .62, .10], css: '#ffab2e' },
  energi: { name: 'Energi', a: [0, .85, .10], b: [.30, 1, .28], css: '#3fe66b' },
  sikkerhed: { name: 'Sikkerhed', a: [1, .0, .02], b: [1, .10, .08], css: '#ff4545' },
  musik: { name: 'Musik', a: [1, .02, .42], b: [1, .22, .68], css: '#ff5cb8' },
  sekretær: { name: 'Sekretær', a: [.62, .70, .82], b: [1, 1, 1], css: '#ffffff' },
  verden: { name: 'Verden', a: [0, .80, .52], b: [.20, 1, .80], css: '#2ff0cc' },
  viden: { name: 'Viden', a: [.34, .06, 1], b: [.60, .30, 1], css: '#a67bff' },
};
export const OF_VIEW: Record<string, Task> = { hus: 'hus', energi: 'energi', sikkerhed: 'sikkerhed', musik: 'musik', kalender: 'sekretær', opgaver: 'sekretær', mail: 'sekretær', executive: 'sekretær', pakker: 'sekretær', regninger: 'sekretær', vejr: 'verden', verden: 'verden', rejse: 'verden', nyheder: 'verden', system: 'ro', model: 'viden' };
const WORDS: [Task, RegExp][] = [
  ['sikkerhed', /sikkerhed|alarm|\blås|kamera|dørklokke|indbrud|\brøg|mjølner/],
  ['energi', /strøm|energi|elpris|watt|forbrug|\bel\b/],
  ['verden', /vejr|\bregn(?! ud)(er|en)?\b|\bsne|blæs|solskin|udenfor|nyhed|verden|rejse|\bfly|satellit|klode|god'?s eye|bifrost|heimdall|dubai/],
  ['hus', /\blys(et|ene)?\b|lampe|varme|temperatur|grader|\bhus(et|ets)?\b|vindue|støvsug|vaskemaskine|termostat|hygge|asgard/],
  ['musik', /musik|\bsang|\bspil\b|sonos|spotify|radio|højttaler|\bpause\b|lydstyrke|\bskru\b|valhalla/],
  ['sekretær', /kalender|aftale|møde|mail|opgave|indkøb|huskeliste|påmind|mind mig|executive|briefing|godmorgen|godaften|\bodin\b/],
  ['hus', /\b(tænd|sluk)\b/],
];
export function task(s: State): Task {
  if (s.alerts.length) return 'sikkerhed'; const busy = s.phase !== 'klar' && s.phase !== 'fejl', view = s.view ? OF_VIEW[s.view] ?? 'ro' : null;
  if (s.phase === 'lytter' || !s.awake) return 'ro'; if (view && !busy) return view; const known = OF_VIEW[s.task]; if (!s.heard) return known ?? view ?? 'ro';
  const t = s.heard.toLowerCase(); return WORDS.find(([, rx]) => rx.test(t))?.[0] ?? known ?? 'viden';
}
