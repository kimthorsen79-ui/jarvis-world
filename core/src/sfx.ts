/** Egne lydeffekter, lavet i realtid med syntese. Ingen lydklip. */
import { context } from './audio';
import { get } from './store';
let out: GainNode | null = null, verb: ConvolverNode, noise: AudioBuffer;
function bus() {
  const c = context(); if (!c) return null;
  if (!out) { out = c.createGain(); const lim = c.createDynamicsCompressor(); out.connect(lim).connect(c.destination); noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ir = c.createBuffer(2, c.sampleRate * 3.2, c.sampleRate); for (let k = 0; k < 2; k++) { const x = ir.getChannelData(k); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / x.length) ** 3.2; } verb = c.createConvolver(); verb.buffer = ir; const w = c.createGain(); w.gain.value = .5; verb.connect(w).connect(out); }
  out.gain.value = get().night ? .16 : .42; return c;
}
const on = () => get().sfx && get().awake && get().kind !== 'tv';
function hiss(t: number, dur: number, f0: number, f1: number, peak: number, q = .8, type: BiquadFilterType = 'bandpass', at = .3) { const c = bus()!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * at); g.gain.exponentialRampToValueAtTime(.0001, t + dur); s.connect(f).connect(g); g.connect(out!); g.connect(verb); s.start(t, Math.random()); s.stop(t + dur + .05); }
function tone(t: number, dur: number, f0: number, f1: number, peak: number, type: OscillatorType = 'sine', at = .05) { const c = bus()!, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + dur * at + .004); g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(out!); g.connect(verb); o.start(t); o.stop(t + dur + .05); }
/** Elektrisk knitren: korte, uregelmæssige udladninger. */
export function crackle(k = 1) { if (!on()) return; const c = bus(); if (!c) return; let t = c.currentTime; for (let i = 0; i < 4 + k * 7; i++) { hiss(t, .02 + Math.random() * .03, 5200, 2400, .10 * k * Math.random() + .015, 1.6, 'bandpass', .05); t += .012 + Math.random() * .05; } }
/** Fjern torden med dyb rumklang. */
export function thunder(k = 1) { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime + .12; hiss(t, 3.4, 190, 45, .55 * k, .5, 'lowpass', .06); hiss(t + .5, 2.8, 120, 38, .4 * k, .6, 'lowpass', .2); tone(t, 2.6, 58, 31, .28 * k); }
export function transform() { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime; hiss(t, 1.5, 320, 3800, .07, 1.4, 'bandpass', .55); tone(t, 1.5, 82, 164, .05, 'triangle', .5); }
export function portal() { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime; hiss(t, 3.2, 140, 5200, .16, .9, 'bandpass', .7); tone(t, 3.2, 44, 132, .20, 'sine', .6); tone(t, 3.2, 66, 264, .05, 'sawtooth', .75); }
export function activate() { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime; [110, 164.8, 220, 329.6].forEach((f, i) => tone(t + i * .22, 3.6 - i * .2, f, f * 1.003, .075, 'sine', .3)); thunder(1); crackle(1); }
export function success() { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime; [659.3, 987.8, 1318.5].forEach((f, i) => tone(t + i * .085, 1.1, f, f, .035)); }
export function alert() { if (!on()) return; const c = bus(); if (!c) return; const t = c.currentTime; [0, .34].forEach((d) => tone(t + d, .28, 196, 185, .12, 'triangle')); }
