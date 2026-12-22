import type { Core, Profile } from './scene';
import type { Shape } from './shapes';
import * as sfx from './sfx';
import { get } from './store';
import { task } from './task';
/** Instruktøren: vælger, om kernen er ansigt eller hologram, og hvor den står. Følger kun den faktiske tilstand. */
export const SHAPES: Record<string, Shape> = { verden: 'klode', nyheder: 'klode', kalender: 'kalender', hus: 'hus', sikkerhed: 'hammer', musik: 'boelge', rejse: 'fly', energi: 'lyn', vejr: 'sky', system: 'net' };
let view: string | null = null, at = 0, timer = 0, was = '', alerts = 0, quiet = 0, tour = 0;
export function direct(core: Core) {
  const s = get(), t = performance.now(); clearTimeout(timer); if (s.view !== view) { view = s.view; at = t; }
  const talking = s.phase === 'taler' || s.phase === 'lytter'; if (talking) quiet = t;
  const own = s.view ? SHAPES[s.view] : undefined, held = t - at, stay = s.view === 'system' || s.view === 'verden' || (s.view === 'musik' && s.data?.players?.some((p: { state: string }) => p.state === 'playing'));
  if (s.view === 'system' && s.data?.nodes) core.setNodes([{ name: 'JARVIS', ok: true }, ...s.data.nodes]);
  let want: Shape = 'ansigt', again = 0;
  if (!s.awake) want = 'emblem';
  else if (s.saver) { const k = Math.floor((tour ||= t, (t - tour) / 45000)) % 4; want = (['ansigt', 'klode', 'ansigt', 'emblem'] as Shape[])[k]; again = 5000; }
  else if (own && s.land < 1 && !s.briefing) {
    if (stay) want = talking && s.view !== 'verden' && held > 2800 ? 'ansigt' : t - quiet < 1600 && s.view !== 'verden' && held > 2800 ? 'ansigt' : own; else want = held < (talking ? 2800 : 4600) ? own : 'ansigt';
    again = held < 2800 ? 2820 - held : held < 4600 ? 4620 - held : stay ? 1650 : 0;
  }
  if (!s.saver) tour = 0; if (again > 0) timer = window.setTimeout(() => direct(core), again);
  if (want !== was) { if (was && s.awake) { sfx.transform(); if (was === 'ansigt') sfx.crackle(.5); } was = want; } core.morph(want);
  const tall = innerWidth < innerHeight || innerWidth < 900, ultra = innerWidth / innerHeight > 2.4, net = core.to === 'net' && s.view === 'system';
  // Han står altid ved siden af teksten: til højre på forsiden, over den når et panel er åbent eller skærmen er på højkant.
  const up = innerWidth < innerHeight;
  if (!s.awake) core.move(0, tall ? .22 : .30, tall ? .7 : .60); else if (s.land === 2) core.move(0, -.02, 1.02); else if (up && (!s.view || s.view === 'verden')) core.move(0, s.saver ? .06 : .36, s.saver ? .8 : .56); else if (s.view === 'verden' || s.saver) core.move(0, .02, .84); else if (!s.view) core.move(.42, .02, .86);
  else if (s.view === 'model') core.move(tall ? 0 : -.72, tall ? .74 : .30, .34); else core.move(tall ? 0 : ultra ? -.12 : net ? -.44 : -.58, tall ? .70 : ultra ? .03 : .27, tall ? .30 : ultra ? .82 : net ? .56 : .47);
  core.look(task(s));
  const alarm = s.alerts.length > 0; if (s.alerts.length > alerts) core.strike(1); alerts = s.alerts.length;
  core.phase = alarm ? 'fejl' : s.phase; core.awake = s.awake && !s.boot || (s.awake && core.to === 'ansigt'); core.online = s.online || !s.awake; core.bolts = s.bolts; core.calm = s.calm; core.night = s.night; core.portal(s.rift ? 1 : 0); core.halt(s.only && s.awake && !s.view && !alarm);
  const p = s.profile as Profile | 'auto'; if (p !== prof) { prof = p; core.setProfile(p); }
}
let prof = 'auto';
