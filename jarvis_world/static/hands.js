/* Håndstyring af kloden med kameraet.
   Knib med én hånd og flyt den: drej og flyt. Slip i fart: kloden ruller videre. Knib med begge hænder og træk dem fra hinanden eller sammen: zoom. Tommel op eller ned: zoom ind eller ud med én hånd.
   Hurtigt knib uden at flytte hånden, eller pegefinger holdt stille: klik. Knytnæve, der vrides: roter kloden; op og ned: vip den. Åben hånd holdt stille: stop. V-tegn holdt i et sekund: hjem.
   Tegnene styrer kun kloden og panelerne, aldrig noget i huset.
   Billedet behandles i browseren og sendes ingen steder. Kameraet starter kun ved et tryk på knappen på denne skærm. */
const FILES = new URL('./hands/', import.meta.url).href;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const LOST = 250;      // ms en hånd må være væk, før den slipper sit greb
const THROW = .35;     // skærmbredder pr. sekund: slippes der hurtigere, ruller kloden videre
const FRICTION = 3;    // pr. sekund: hvor hurtigt den falder til ro

/** One Euro-filter (Casiez m.fl. 2012): rolig, når hånden er stille, og uden forsinkelse, når den er hurtig. Ens ved alle billedhastigheder. */
class Smooth {
  constructor(v, now) { this.v = v; this.speed = 0; this.t = now; }
  next(raw, now, width) {
    const dt = clamp((now - this.t) / 1000, .001, .5), part = (hz) => 1 - Math.exp(-2 * Math.PI * hz * dt);
    this.t = now; this.speed += ((raw - this.v) / dt / width - this.speed) * part(1);
    return this.v += (raw - this.v) * part(1 + 9 * Math.abs(this.speed));
  }
}

export const HOLD = { peg: 600, v: 1000, aaben: 600 };  // ms et tegn skal holdes stille, før det virker
const TAP = 400;      // ms: et knib, der er kortere end det og ikke flytter sig, er et klik
const WAKE = 500;      // ms en åben hånd skal løftes for at vække styringen
const PAUSE = 15000;   // ms uden brug, før der holdes pause
const SETTLE = 90;     // ms en ny håndform skal vare, før den tæller
const REST = 700;      // ms efter et kast, hvor den åbne hånd ikke tæller som et stop
const TURN = .57;      // skærmbredder pr. omdrejning af knytnæven, så kloden drejer lige så meget som hånden
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

/** Mål på en hånd, uafhængigt af størrelse og drejning. Bruger punkterne i 3D, når de findes, så en hånd på skrå også læses rigtigt. */
function measure(p, aspect) {
  const w = p.world, q = w ?? p, k = w ? 1 : aspect;
  const d = (a, b) => Math.hypot((q[a].x - q[b].x) * k, q[a].y - q[b].y, ((q[a].z ?? 0) - (q[b].z ?? 0)) * k), palm = Math.max(d(0, 9), d(5, 17), 1e-6);
  // 1 er en helt strakt finger. En bøjet finger har kort vej fra kno til spids i forhold til sin længde.
  const fingers = FINGERS.map(([a, b, c, e]) => { const len = d(a, b) + d(b, c) + d(c, e); return len < 1e-6 ? 1 : d(a, e) / len; });
  return { fingers, thumb: d(2, 4) / Math.max(d(2, 3) + d(3, 4), 1e-6), t5: d(4, 5) / palm, t9: d(4, 9) / palm, gap: d(4, 8) / palm, spread: d(8, 12) / palm };
}
/** Er tommelen håndens højeste eller laveste punkt? */
function thumbEnd(p, aspect, ease = 1) {
  const y = p[4].y, rest = p.filter((_, n) => n !== 4 && n !== 3).map((o) => o.y);
  return Math.abs(y - p[2].y) > .4 * ease * Math.abs((p[4].x - p[2].x) * aspect) && (y < p[2].y ? y < Math.min(...rest) : y > Math.max(...rest));
}
const vector = (m) => [...m.fingers, m.thumb * .5, m.t5 * .5, m.t9 * .5, Math.min(m.gap, 1.2) * .5, m.spread * .5];
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

/** Håndens form ud fra alle fingre: 'naeve', 'tommel', 'peg', 'v', 'aaben' eller ''. Har Jarvis lært hånden at kende, bruges det først, og ellers de faste grænser, som er målt på fotos. */
export function shapeOf(p, aspect = 4 / 3, was = '', learned = null) {
  const m = measure(p, aspect), rule = ruled(p, m, aspect, was);
  if (!learned || (rule && !learned.signs[rule])) return rule;
  const v = vector(m), near = Object.entries(learned.signs).map(([k, c]) => [k, apart(v, c) * (k === was ? .8 : 1)]).sort((a, b) => a[1] - b[1]);
  if (!near.length || near[0][1] > .4 || (near[1] && near[1][1] < near[0][1] * 1.25)) return rule;
  const k = near[0][0];
  return k === 'knib' ? '' : k === 'tommel' && !thumbEnd(p, aspect, was === 'tommel' ? .85 : 1) ? 'naeve' : k;
}
function ruled(p, { fingers: [i, m, r, l], thumb, t5, t9, gap, spread }, aspect, was) {
  const up = (v) => v > .85, down = (v) => v < (was ? .78 : .7), ease = was === 'tommel' ? .85 : 1;
  // Tommel op eller ned: strakt og væk fra hånden. De andre fingre må gerne være løst lukkede.
  if (Math.max(i, m, r, l) < .92 && (i + m + r + l) / 4 < .87 && thumb > .92 * ease && t5 > .55 * ease && t9 > .7 * ease && thumbEnd(p, aspect, ease)) return 'tommel';
  if ([i, m, r, l].every(down)) return 'naeve';
  if (i > .76 && Math.max(m, r, l) < .8 && i - Math.max(m, r, l) > .18) return 'peg';
  if (Math.min(i, m) > .8 && Math.max(r, l) < .78 && spread > .2) return 'v';
  if ([i, m, r, l].every(up) && gap > .5) return 'aaben';
  return '';
}

/** Tegnene, der læres, i den rækkefølge de vises. */
export const SIGNS = [
  ['aaben', '✋', 'Åben hånd', 'Spred fingrene, og vis håndfladen.'], ['knib', '👌', 'Knib', 'Saml tommel og pegefinger, og hold dem samlet.'], ['peg', '☝️', 'Pegefinger', 'Stræk kun pegefingeren.'],
  ['naeve', '✊', 'Knytnæve', 'Luk hånden med tommelen ind over fingrene.'], ['tommel', '👍', 'Tommel op', 'Lad tommelen pege opad.'], ['v', '✌️', 'V-tegn', 'Stræk pegefinger og langfinger.'],
];
// Groft tjek af, at det viste ligner tegnet. Ellers kunne en forkert visning ødelægge styringen.
const SANE = {
  aaben: (m) => Math.min(...m.fingers) > .72 && m.gap > .45, knib: (m, pinch) => pinch < .55, peg: ({ fingers: [i, a, b, c] }) => i > .7 && i - Math.max(a, b, c) > .1,
  naeve: (m) => Math.max(...m.fingers) < .82 && m.t9 < .75, tommel: (m) => m.thumb > .8 && m.t9 > .5 && m.fingers.reduce((n, v) => n + v, 0) < 3.5, v: ({ fingers: [i, a, b, c] }) => Math.min(i, a) - Math.max(b, c) > .1,
};
const middle = (list, part = .5) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))];
/** Afstanden mellem tommel og pegefinger i billedet, målt i håndflader. */
const pinchGap = (p, aspect) => { const d = (a, b) => Math.hypot((p[a].x - p[b].x) * aspect, p[a].y - p[b].y); return d(4, 8) / Math.max(d(0, 9), d(5, 17) * 1.4, .01); };

/** Lærer af viste tegn. shown: { tegn: [hænder] }. Et tegn, der er set for lidt, ser forkert ud eller ligner et andet, bliver ikke gemt. */
export function learn(shown, aspect = 4 / 3) {
  const signs = {}, report = {}, seen = {};
  for (const [k] of SIGNS) {
    const list = shown[k] ?? []; if (list.length < 12) { report[k] = 'for lidt'; continue; }
    const m = list.map((p) => measure(p, aspect)), good = list.filter((p, i) => SANE[k](m[i], pinchGap(p, aspect)));
    if (good.length < list.length * .6) { report[k] = 'ligner ikke'; continue; }
    seen[k] = good.map((p) => vector(measure(p, aspect))); signs[k] = seen[k][0].map((_, i) => middle(seen[k].map((v) => v[i]))); report[k] = 'lært';
  }
  for (const k of Object.keys(seen)) {
    const right = seen[k].filter((v) => Object.entries(signs).every(([o, c]) => o === k || apart(v, c) > apart(v, signs[k]) * 1.25)).length;
    if (right < seen[k].length * .8) report[k] = 'forveksles';
  }
  for (const k in report) if (report[k] !== 'lært') delete signs[k];
  let pinch = null;
  if (signs.knib && signs.aaben) {
    const shut = middle(shown.knib.map((p) => pinchGap(p, aspect)), .9), open = middle(shown.aaben.map((p) => pinchGap(p, aspect)), .1);
    if (open - shut > .25) { const on = clamp(shut + .3 * (open - shut), .2, .5); pinch = [on, clamp(on + .2, on + .1, open - .05)]; }
  }
  return { model: Object.keys(signs).length ? { signs, pinch } : null, report };
}
/** Fra håndpunkter til handlinger. Kender hverken kamera eller klode, så den kan testes alene. */
export class Gestures {
  constructor() { this.hands = []; this.drag = null; this.glide = null; this.span = 0; this.wait = false; this.turn = null; this.thrown = -1e9; this.ids = 0; this.speed = 1; this.reach = 1.5; this.learned = null; this.sleepAfter = Infinity; this.asleep = false; this.used = null; this.wake = null; }  // speed: hvor meget kloden flytter sig i forhold til hånden. reach: hvor langt sigtet når

  /** list: hænder med 21 punkter (0-1, allerede spejlvendt). Returnerer handlinger i rækkefølge.
      Bruges hænderne ikke i et stykke tid, holdes der pause, og intet virker, før en åben hånd løftes. */
  update(list, now, w, h, aspect = 4 / 3) {
    const out = this.step(list, now, w, h, aspect); this.used ??= now;
    if (!this.asleep) {
      if (out.length || this.glide || this.drag?.on || this.turn?.on) this.used = now;
      if (now - this.used < this.sleepAfter) return out;
      this.asleep = true; this.wake = null; return [...out, ...this.release()];
    }
    this.clear();
    const up = this.hands.find((o) => o.shape === 'aaben' && o.at === now && o.points[0].y > o.points[12].y);
    this.wake = up ? this.wake ?? now : null;
    for (const o of this.hands) { o.hold = o === up ? clamp((now - this.wake) / WAKE, 0, 1) : 0; o.hit = -1e9; }
    if (up && now - this.wake >= WAKE) { this.awake(now); for (const o of this.hands) { o.done = true; o.hold = 0; } }
    return [];
  }
  awake(now) { this.asleep = false; this.wake = null; this.used = now; this.wait = true; }
  clear() { this.drag = this.glide = this.turn = this.push = null; this.span = 0; }

  step(list, now, w, h, aspect) {
    const out = [], dist = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y), left = [...this.hands], before = left.length;
    this.w = w; this.h = h;
    this.hands = list.slice(0, 2).map((p) => {
      // Rækkefølgen af hænder kan skifte mellem to billeder, så hver hånd parres med den nærmeste fra før.
      let old = null, best = .3;
      for (const o of left) { const d = dist(o.wrist, p[0]); if (d < best) { best = d; old = o; } }
      if (old) left.splice(left.indexOf(old), 1);
      const palm = Math.max(dist(p[0], p[9]), dist(p[5], p[17]) * 1.4, .01), gap = dist(p[4], p[8]) / palm;
      // I en knytnæve ligger tommel og pegefinger også tæt. Den må ikke blive til et knib.
      let raw = shapeOf(p, aspect, old?.shape, this.learned), [shut, open] = this.learned?.pinch ?? [.3, .5];
      const u = this.turn, roll = Math.atan2(p[17].y - p[5].y, (p[17].x - p[5].x) * aspect);
      if (raw === 'tommel' && u?.on && u.id === old?.id) {  // midt i et vrid må en løs tommel ikke starte en zoom, men står hånden stille, er det en tommel
        if (u.rest === undefined || Math.abs(Math.atan2(Math.sin(roll - u.rest), Math.cos(roll - u.rest))) > .12) { u.rest = roll; u.restAt = now; }
        if (now - u.restAt < 300) raw = 'naeve';
      }
      const fist = (s) => s === 'naeve' || s === 'tommel', pinch = old?.pinch ? gap < open : gap < shut && !fist(raw) && !fist(old?.shape);
      const seen = old?.raw === raw ? old.since : now, shape = pinch ? '' : now - seen >= SETTLE ? raw : old?.pinch ? '' : old?.shape ?? '';
      const a = shape === 'peg' ? p[8] : shape === 'naeve' ? p[9] : { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 };
      const x = clamp(w * (.5 + (a.x - .5) * this.reach), 0, w - 1), y = clamp(h * (.5 + (a.y - .5) * this.reach), 0, h - 1);
      const same = old && (old.shape === shape || !['peg', 'naeve'].some((s) => s === shape || s === old.shape));  // nyt sigtepunkt på hånden: begynd forfra uden at glide derhen
      const fx = same ? old.fx : new Smooth(x, now), fy = same ? old.fy : new Smooth(y, now);
      const o = { id: old?.id ?? ++this.ids, wrist: p[0], points: p, anchor: a, fx, fy, x: same ? fx.next(x, now, w) : x, y: same ? fy.next(y, now, w) : y, pinch, raw, since: seen, shape, at: now, done: old?.shape === shape && old.done, hit: old?.hit ?? -1e9, base: old?.shape === shape ? old.base : null, hold: 0 };
      if (!o.base || Math.hypot(o.x - o.base.x, o.y - o.base.y) > .04 * w) { o.base = { x: o.x, y: o.y, t: now }; if (shape === 'peg') o.done = false; }
      o.palm = { x: w * p[9].x * this.reach, y: h * p[9].y * this.reach };  // knoen står stille, når fingrene lukker sig om et knib
      o.trail = pinch ? old?.trail ?? [] : [...(old?.trail ?? []).filter((q) => now - q.t < 160), { x: o.x, y: o.y, t: now }];
      o.roll = roll; o.edge = dist(p[5], p[17]) < .25 * palm;
      return o;
    });
    // En hånd, der forsvinder i et kort øjeblik, må ikke slippe grebet. Det gælder hver hånd for sig, så zoom heller ikke afbrydes.
    this.hands.push(...left.filter((o) => (o.pinch || o.shape === 'naeve') && now - o.at < LOST).slice(0, Math.max(0, before - this.hands.length)));

    const held = this.hands.filter((o) => o.pinch);
    if (held.length) out.push(...this.halt());  // et nyt knib griber kloden, mens den ruller
    out.push(...this.twist(held.length ? null : this.hands.find((o) => o.shape === 'naeve'), now));
    out.push(...this.signs(held.length > 0 || !!this.turn, now));
    out.push(...this.thumb(held.length || this.turn ? null : this.hands.find((o) => o.shape === 'tommel' && o.raw === 'tommel' && o.at === now), now));
    if (held.length === 2) {
      if (this.drag) { if (this.drag.on) out.push({ type: 'drop', ...this.at(this.drag) }); this.drag = null; }
      const [a, b] = held, span = Math.max(40, Math.hypot(a.x - b.x, a.y - b.y));
      if (!this.span) this.span = span;
      const f = Math.log2(span / this.span);
      if (Math.abs(f) > .02) { out.push({ type: 'zoom', amount: clamp(f, -.5, .5) * this.speed, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); this.span = span; }
      this.wait = true;
      return out;
    }
    this.span = 0;
    if (!held.length) this.wait = false;
    if (held.length === 1 && !this.wait) {  // efter zoom skal begge hænder slippe, ellers hopper kloden
      const { x, y } = held[0];
      if (!this.drag) this.drag = { x0: x, y0: y, x, y, s: this.speed, on: false, path: [], id: held[0].id, t0: now, palm: held[0].palm, aim: held[0].trail[0] ?? { x, y } };  // fingrene flytter sig, når de lukker, så der sigtes dér, hvor hånden var lige før
      const d = this.drag;
      if (!d.on && Math.hypot(held[0].palm.x - d.palm.x, held[0].palm.y - d.palm.y) > (now - d.t0 < 250 ? 30 : 14)) { d.on = true; d.x0 = x; d.y0 = y; out.push({ type: 'grab', x: d.x0, y: d.y0 }); }  // et knib uden bevægelse er ikke et klik
      const moved = x !== d.x || y !== d.y; d.x = x; d.y = y;
      if (d.on && moved) out.push({ type: 'drag', ...this.at(d) });
      if (held[0].at === now) { d.path.push({ x, y, t: now }); while (now - d.path[0].t > 120) d.path.shift(); }
    } else out.push(...this.letGo(now));
    return out;
  }

  /** Hvor grebet er på skærmen, når følsomheden er regnet med. */
  at(d) { return { x: d.x0 + (d.x - d.x0) * d.s, y: d.y0 + (d.y - d.y0) * d.s }; }

  /** Knytnæven som drejeknap: vrid roterer, op og ned vipper. */
  twist(o, now) {
    const out = [], t = this.turn;
    if (t && t.id !== o?.id) { this.turn = null; if (t.on) out.push({ type: 'twist-drop', x: t.x, y: t.y }); }
    if (!o) return out;
    if (!this.turn) { this.turn = { id: o.id, roll: o.roll, sum: 0, smooth: new Smooth(0, now), y0: o.y, on: false, x: this.w / 2, y: this.h / 2 }; return out; }
    const u = this.turn;
    if (o.at !== now || o.raw !== 'naeve') return out;  // mens hånden åbner sig, må kloden ikke rykke tilbage
    // Set fra kanten er vinklen for usikker, så da springes den over.
    if (!o.edge) { u.sum += Math.atan2(Math.sin(o.roll - u.roll), Math.cos(o.roll - u.roll)); u.roll = o.roll; }
    const a = u.smooth.next(u.sum, now, Math.PI), dy = o.y - u.y0;
    if (!u.on && (Math.abs(a) > .12 || Math.abs(dy) > .04 * this.h)) { u.on = true; u.a0 = a; u.y0 = o.y; out.push(...this.halt(), { type: 'twist-grab', x: u.x, y: u.y }); return out; }
    if (!u.on) return out;
    const s = Math.min(1, this.speed * 1.4), x = this.w / 2 - (a - u.a0) / (2 * Math.PI) * TURN * this.w * s, y = this.h / 2 + (o.y - u.y0) * .5 * s;
    if (Math.hypot(x - u.x, y - u.y) > .3) { u.x = x; u.y = y; out.push({ type: 'twist', x, y }); }
    return out;
  }

  /** Tommel op eller ned: zoom, så længe tegnet holdes. Den begynder roligt og bliver hurtigere. */
  thumb(o, now) {
    const up = o && o.points[4].y < o.points[2].y, t = this.push;
    if (!o) { if (t && now - t.last > LOST) this.push = null; return []; }
    o.up = up;
    if (!t || t.up !== up || t.id !== o.id) { this.push = { id: o.id, up, t0: now, last: now }; return []; }
    const dt = clamp((now - t.last) / 1000, 0, .1), held = (now - t.t0) / 1000; t.last = now;
    if (held < .2) return [];
    return [...this.halt(), { type: 'zoom', amount: (up ? 1 : -1) * this.speed * (.6 + .5 * Math.min(2, held)) * dt, x: this.w / 2, y: this.h / 2, one: true }];
  }

  /** Tegn, der skal holdes stille. Hvert tegn virker én gang; derefter skal hånden skifte form, eller pegefingeren flytte sig. */
  signs(busy, now) {
    for (const o of this.hands) {
      const need = HOLD[o.shape];
      if (!need || o.at !== now) continue;
      if (busy) { o.base.t = now; continue; }
      const from = o.shape === 'aaben' ? Math.max(o.base.t, this.thrown + REST) : o.base.t;
      o.hold = o.done ? 0 : clamp((now - from) / need, 0, 1);
      if (o.hold < 1) continue;
      for (const k of this.hands) if (k.shape === o.shape) k.done = true;
      o.hold = 0; o.hit = now;
      return [...this.halt(), o.shape === 'peg' ? { type: 'select', x: o.x, y: o.y } : { type: o.shape === 'v' ? 'home' : 'stop' }];
    }
    return [];
  }

  /** Hånden slipper. Var den i fart, ruller kloden videre; ellers slippes den, hvor den er. */
  letGo(now) {
    const d = this.drag, a = d?.path[0], b = d?.path.at(-1);
    if (d?.on && b && now - b.t < 120 && b.t - a.t >= 30) {
      const s = 1000 / (b.t - a.t), vx = (b.x - a.x) * s, vy = (b.y - a.y) * s, v = Math.hypot(vx, vy), k = Math.min(1, 2 * this.w / v);
      if (v > THROW * this.w) { this.drag = null; this.thrown = now; this.glide = { ...this.at(d), vx: vx * k * d.s, vy: vy * k * d.s, t: now }; return []; }
    }
    this.drag = null;
    const o = d && !d.on && now - d.t0 >= 30 && now - d.t0 < TAP && this.hands.find((k) => k.id === d.id && k.at === now);
    if (o) { o.hit = now; o.done = true; return [{ type: 'select', x: d.aim.x, y: d.aim.y }]; }
    return d?.on ? [{ type: 'drop', ...this.at(d) }] : [];
  }

  /** Kaldes for hvert skærmbillede: ruller kloden videre efter et kast, til den falder til ro eller når kanten. */
  tick(now) {
    const g = this.glide;
    if (!g) return [];
    const dt = clamp((now - g.t) / 1000, 0, .1), f = Math.exp(-FRICTION * dt);
    if (!dt) return [];
    const x = g.x + g.vx * dt, y = g.y + g.vy * dt;
    if (x < 0 || y < 0 || x > this.w - 1 || y > this.h - 1 || Math.hypot(g.vx, g.vy) < 15) return this.halt();
    Object.assign(g, { x, y, vx: g.vx * f, vy: g.vy * f, t: now });
    return [{ type: 'drag', x, y }];
  }

  halt() { const g = this.glide; this.glide = null; return g ? [{ type: 'drop', x: g.x, y: g.y }] : []; }
  release() { const d = this.drag; this.drag = null; this.span = 0; return [...this.twist(null, 0), ...(d?.on ? [{ type: 'drop', ...this.at(d) }] : this.halt())]; }
}

/** Sender handlingerne til kloden som almindelige musebevægelser. Så gælder originalens egne regler, også når man følger et fly. */
export class Mouse {
  constructor(canvas) { this.canvas = canvas; }
  send(e) {
    const c = this.canvas, r = c.getBoundingClientRect(), at = { clientX: r.left + e.x, clientY: r.top + e.y, bubbles: true, cancelable: true, view: window };
    // Kloden måler hjulet i forhold til vinduets højde. Dobbelt så langt mellem hænderne giver cirka 4 gange nærmere, uanset vindue.
    // Kloden zoomer mod musens sidste sted, så den flyttes derhen først.
    if (e.type === 'zoom') c.dispatchEvent(new PointerEvent('pointermove', { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: -1, buttons: 0 }));
    if (e.type === 'zoom') return void c.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: -e.amount * r.height, deltaMode: 0 }));
    if (e.type === 'select') { this.send({ ...e, type: 'grab' }); this.send({ ...e, type: 'drop' }); return void c.dispatchEvent(new MouseEvent('click', at)); }
    // Knytnæven bruger musens midterste knap. Den roterer og vipper kloden i originalens egen styring.
    const mid = e.type.startsWith('twist'), step = { twist: 'drag', 'twist-grab': 'grab', 'twist-drop': 'drop' }[e.type] ?? e.type;
    const name = { grab: 'pointerdown', drag: 'pointermove', drop: 'pointerup' }[step], ID = 90210;
    // Kloden beder browseren fastholde pegeren. Det kan den ikke med en, der ikke findes, så netop den besked springes over.
    const own = ['setPointerCapture', 'releasePointerCapture'];
    for (const k of own) c[k] = (id) => id === ID ? undefined : Element.prototype[k].call(c, id);
    try {
      c.dispatchEvent(new PointerEvent(name, { ...at, pointerId: ID, pointerType: 'mouse', isPrimary: true, button: step === 'drag' ? -1 : mid ? 1 : 0, buttons: step === 'drop' ? 0 : mid ? 4 : 1 }));
    } finally { for (const k of own) delete c[k]; }
  }
}

/** Sender hver handling til det, hånden peger på: et glaspanel eller kloden bagved. Valget holder, til hånden slipper. */
export class Route {
  constructor(panels) { this.panels = panels; this.one = null; this.two = undefined; this.where = null; this.toward = null; }
  /** Det valgte på kloden, hvis det kan ses lige nu. */
  marked(canvas) {
    const scene = window.__godsEyeView?.viewer?.scene, pos = this.where?.(), cam = scene?.camera?.positionWC; if (!pos || !cam) return null;
    const R = 6.36e6, high = (q) => Math.sqrt(Math.max(q.x ** 2 + q.y ** 2 + q.z ** 2 - R ** 2, 0));  // ligger det bag horisonten, zoomes der mod midten
    if (Math.hypot(pos.x - cam.x, pos.y - cam.y, pos.z - cam.z) > high(cam) + high(pos)) return null;
    const p = scene.cartesianToCanvasCoordinates(pos); return p && p.x > 0 && p.y > 0 && p.x < canvas.clientWidth && p.y < canvas.clientHeight ? { x: p.x, y: p.y } : null;
  }
  send(list, g, mouse, box) {
    const held = g.hands.filter((o) => o.pinch), under = (o) => this.panels?.at(box.left + o.x, box.top + o.y) ?? null;
    if (held.length < 2) this.two = undefined;
    this.toward = null;
    for (let e of list) {
      if (e.one) { this.toward = this.marked(mouse.canvas); e = { ...e, ...this.toward }; }
      if (e.type.startsWith('twist')) { mouse.send(e); continue; }
      if (e.type === 'home') { void goHome(); continue; }
      if (e.type === 'stop') { this.panels?.still?.(); void command('move_camera', { motion: 'stop' }); continue; }
      if (e.type === 'select') {
        const t = target(box.left + e.x, box.top + e.y, box, mouse.canvas, true);
        if (t?.button) t.button.click(); else if (t) this.where = t.where ?? null;
        if (t && !t.button) mouse.send({ ...e, x: t.x - box.left, y: t.y - box.top });
        continue;
      }
      if (e.type === 'zoom') {
        if (this.two === undefined) this.two = held.map(under).find(Boolean) ?? null;
        if (this.two) this.two.resize(e.amount); else mouse.send(e);
        continue;
      }
      const x = box.left + e.x, y = box.top + e.y;
      if (e.type === 'grab') { this.one = under(e); this.one?.grab(x, y); }
      else if (this.one && e.type === 'drag') this.one.drag(x, y);
      else if (this.one) { this.one.drop(); this.one = null; }
      else mouse.send(e);
      if (e.type === 'grab' && !this.one) mouse.send(e);
    }
    // Et kast: panelet ruller selv videre, så kloden ikke også gør det.
    if (this.one && g.glide) { this.one.drop(g.glide.vx, g.glide.vy); this.one = null; g.glide = null; }
    this.panels?.hover(g.hands.map(under));
  }
}

const BUTTONS = '.jwg button, #jwp>button, [data-haand]';  // det eneste på siden, en hånd kan trykke på, ud over kloden
/** Det, hånden sigter på: en knap inden for 40 pixels, ellers det nærmeste på kloden. En finger rammer ikke så præcist som en mus. */
function target(px, py, box, canvas, click = false) {
  let best = null, far = 40;
  for (const b of document.querySelectorAll(BUTTONS)) {
    const r = b.getBoundingClientRect(), x = clamp(px, r.left + 2, r.right - 2), y = clamp(py, r.top + 2, r.bottom - 2), d = Math.hypot(px - x, py - y);
    if (r.width && d < far && b.contains(document.elementFromPoint(x, y))) { far = d; best = { button: b, x: r.left + r.width / 2, y: r.top + r.height / 2, rect: r }; }
  }
  if (best || document.elementFromPoint(px, py) !== canvas) return best;
  const v = window.__godsEyeView?.viewer, scene = v?.scene, at = { x: px - box.left, y: py - box.top };
  try {
    const place = (o) => () => { try { return o.primitive?.position ?? o.id?.position?.getValue?.(v.clock.currentTime) ?? null; } catch { return null; } };  // slås op hver gang, for et fly flytter sig
    const hit = scene?.pick(at, 90, 90), pos = hit?.id === undefined ? null : place(hit)(), p = pos && scene.cartesianToCanvasCoordinates(pos);
    if (p && Math.hypot(p.x - at.x, p.y - at.y) < 80) return { x: box.left + p.x, y: box.top + p.y, where: place(hit) };
    if (click) for (const r of [0, 10, 20, 30, 40]) for (let i = 0; i < (r ? 8 : 1); i++) { const q = { x: at.x + Math.cos(i * Math.PI / 4) * r, y: at.y + Math.sin(i * Math.PI / 4) * r }; const o = scene?.pick(q); if (o?.id !== undefined) return { x: box.left + q.x, y: box.top + q.y, where: place(o) }; }
  } catch { /* så bruges selve sigtet */ }
  return click ? { x: px, y: py } : null;
}
/** Samme kommandoer, som JARVIS selv bruger til kloden. */
async function command(name, args = {}) {
  const run = window.__godsEyeView?.voiceCommands?.runner ?? window.__gevVoiceCommands?.runner;
  try { return await run?.(name, args); } catch (err) { console.warn('[JARVIS]', name, err.message); return null; }
}
async function goHome() {
  const c = await fetch(`${window.__JWC_BASE || ''}/jarvis/api/config`).then((r) => r.ok ? r.json() : null).catch(() => null), h = c?.home?.lat ? c.home : { lat: 55.13, lon: 14.92 };
  await command('control_cockpit', { action: 'exit' }); await command('stop_tracking');
  await command('fly_to_location', { latitude: h.lat, longitude: h.lon, rangeM: 45000 });
}

const globe = () => window.__godsEyeView?.viewer?.canvas ?? document.querySelector('.cesium-widget canvas');
const shown = () => { try { return !(window.parent !== window && window.parent.__JARVIS_CORE) || window.frameElement.classList.contains('on'); } catch { return true; } };
const WHY = { NotAllowedError: 'Browseren gav ikke adgang til kameraet.', NotFoundError: 'Der er intet kamera på denne enhed.', NotReadableError: 'Kameraet bruges af et andet program.' };
let run = null, ui = null, hideNote = 0;
const KEY = 'jwh-foelsomhed';
/** Følsomhed fra 0,2 (rolig) til 1 (kloden følger hånden helt). Huskes på denne skærm. */
export function speed(v) {
  try { if (v !== undefined) localStorage.setItem(KEY, v); v = localStorage.getItem(KEY); } catch { /* privat vindue */ }
  const s = clamp(Number(v) || .5, .2, 1); if (run) run.gestures.speed = s; return s;
}

const HANDS = 'jwh-haender';
/** Det, Jarvis har lært om hænderne på denne skærm. Kun få tal, aldrig billeder. */
function known(v) {
  try { if (v === null) localStorage.removeItem(HANDS); else if (v) localStorage.setItem(HANDS, JSON.stringify(v)); const m = JSON.parse(localStorage.getItem(HANDS)); return m && Object.values(m.signs ?? {}).every((c) => c.length === 9 && c.every(Number.isFinite)) && m.signs ? m : null; } catch { return null; }
}

/** Indlæring: hvert tegn vises i et par sekunder. Imens styrer hænderne ingenting. */
class Lesson {
  constructor(r) { this.r = r; this.i = 0; this.shown = {}; this.begin(performance.now()); }
  begin(now) { const [k, icon, title, text] = SIGNS[this.i]; this.key = k; this.t0 = now; this.time = 0; this.last = now; this.shown[k] = []; ui.icon.textContent = icon; ui.title.textContent = `${this.i + 1} af ${SIGNS.length}: ${title}`; ui.text.textContent = text; }
  frame(hands, now, aspect) {
    const wait = now - this.t0 < 2000, dt = Math.min(200, now - this.last); this.last = now;
    if (!wait && hands.length) { this.time += dt; this.shown[this.key].push(...hands); }
    ui.state.textContent = wait ? 'Gør klar …' : hands.length ? 'Hold den. Drej hånden lidt imens.' : 'Jeg kan ikke se hånden.'; ui.bar.style.width = `${Math.min(100, this.time / 25)}%`;
    if (this.time < 2500 && now - this.t0 < 12000) return;
    if (++this.i < SIGNS.length) return this.begin(now);
    const { model, report } = learn(this.shown, aspect), bad = SIGNS.filter(([k]) => report[k] !== 'lært').map(([k, , title]) => `${title} (${report[k]})`);
    if (model) this.r.gestures.learned = known(model) ?? model;
    endLesson(!model ? 'Jeg kunne ikke lære tegnene. Prøv med mere lys på hænderne.' : bad.length ? `Lært ${SIGNS.length - bad.length} af ${SIGNS.length} tegn. Disse bruger stadig standard: ${bad.join(', ')}.` : 'Alle seks tegn er lært.');
  }
}
function startLesson() {
  const r = run; if (!r?.model || r.lesson) return;
  if (r.mouse) r.route.send(r.gestures.release(), r.gestures, r.mouse, r.mouse.canvas.getBoundingClientRect());
  note(''); r.lesson = new Lesson(r); ui.lesson.hidden = false;
}
function endLesson(why = '') {
  const r = run; ui.lesson.hidden = true; ui.forget.hidden = !known(); if (!r) return;
  r.lesson = null; r.gestures.clear(); r.gestures.awake(performance.now()); for (const o of r.gestures.hands) o.done = true; note(why, 9000);
}

function note(text, ms = 0) { clearTimeout(hideNote); ui.note.textContent = text; ui.note.hidden = !text; if (ms) hideNote = setTimeout(() => { ui.note.hidden = true; }, ms); }

export function stop(why = '') {
  const r = run; run = null;
  if (r) {
    r.stream?.getTracks().forEach((t) => t.stop()); r.model?.close();
    if (r.mouse) { const left = r.gestures.release(); r.gestures.hands = []; r.route.send(left, r.gestures, r.mouse, r.mouse.canvas.getBoundingClientRect()); }
  }
  if (!ui) return;
  ui.lesson.hidden = true; ui.video.srcObject = null; ui.box.classList.remove('on'); ui.button.setAttribute('aria-pressed', 'false'); draw([]);
  note(why, 7000);
}

export async function start() {
  if (run) return;
  if (!navigator.mediaDevices?.getUserMedia) return note('Kameraet virker kun over https, fx via Nabu Casa.', 9000);
  const r = run = { gestures: new Gestures(), route: new Route(window.__jwcPanels) };
  r.gestures.reach = 1.3; r.gestures.sleepAfter = PAUSE; r.gestures.learned = known(); speed();
  ui.button.setAttribute('aria-pressed', 'true'); note('Starter kameraet');
  try {
    r.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' } });
    if (run !== r) return r.stream.getTracks().forEach((t) => t.stop());
    r.stream.getVideoTracks()[0].onended = () => { if (run === r) stop('Kameraet blev afbrudt.'); };
    ui.video.srcObject = r.stream; ui.box.classList.add('on'); await ui.video.play(); note('Henter håndgenkendelsen');
    const own = await window.__jwhFiles?.();  // testsiden henter filerne et andet sted fra
    const { FilesetResolver, HandLandmarker } = await import(own?.bundle ?? FILES + 'vision_bundle.mjs');
    const make = async (delegate, more) => HandLandmarker.createFromOptions(own?.wasm ?? await FilesetResolver.forVisionTasks(FILES + 'wasm'), { baseOptions: { modelAssetPath: own?.model ?? FILES + 'hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4, ...more });
    const main = await make('GPU').catch(() => make('CPU')), sure = { runningMode: 'IMAGE', minHandDetectionConfidence: .5, minHandPresenceConfidence: .5 };
    const model = new Finder(main, await make('GPU', sure).catch(() => null));  // hjælperen er kun med, når grafikkortet kan følge med
    if (run !== r) return model.close();
    r.model = model; note('Knib og flyt: drej. Tommel op eller ned: zoom. Hurtigt knib, eller pegefinger holdt stille: klik. Vrid knytnæven: roter. Åben hånd: stop. V-tegn: hjem.', 12000); loop(r);
  } catch (err) {
    console.warn('[JARVIS] håndstyring:', err);
    if (run === r) stop(WHY[err.name] ?? 'Håndstyringen kunne ikke starte.');
  }
}

/** Med lavere krav kan den samme hånd blive fundet to gange. Det ville ligne to hænder og starte en zoom, så kun den sikreste beholdes. */
export function unique(list, scores = [], aspect = 4 / 3) {
  const order = list.map((_, i) => i).sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0)), keep = [], d = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  for (const i of order) { const p = list[i], palm = Math.max(d(p[0], p[9]), .03); if (!keep.some((k) => [0, 5, 9, 17].every((n) => d(list[k][n], p[n]) < palm * .5))) keep.push(i); }
  return keep.sort((a, b) => a - b).map((i) => list[i]);
}

/** Finder hænderne. Modellen ser hele billedet i meget lav opløsning, så en lille hånd eller en hånd i skygge falder ud.
    Derfor lysnes en mørk side først. Mangler der stadig en hånd, leder helper i et udsnit ad gangen, forstørret og lysnet, og følger den dér, til main selv ser den. */
export class Finder {
  constructor(main, helper = null) { Object.assign(this, { main, helper, focus: null, lost: null, n: 0, idle: 0, before: 0, papers: {}, gain: null }); }

  look(v, now) {
    const w = v.videoWidth || v.width, h = v.videoHeight || v.height, aspect = w / h; this.n++;
    const r = this.main.detectForVideo(this.even(v, w, h), now), one = unique(this.read(r), r.handedness?.map((k) => k[0]?.score), aspect);
    if (one.length !== this.before) { this.before = one.length; this.idle = 0; }
    if (!this.helper || one.length > 1) { this.focus = null; return { hands: one, aspect }; }
    if (this.focus && (this.focus.miss > 4 || now - this.focus.t > 1500)) { this.lost = this.focus; this.focus = null; }
    // Er der ingen anden hånd, ledes der sjældnere, så den første ikke bliver langsom.
    if (!this.focus && this.n % (this.idle > 24 ? 5 : 2)) return { hands: one, aspect };
    // Først dér, hvor hånden sidst var, og så i siden modsat den hånd, der ses.
    const L = w - h, s = h * .7, sides = one[0]?.[9].x < .5 ? [[L, 0, h], [w - s, h * .3, s], [L / 2, 0, h], [0, 0, h], [0, h * .3, s]] : [[0, 0, h], [0, h * .3, s], [L / 2, 0, h], [L, 0, h], [w - s, h * .3, s]];
    const back = this.lost && now - this.lost.t < 4000 && this.idle % 2 === 0 ? this.lost.box : null, box = this.focus?.box ?? back ?? sides[this.idle % 5]; if (!this.focus) this.idle++;
    const g = this.paper('udsnit', 320, 320), [x, y, side] = box, gain = this.light(v, x, y, side, side);
    g.filter = gain > 1.15 ? `brightness(${gain.toFixed(1)})` : 'none'; g.drawImage(v, x, y, side, side, 0, 0, 320, 320);
    const extra = unique(this.read(this.helper.detect(g.canvas), box, w, h), [], aspect).filter((p) => !one.some((q) => unique([q, p], [1, 0], aspect).length < 2)).slice(0, 2 - one.length);
    if (extra.length) {
      const xs = extra.flatMap((p) => p.map((k) => k.x * w)), ys = extra.flatMap((p) => p.map((k) => k.y * h)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), z = clamp(Math.max(x1 - x0, y1 - y0) * 2, h * .3, h);
      this.focus = { t: now, miss: 0, box: [clamp((x0 + x1 - z) / 2, 0, w - z), clamp((y0 + y1 - z) / 2, 0, h - z), z] };
    } else if (this.focus) this.focus.miss++;
    return { hands: [...one, ...extra], aspect };
  }

  /** Lysner hver side for sig med en blød overgang. Er lyset jævnt og godt, bruges billedet uændret. */
  even(v, w, h) {
    if (!this.gain || this.n % 10 === 0) this.gain = [this.light(v, 0, 0, w * .4, h), this.light(v, w * .6, 0, w * .4, h)];
    const [a, b] = this.gain; if (Math.max(a, b) < 1.25) return v;
    const W = 960, H = Math.round(W * h / w), g = this.paper('jaevn', W, H), k = this.paper('side', W, H);
    g.filter = `brightness(${a.toFixed(1)})`; g.drawImage(v, 0, 0, W, H);
    if (Math.abs(a - b) > .2) {
      k.globalCompositeOperation = 'copy'; k.filter = `brightness(${b.toFixed(1)})`; k.drawImage(v, 0, 0, W, H); k.filter = 'none';
      const m = k.createLinearGradient(W * .42, 0, W * .58, 0); m.addColorStop(0, '#0000'); m.addColorStop(1, '#000'); k.globalCompositeOperation = 'destination-in'; k.fillStyle = m; k.fillRect(0, 0, W, H);
      g.filter = 'none'; g.drawImage(k.canvas, 0, 0);
    }
    return g.canvas;
  }

  /** Hvor meget et område skal lysnes: 1 er slet ikke, 5 er mest. */
  light(v, x, y, w, h) {
    const t = this.paper('lys', 8, 8, true); t.drawImage(v, x, y, w, h, 0, 0, 8, 8); const px = t.getImageData(0, 0, 8, 8).data; let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += px[i] * .3 + px[i + 1] * .59 + px[i + 2] * .11;
    return clamp(115 / Math.max(sum / 64, 1), 1, 5);
  }
  read(r, box = [0, 0, 1], w = 1, h = 1) { return r.landmarks.map((p, i) => { const q = p.map((k) => ({ x: (box[0] + k.x * box[2]) / w, y: (box[1] + k.y * box[2]) / h, z: k.z * box[2] / w })); q.world = r.worldLandmarks?.[i]; return q; }); }
  paper(name, w, h, willReadFrequently = false) { const g = this.papers[name] ??= document.createElement('canvas').getContext('2d', { willReadFrequently }); if (g.canvas.width !== w || g.canvas.height !== h) { g.canvas.width = w; g.canvas.height = h; } return g; }
  close() { this.main.close(); this.helper?.close(); }
}
/** Ét billede: hænder ind, handlinger ud til kloden og panelerne. */
export function feed(r, list, now, aspect) {
  const canvas = globe(), box = canvas?.getBoundingClientRect();
  if (!box) return;
  if (r.mouse?.canvas !== canvas) r.mouse = new Mouse(canvas);
  const g = r.gestures, slept = g.asleep, out = g.update(list, now, box.width, box.height, aspect);
  if (r.lesson) { g.clear(); g.awake(now); r.lesson.frame(list, now, aspect); return draw(g.hands, box, aspect, now, null, r); }
  r.route.send(out, g, r.mouse, box);
  if (r === run && slept !== g.asleep) note(g.asleep ? 'Pause. Løft en åben hånd for at fortsætte.' : 'Klar.', g.asleep ? 0 : 1500);
  // Hvad hver hånd sigter på, findes 8 gange i sekundet, så kloden ikke bliver langsom af det.
  if (now - (r.aimed ?? -1e9) > 120) { r.aimed = now; r.aims = new Map(g.hands.filter((o) => !g.asleep && !o.pinch && o.shape !== 'naeve' && o.shape !== 'tommel' && o.at === now).map((o) => [o.id, target(box.left + o.x, box.top + o.y, box, canvas)])); }
  draw(g.hands, box, aspect, now, r.aims, r);
}

const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
const NAMES = { naeve: 'NÆVE: ROTER', peg: 'PEG: VÆLG', v: 'V: HJEM', aaben: 'ÅBEN: STOP' };

/** Tegner alle 21 punkter på hver hånd oven på kloden, i rigtige proportioner og med sigtet dér, hvor hånden virker. */
function draw(hands, box, aspect, now, aims, r) {
  const rest = r?.gestures.asleep, to = r?.route.toward;
  const c = ui.canvas, g = c.getContext('2d'), k = Math.min(devicePixelRatio || 1, 2), W = Math.round(innerWidth * k), H = Math.round(innerHeight * k);
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.lineCap = g.lineJoin = 'round';
  if (to) { const x = box.left + to.x, y = box.top + to.y; g.strokeStyle = '#5dff9b'; g.lineWidth = 3; g.strokeRect(x - 26, y - 26, 52, 52); }  // det, der zoomes mod
  for (const o of hands) {
    const size = box.height * .75, cx = box.left + o.x, cy = box.top + o.y, at = o.points.map((p) => [cx + (p.x - o.anchor.x) * aspect * size, cy + (p.y - o.anchor.y) * size]);
    const on = o.pinch || o.shape === 'naeve' || o.shape === 'tommel', color = rest ? '#8fa3b0' : on ? '#ffb020' : '#00d4ff', path = () => { g.beginPath(); for (const b of BONES) b.forEach((i, n) => n ? g.lineTo(...at[i]) : g.moveTo(...at[i])); g.stroke(); };
    g.globalAlpha = o.at === now ? 1 : .35; g.strokeStyle = color;
    g.save(); g.globalAlpha *= .22; g.lineWidth = 9; path(); g.restore(); g.lineWidth = 2; path();
    at.forEach(([x, y], i) => { g.beginPath(); g.arc(x, y, i % 4 || !i ? 3 : 5, 0, 7); g.fillStyle = i % 4 || !i ? '#e8f4fa' : color; g.fill(); });
    g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 14, 0, 7); g.globalAlpha *= .6; g.stroke(); g.globalAlpha = o.at === now ? 1 : .35;
    if (o.hold > .12) { g.lineWidth = 5; g.strokeStyle = '#ffb020'; g.beginPath(); g.arc(cx, cy, 22, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * o.hold); g.stroke(); }
    const t = aims?.get(o.id);
    if (t) {  // en orange ramme om det, et klik vil ramme
      const q = t.rect ?? { left: t.x - 20, top: t.y - 20, width: 40, height: 40 }; g.strokeStyle = '#ffb020'; g.lineWidth = 3; g.strokeRect(q.left - 4, q.top - 4, q.width + 8, q.height + 8);
      g.lineWidth = 1.5; g.setLineDash([4, 5]); g.beginPath(); g.moveTo(cx, cy); g.lineTo(t.x, t.y); g.stroke(); g.setLineDash([]);
    }
    if (now - o.hit < 500) { g.globalAlpha = .5; g.fillStyle = '#ffb020'; g.beginPath(); g.arc(cx, cy, 22, 0, 7); g.fill(); g.globalAlpha = 1; }
    const name = r?.lesson ? '' : rest ? 'PAUSE: LØFT ÅBEN HÅND' : o.pinch ? 'KNIB: GRIB' : now - o.hit < 900 ? 'KLIK' : o.shape === 'tommel' ? (o.up ? 'TOMMEL OP: ZOOM IND' : 'TOMMEL NED: ZOOM UD') : NAMES[o.shape];
    if (name) { g.font = '600 12px "JetBrains Mono",monospace'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#0a0e16e6'; const y = Math.min(at[0][1] + 24, innerHeight - 12); g.strokeText(name, at[0][0], y); g.fillStyle = color; g.fillText(name, at[0][0], y); }
  }
  g.globalAlpha = 1;
}

function loop(r) {
  let last = -1, kept = 0, fails = 0;
  const v = ui.video, direct = 'requestVideoFrameCallback' in v;
  // Hvert kamerabillede læses, så snart det er der, og ikke først ved næste skærmbillede.
  const read = () => {
    if (run !== r) return;
    const now = performance.now();
    if (v.readyState >= 2 && v.currentTime !== last && now - (r.at ?? 0) > 20) {
      last = v.currentTime; r.at = now; r.n = (r.n ?? 0) + 1;
      if (r.gestures.asleep && r.n % 3) { if (direct) v.requestVideoFrameCallback(read); return; }  // i pausen ses der kun efter en hånd i hvert tredje billede
      try {
        const { hands: found, aspect } = r.model.look(v, now), hands = found.map((h) => { const p = h.map((q) => ({ x: 1 - q.x, y: q.y, z: q.z })); p.world = h.world; return p; });
        feed(r, hands, now, aspect); window.__jwhSeen?.(hands);
        // Kernen lukker kloden, når musen har været stille længe. Hænder i brug tæller også som brug.
        if (found.length && !r.gestures.asleep && now - kept > 10000 && window.parent !== window) { kept = now; try { window.parent.dispatchEvent(new window.parent.PointerEvent('pointermove', { pointerType: 'mouse', clientX: window.parent.innerWidth / 2, clientY: window.parent.innerHeight / 2 })); } catch { /* fremmed ramme */ } }
        fails = 0;
      } catch (err) { if (++fails > 20) { console.warn('[JARVIS] håndstyring:', err); return stop('Håndgenkendelsen gik i stå.'); } }
    }
    if (direct && run === r) v.requestVideoFrameCallback(read);
  };
  const step = () => {
    if (run !== r) return;
    if (!shown()) return stop();
    if (!direct) read();
    if (run === r && r.mouse) for (const e of r.gestures.tick(performance.now())) r.mouse.send(e);
    requestAnimationFrame(step);
  };
  if (direct) read();
  step();
}

function mount() {
  const css = document.createElement('style');
  css.textContent = `#jwh{position:fixed;inset:0;z-index:901;pointer-events:none;font:400 13px/1.45 Inter,system-ui,sans-serif;color:#e8f4fa}#jwh [hidden]{display:none}
#jwh button{pointer-events:auto;min-height:36px;padding:0 14px;cursor:pointer;color:#00d4ff;background:#0a0e16cc;border:1px solid #00d4ff80;border-radius:8px;font:600 11px JetBrains Mono,monospace;letter-spacing:.12em}#jwh>button{position:absolute;top:32px;left:520px}
#jwh .under{display:none;position:absolute;right:16px;bottom:76px;gap:8px}#jwh.on .under{display:flex}#jwh .under label{pointer-events:auto;display:flex;align-items:center;gap:8px;padding:0 12px;min-height:36px;color:#00d4ff;background:#0a0e16cc;border:1px solid #00d4ff80;border-radius:8px;font:600 11px JetBrains Mono,monospace}#jwh .under input{width:90px;accent-color:#00d4ff}
#jwh .laer{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,100vw - 32px);box-sizing:border-box;padding:22px 26px;text-align:center;background:#0a0e16f2;border:1px solid #00d4ff80;border-radius:12px;font-size:16px}#jwh .laer span{display:block}#jwh .laer .ikon{font-size:84px;line-height:1.15}#jwh .laer b{display:block;font-size:22px;color:#00d4ff}#jwh .laer .status{margin:14px 0 8px;color:#ffb020;font-weight:600}#jwh .laer .spor{height:8px;border-radius:4px;background:#ffffff1f;overflow:hidden;margin-bottom:16px}#jwh .laer .spor i{display:block;height:100%;width:0;background:#00d4ff}
#jwh button:hover,#jwh button[aria-pressed=true]{background:#00d4ff29}#jwh button:focus-visible{outline:2px solid #00d4ff;outline-offset:2px}
#jwh p{position:absolute;top:80px;left:50%;transform:translateX(-50%);margin:0;padding:9px 14px;max-width:min(520px,100vw - 24px);background:#0a0e16e6;border:1px solid #78b4d22e;border-radius:8px}
#jwh video{display:none;position:absolute;right:16px;bottom:120px;width:160px;border:1px solid #00d4ff80;border-radius:8px;transform:scaleX(-1);opacity:.85}#jwh.on video{display:block}
#jwh canvas{position:absolute;inset:0;width:100%;height:100%}
@media (width<=820px){#jwh button{min-height:44px}#jwh>button{top:auto;left:auto;right:10px;bottom:204px}#jwh .under{left:10px;right:10px;bottom:400px;flex-wrap:wrap;justify-content:flex-end}#jwh .under label{min-height:44px}#jwh video{width:110px;bottom:312px;right:10px}}`;
  const box = document.createElement('div'); box.id = 'jwh';
  box.innerHTML = '<canvas aria-hidden="true"></canvas><button type="button" aria-pressed="false" title="Styr kloden med hænderne foran kameraet">HÅND</button><p role="status" hidden></p><video muted playsinline aria-label="Kamerabillede, vises kun her"></video><div class="under"><label title="Hvor meget kloden flytter sig i forhold til hånden">FØLSOMHED <input type="range" min="20" max="100" step="5"><output></output></label><button type="button" class="start">LÆR MINE HÆNDER</button><button type="button" class="glem" hidden>GLEM</button></div><div class="laer" role="dialog" aria-label="Lær mine hænder" hidden><span class="ikon" aria-hidden="true"></span><b></b><span class="tekst"></span><span class="status" role="status"></span><div class="spor"><i></i></div><button type="button" class="nej">Afbryd</button></div>';
  document.head.append(css); document.body.append(box);
  ui = { box, button: box.querySelector('button'), note: box.querySelector('p'), video: box.querySelector('video'), canvas: box.querySelector('canvas'), lesson: box.querySelector('.laer'), icon: box.querySelector('.ikon'), title: box.querySelector('.laer b'), text: box.querySelector('.tekst'), state: box.querySelector('.status'), bar: box.querySelector('.spor i'), forget: box.querySelector('.glem') };
  const fin = box.querySelector('.under input'), tell = (s) => { fin.value = Math.round(s * 100); box.querySelector('.under output').textContent = `${Math.round(s * 100)} %`; };
  tell(speed()); fin.oninput = () => tell(speed(fin.value / 100));
  ui.forget.hidden = !known(); box.querySelector('.start').onclick = startLesson; box.querySelector('.nej').onclick = () => endLesson('Indlæringen blev afbrudt. Intet er ændret.');
  ui.forget.onclick = () => { known(null); ui.forget.hidden = true; if (run) run.gestures.learned = null; note('Det lærte er glemt. Nu bruges standard igen.', 5000); };
  ui.button.onclick = () => run ? stop() : void start();
  // Knappen står lige efter JARVIS-knappen, som skifter bredde med sin tekst.
  // I rent billede står den lige før "Alle lag".
  const place = () => {
    const j = document.querySelector('#jwc .jb'), top = document.querySelector('#jwc .brand')?.getBoundingClientRect(), st = ui.button.style;
    st.left = top ? 'auto' : j && innerWidth > 820 ? `${j.getBoundingClientRect().right + 8}px` : '';
    st.right = top ? `${innerWidth - top.left + 10}px` : ''; st.top = top ? `${top.top}px` : ''; st.bottom = top ? 'auto' : ''; st.minHeight = top ? `${top.height}px` : '';
  };
  place(); setInterval(place, 1000); addEventListener('resize', place);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }); addEventListener('pagehide', () => stop());
  addEventListener('jwc-hands-off', () => stop());
}
mount();
