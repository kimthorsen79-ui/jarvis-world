import { LAND } from './land';
/** Partikelformer. Hver form er n punkter (x, y, z, guld + 2*lys) i hovedets mål, centreret om (0, 1, 0). */
export type Shape = 'ansigt' | 'klode' | 'hus' | 'fly' | 'kalender' | 'boelge' | 'net' | 'emblem' | 'hammer' | 'lyn' | 'sky';
export type Node = { name: string; ok: boolean; x: number; y: number; z: number };
const R = Math.random, PI2 = Math.PI * 2; let bits: Uint8Array | null = null;
export function land(lat: number, lon: number) { bits ??= Uint8Array.from(atob(LAND), (c) => c.charCodeAt(0)); const x = Math.floor((((lon + 180) % 360 + 360) % 360) / 360 * 480) % 480, y = Math.min(239, Math.floor((90 - lat) / 180 * 240)), i = y * 480 + x; return (bits[i >> 3] >> (7 - (i & 7))) & 1; }
export const sphere = (lat: number, lon: number, r: number): [number, number, number] => { const a = lat * Math.PI / 180, o = lon * Math.PI / 180; return [Math.cos(a) * Math.sin(o) * r, Math.sin(a) * r + 1, Math.cos(a) * Math.cos(o) * r]; };
type P = [number, number, number, number, number]; // x y z guld lys
/** Hammeren: et eget geometrisk tegn. Hovedet er kløvet af et lyn, skaftet peger opad som på vikingetidens vedhæng. */
export const HAMMER = {
  head: [[-7.6, -1.2], [-6.2, -4.9], [-1.5, -6.3], [0, -7.5], [1.5, -6.3], [6.2, -4.9], [7.6, -1.2], [5.7, .9], [1.7, .9], [1.7, 1.7], [-1.7, 1.7], [-1.7, .9], [-5.7, .9]] as [number, number][],
  shaft: [[-.95, 1.7], [-.95, 7.2], [-1.7, 8.1], [0, 10], [1.7, 8.1], [.95, 7.2], [.95, 1.7]] as [number, number][],
  bolt: [[1.35, .9], [-1.05, -2.6], [.45, -2.75], [-.9, -6.6], [1.5, -1.9], [.05, -1.75]] as [number, number][],
};
const inside = (x: number, y: number, p: [number, number][]) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const edge = (p: [number, number][], open = false): [number, number] => { const n = p.length - (open ? 1 : 0), ls: number[] = []; let s = 0; for (let i = 0; i < n; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); ls.push(s); } const t = R() * s, i = ls.findIndex((l) => l >= t), a = p[i], b = p[(i + 1) % p.length], f = (ls[i] - t) / Math.hypot(b[0] - a[0], b[1] - a[1]); return [b[0] + (a[0] - b[0]) * f, b[1] + (a[1] - b[1]) * f]; };
const seg = (a: number[], b: number[], j = .05): [number, number, number] => { const t = R(); return [a[0] + (b[0] - a[0]) * t + (R() - .5) * j, a[1] + (b[1] - a[1]) * t + (R() - .5) * j, a[2] + (b[2] - a[2]) * t + (R() - .5) * j]; };

function hammer(ring: boolean): P {
  const r = R();
  if (ring && r < .30) { const a = R() * PI2, k = R() < .55 ? 12.6 : R() < .6 ? 13.3 : 11.9; if (k === 11.9 && Math.floor(a / PI2 * 72) % 2) return hammer(ring); return [Math.cos(a) * k, Math.sin(a) * k + 1.2, (R() - .5) * .5, 1, 1]; }
  const z = (R() - .5) * 2.4;
  if (r < .56) { const [x, y] = edge(R() < .72 ? HAMMER.head : HAMMER.shaft); return [x, y + 1.2, R() < .5 ? z : Math.sign(z) * 1.2, R() < .8 ? 1 : 0, 1]; }
  if (r < .74) { const [x, y] = edge(HAMMER.bolt); return [x, y + 1.2, 1.35 * (R() < .8 ? 1 : -1), 0, 2]; }
  for (let k = 0; k < 30; k++) { const x = (R() - .5) * 15.4, y = -7.6 + R() * 17.8; if (inside(x, y, HAMMER.bolt)) return [x, y + 1.2, 1.3, 0, 2]; if (inside(x, y, HAMMER.head) || inside(x, y, HAMMER.shaft)) return [x, y + 1.2, Math.sign(z) * 1.2, R() < .35 ? 1 : 0, 0]; }
  return [0, 1.2, 0, 1, 1];
}
const HOUSE = (() => { const L: [number[], number[], number][] = [], q = (a: number[], b: number[], g = 0) => L.push([a, b, g]), X = 8.5, Z = 5.6, box = (y0: number, y1: number, g: number) => { for (const y of [y0, y1]) { q([-X, y, Z], [X, y, Z], g); q([-X, y, -Z], [X, y, -Z], g); q([-X, y, -Z], [-X, y, Z], g); q([X, y, -Z], [X, y, Z], g); } for (const x of [-X, X]) for (const z of [-Z, Z]) q([x, y0, z], [x, y1, z], g); };
  box(-8.6, -5.6, 0); box(-5.4, -.9, 0); box(-.7, 3.4, 0); for (const x of [-X - .7, X + .7]) { q([x, 3.2, Z + .8], [x, 9.4, 0], 1); q([x, 3.2, -Z - .8], [x, 9.4, 0], 1); } q([-X - .7, 9.4, 0], [X + .7, 9.4, 0], 1); q([-X - .7, 3.2, Z + .8], [X + .7, 3.2, Z + .8], 1); q([-X - .7, 3.2, -Z - .8], [X + .7, 3.2, -Z - .8], 1);
  const win = (x: number, y: number, w: number, h: number) => { q([x, y, Z], [x + w, y, Z], 1); q([x, y + h, Z], [x + w, y + h, Z], 1); q([x, y, Z], [x, y + h, Z], 1); q([x + w, y, Z], [x + w, y + h, Z], 1); }; win(-7, -3.9, 2.4, 2); win(-3.6, -3.9, 2.4, 2); win(3.8, -3.9, 3.2, 2); win(.4, -5.4, 1.8, 3.6); win(-7, .5, 2.2, 1.9); win(-3.4, .5, 2.2, 1.9); win(.9, .5, 2.2, 1.9); win(5, .5, 2.2, 1.9); q([5, 7, -1.6], [5, 10.6, -1.6], 0); q([6.2, 7, -1.6], [6.2, 10.6, -1.6], 0); q([5, 10.6, -1.6], [6.2, 10.6, -1.6], 0); return L; })();
const lens = HOUSE.map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])), all = lens.reduce((a, b) => a + b, 0);
function house(): P { if (R() < .16) { const s = R() < .5 ? 1 : -1, x = (R() - .5) * 18, t = Math.floor(R() * 15) / 15; return [x, 3.2 + 6.2 * t, s * 6.4 * (1 - t), 1, 0]; } let t = R() * all, i = 0; while (t > lens[i] && i < lens.length - 1) t -= lens[i++]; const [a, b, g] = HOUSE[i]; return [...seg(a, b, .08), g, 1]; }
function plane(): P { // næsen mod +x
  const r = R();
  if (r < .44) { const x = -10.5 + R() * 21, a = R() * PI2, k = x > 7 ? Math.sqrt(Math.max(0, 1 - ((x - 7) / 3.6) ** 2)) : x < -4 ? Math.max(.12, 1 - ((-4 - x) / 6.8) ** 1.4) : 1, y = Math.cos(a) * 1.45 * k + (x < -4 ? (-4 - x) * .10 : 0), w = Math.abs(y - .35) < .22 && x > -6 && x < 7 && Math.floor(x * 2.2) % 2 === 0; return [x, y + 1, Math.sin(a) * 1.45 * k, w ? 1 : 0, w ? 2 : 0]; }
  if (r < .80) { const s = R() < .5 ? 1 : -1, t = R(), c0 = 2.6 - t * 5.4, c1 = -1.9 - t * 3.6, u = R() < .3 ? (R() < .5 ? 0 : 1) : R(); return [c0 + (c1 - c0) * u, .55 + t * 1.15 + (t > .96 ? R() * 1.2 : 0), s * (1.2 + t * 11.2), t > .955 || R() < .06 ? 1 : 0, t > .955 ? 2 : u === 0 || u === 1 ? 1 : 0]; }
  if (r < .88) { const s = R() < .5 ? 1 : -1, a = R() * PI2; return [.4 + R() * 2.6, -.55 + Math.cos(a) * .62, s * 4.3 + Math.sin(a) * .62, 0, 1]; }
  if (r < .94) { const t = R(); return [-7.4 - t * 2.6 - R() * (2.4 - t * 1.1), 2.2 + t * 4.2, (R() - .5) * .2, 1, 1]; }
  const s = R() < .5 ? 1 : -1, t = R(); return [-8.2 - t * 1.6 - R() * 1.5, 2.1 + t * .3, s * t * 4.2, 0, 1];
}
function globe(): P {
  const r = R(); if (r < .004) return [...sphere(55.1 + (R() - .5) * 1.6, 14.7 + (R() - .5) * 2.4, 10.9 + R() * .7), 1, 2] as unknown as P;
  if (r < .13) { const g = R() < .5, a = (R() - .5) * 180, o = R() * 360; return [...sphere(g ? Math.round(a / 30) * 30 : a, g ? o : Math.round(o / 30) * 30, 10.45), 0, 0] as unknown as P; }
  if (r < .17) { const a = R() * PI2; return [Math.cos(a) * 14.6, 1 + Math.sin(a) * 2.2, Math.sin(a) * 14.4, 1, 1]; }
  for (let k = 0; k < 40; k++) { const la = Math.asin(R() * 2 - 1) * 180 / Math.PI, lo = R() * 360 - 180; if (land(la, lo)) { const coast = !(land(la + 1.4, lo) && land(la - 1.4, lo) && land(la, lo + 1.8) && land(la, lo - 1.8)); if (!coast && R() < .35) continue; return [...sphere(la, lo, 10.7), coast && R() < .5 ? 1 : 0, coast ? 1 : 0] as unknown as P; } } return [0, 11, 0, 0, 0];
}
function calendar(): P { const d = new Date(), first = (new Date(d.getFullYear(), d.getMonth(), 1).getDay() + 6) % 7, n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), day = 1 + Math.floor(R() * n), today = R() < .03, k = first + (today ? d.getDate() : day) - 1, col = k % 7, row = Math.floor(k / 7), past = !today && day < d.getDate(), cx = (col - 3) * 2.75, cy = 7 - row * 2.7;
  if (R() < .08) return [(R() - .5) * 19.4, 9.6 + (R() < .5 ? .5 : 0), .2, 1, 1]; const e = R() < .74, [x, y] = e ? edge([[-1.12, -1.08], [1.12, -1.08], [1.12, 1.08], [-1.12, 1.08]]) : [(R() - .5) * 2.1, (R() - .5) * 2]; return [cx + x, cy + y, today ? 1.1 + R() * .3 : (R() - .5) * .25, today || (k % 7 > 4 && !past) ? 1 : 0, today ? 2 : past ? 0 : 1]; }
/** Lydbølgen: koncentriske ringe, som shaderen løfter efter det rigtige lydspektrum. */
function wave(): P { const k = Math.floor(Math.sqrt(R()) * 30), a = R() * PI2, r = 1.2 + k * .42; return [Math.cos(a) * r, 0, Math.sin(a) * r, k % 6 === 5 ? 1 : 0, k > 24 ? 1 : 0]; }
const BOLT: [number, number][] = [[2.6, 12.5], [-5.2, -.6], [-.4, -.2], [-3.1, -11], [5.6, 3], [.8, 2.6], [5, 12.5]];
function bolt(): P { const z = (R() - .5) * 1.8; if (R() < .6) { const [x, y] = edge(BOLT); return [x, y + .6, z, R() < .25 ? 1 : 0, 2]; } for (let k = 0; k < 30; k++) { const x = (R() - .5) * 12, y = (R() - .5) * 24; if (inside(x, y, BOLT)) return [x, y + .6, Math.sign(z) * .9, 0, 0]; } return [0, 0, 0, 0, 0]; }
const PUFF = [[-5.6, .4, 3.6], [-1.4, 2.6, 4.8], [3.8, 1.8, 4.2], [7, -.2, 2.7], [0, -.8, 3.6], [-3, -1, 3.2], [4, -1, 3]];
function cloud(): P { if (R() < .24) { const c = Math.floor(R() * 13), t = R(); return [-7 + c * 1.18, -4.6 - ((c * 37) % 10) * .35 - t * 2.6, (c % 3 - 1) * 1.6, 0, 1]; } for (let k = 0; k < 12; k++) { const [x, y, r] = PUFF[Math.floor(R() * 7)], a = R() * PI2, u = R() * 2 - 1, q = Math.sqrt(1 - u * u), p = [x + Math.cos(a) * q * r, y + u * r, Math.sin(a) * q * r * .7]; if (p[1] < -3.4 || PUFF.some(([X, Y, S]) => ((p[0] - X) ** 2 + (p[1] - Y) ** 2 + (p[2] / .7) ** 2) < (S * .97) ** 2)) continue; return [p[0], p[1] + 1.4, p[2], u > .75 && R() < .4 ? 1 : 0, u > .5 ? 1 : 0]; } return [0, 0, 0, 0, 0]; }
/** Placerer systemets rigtige forbindelser i rummet om en midte. */
export function nodes(list: { name: string; ok: boolean }[]): Node[] { return list.map((l, i) => { if (!i) return { ...l, x: 0, y: 1, z: 0 }; const n = list.length - 1, y = 1 - (i - .5) / n * 2, a = i * 2.399963, q = Math.sqrt(1 - y * y); return { ...l, x: Math.cos(a) * q * 12.5, y: 1 + y * 9.8, z: Math.sin(a) * q * 9 }; }); }
function net(ns: Node[]): P { if (ns.length < 3) return bolt(); const i = Math.floor(R() * ns.length), a = ns[i], r = R(), b = ns[0]; if (r < .36 || !a.ok && i) { const u = R() * 2 - 1, t = R() * PI2, q = Math.sqrt(1 - u * u), k = (i ? .75 : 2.1) * (R() < .7 ? 1 : R()); return [a.x + Math.cos(t) * q * k, a.y + u * k, a.z + Math.sin(t) * q * k, i ? 0 : 1, !a.ok ? 0 : 2]; }
  if (r < .86) { const t = R(), w = Math.sin(t * Math.PI) * 1.4; return [a.x + (b.x - a.x) * t + Math.sin(i * 4.1 + t * 5) * w * .5 + (R() - .5) * .12, a.y + (b.y - a.y) * t + Math.cos(i * 2.7 + t * 4) * w * .5, a.z + (b.z - a.z) * t + (R() - .5) * .12, i % 4 === 1 ? 1 : 0, 1]; }
  const c = ns[1 + (i * 3 + 2) % (ns.length - 1)]; if (!c.ok) return net(ns); return [...seg([a.x, a.y, a.z], [c.x, c.y, c.z], .1), 0, 0]; }

export function make(kind: Shape, n: number, size: number, face: Float32Array, ns: Node[]): Float32Array {
  const o = new Float32Array(size * 4), f: (() => P) | null = kind === 'ansigt' ? null : { klode: globe, hus: house, fly: plane, kalender: calendar, boelge: wave, net: () => net(ns), emblem: () => hammer(true), hammer: () => hammer(false), lyn: bolt, sky: cloud }[kind];
  for (let i = 0; i < n; i++) { if (!f) { const k = (i % (face.length / 4)) * 4, j = i >= face.length / 4 ? .16 : 0; o[i * 4] = face[k] + (R() - .5) * j; o[i * 4 + 1] = face[k + 1] + (R() - .5) * j; o[i * 4 + 2] = face[k + 2] + (R() - .5) * j; o[i * 4 + 3] = face[k + 3] + 2; } else { const [x, y, z, g, b] = f(); o[i * 4] = x; o[i * 4 + 1] = y; o[i * 4 + 2] = z; o[i * 4 + 3] = g + b * 2; } }
  return o;
}
