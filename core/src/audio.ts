/** Mikrofon, aktiveringsord og Jarvis' stemme. Kernens bevægelser styres af de rigtige lydsignaler herfra. */
const RATE = 16000;
const WORKLET = `registerProcessor('jarvis-mic', class extends AudioWorkletProcessor {
  constructor(){ super(); this.k = sampleRate / ${RATE}; this.p = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(1280); this.i = 0; }
  process(inp){ const c = inp[0][0]; if (!c) return true;
    for (let j = 0; j < c.length; j++) { this.sum += c[j]; this.n++; this.p++;
      if (this.p >= this.k) { this.p -= this.k; const v = Math.max(-1, Math.min(1, this.sum / this.n)); this.sum = 0; this.n = 0; this.out[this.i++] = v * 32767;
        if (this.i === 1280) { this.port.postMessage(this.out.slice()); this.i = 0; } } }
    return true; } });`;
export const wsUrl = (p: string) => { const u = new URL('api/' + p, location.href); u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:'; return u; };

let ctx: AudioContext, micA: AnalyserNode | null = null, voiceA: AnalyserNode, el: HTMLAudioElement;
let stream: MediaStream | null = null, node: AudioWorkletNode | null = null, wake: WebSocket | null = null, wantMic = false, onWake: () => void = () => {}, onLost: (why: string) => void = () => {};
let rec: { chunks: Int16Array[]; spoke: number; quiet: number; t: number; max: number; wait: number; done: (b: Blob | null) => void } | null = null;
let floor = 0.006, pre: Int16Array[] = [];
export const wave = new Float32Array(256), bands = new Uint8Array(64);
const time = new Float32Array(1024), freq = new Uint8Array(512);
/** Hvor hurtigt han taler. 1 er stemmens eget tempo; tonehøjden ændres ikke. */
let tempo = 1;
export function pace(k: number) { tempo = k; if (el) { el.preservesPitch = true; el.defaultPlaybackRate = el.playbackRate = k; } }
let speaking = false, finish: (() => void) | null = null;

export const context = () => ctx as AudioContext | undefined;
export async function unlock() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    voiceA = ctx.createAnalyser(); voiceA.fftSize = 1024; voiceA.smoothingTimeConstant = .6;
    el = new Audio(); el.preload = 'auto'; pace(tempo);
    ctx.createMediaElementSource(el).connect(voiceA); voiceA.connect(ctx.destination);
    el.onended = el.onerror = () => finish?.();
  }
  await ctx.resume();
}

/** Ægte lydstyrke 0-1 fra den, der taler lige nu. Fylder også bølgeform og spektrum. */
export function level(): number {
  const a = speaking ? voiceA : micA;
  if (!a) { for (let i = 0; i < 256; i++) wave[i] *= .9; for (let i = 0; i < 64; i++) bands[i] *= .9; return 0; }
  a.getFloatTimeDomainData(time); a.getByteFrequencyData(freq);
  let e = 0; for (const v of time) e += v * v;
  for (let i = 0; i < 256; i++) wave[i] += (time[i * 4] - wave[i]) * .55;
  for (let i = 0; i < 64; i++) bands[i] = freq[1 + Math.floor((i / 64) ** 1.5 * 230)];
  return Math.min(1, Math.sqrt(e / time.length) * (speaking ? 4.2 : 7));
}

export type Vis = { open: number; wide: number; round: number; shut: number; sib: number };
const none: Vis = { open: 0, wide: 0, round: 0, shut: 0, sib: 0 }; let peak = .05;
/** Mundstilling ud fra formanterne i den lyd, der afspilles lige nu. F1 åbner kæben, F2 trækker eller runder læberne, hvislelyde viser tænder. */
export function visemes(): Vis {
  if (!speaking || !ctx) return none; const hz = ctx.sampleRate / voiceA.fftSize, sum = (a: number, b: number) => { let t = 0, n = 0; for (let i = Math.round(a / hz); i <= Math.round(b / hz) && i < freq.length; i++) { t += (freq[i] / 255) ** 2; n++; } return t / (n || 1); };
  let e = 0; for (const v of time) e += v * v; e = Math.sqrt(e / time.length); peak = Math.max(.03, peak * .9985, e); const amp = Math.min(1, e / peak * 1.35); if (amp < .05) return { ...none, shut: .6 };
  const lo = sum(220, 480), f1 = sum(520, 1050), f2 = sum(1500, 2700), mid = sum(900, 1400), sb = sum(4600, 8500), all = lo + f1 + mid + f2 + 1e-4;
  const sib = Math.min(1, Math.max(0, sb / (lo + f1 + sb + 1e-4) * 3 - .55)) * amp, open = Math.min(1, (f1 * 1.5 + mid * .5) / all * 1.7) * amp * (1 - sib * .7), wide = Math.min(1, Math.max(0, f2 / all * 7 - .30)) * amp, round = Math.min(1, Math.max(0, (lo + mid * .3) / all * 2.1 - .75 - wide)) * amp;
  return { open, wide, round, sib, shut: Math.max(0, .35 - amp) * 1.8 };
}

export async function micOn(wakeCb: () => void, lost: (why: string) => void): Promise<void> {
  onWake = wakeCb; onLost = lost; wantMic = true;
  if (stream) return;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Mikrofonen kræver, at Home Assistant er åbnet med https, fx via Nabu Casa.');
  let got: MediaStream;
  try { got = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { throw new Error((e as Error).name === 'NotFoundError' ? 'Jeg kan ikke finde en mikrofon.' : 'Browseren gav ikke adgang til mikrofonen. Tillad den ved adresselinjen.'); }
  if (!wantMic) { got.getTracks().forEach((t) => t.stop()); return; }
  stream = got;
  const src = ctx.createMediaStreamSource(stream); micA = ctx.createAnalyser(); micA.fftSize = 1024; src.connect(micA);
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  await ctx.audioWorklet.addModule(url).catch(() => {}); URL.revokeObjectURL(url);
  node = new AudioWorkletNode(ctx, 'jarvis-mic'); src.connect(node); node.port.onmessage = (e) => chunk(e.data);
  stream.getTracks()[0].onended = () => { micOff(); onLost('Mikrofonen blev afbrudt.'); };
  listen();
}
export function micOff() {
  wantMic = false; stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); node?.disconnect(); wake?.close(); stream = null; node = null; micA = null; wake = null; pre = [];
  const r = rec; rec = null; r?.done(null);
}
export const micLive = () => !!stream;

function listen(delay = 1000) {
  if (!wantMic || !stream) return;
  const w = wake = new WebSocket(wsUrl('wake')); w.binaryType = 'arraybuffer';
  w.onmessage = (e) => { if (JSON.parse(e.data).type === 'wake') onWake(); };
  w.onopen = () => { delay = 1000; };
  w.onclose = () => { if (wake === w) setTimeout(() => listen(Math.min(delay * 2, 20000)), delay); };
}
function chunk(c: Int16Array) {
  if (wake?.readyState === 1 && wake.bufferedAmount < 64000) wake.send(c.buffer as ArrayBuffer);
  let e = 0; for (const v of c) e += (v / 32768) ** 2; e = Math.sqrt(e / c.length);
  if (!rec) { if (!speaking) floor += (Math.min(e, .03) - floor) * .04; pre.push(c); if (pre.length > 4) pre.shift(); return; }
  const r = rec, dt = c.length / RATE, loud = e > Math.max(.011, floor * 2.6);
  r.chunks.push(c); r.t += dt;
  if (loud) { r.spoke += dt; r.quiet = 0; } else r.quiet += dt;
  const talked = r.spoke > .22;
  if ((talked && r.quiet > .95) || r.t > r.max || (!talked && r.t > r.wait)) { rec = null; r.done(talked ? wav(r.chunks) : null); }
}
/** Optager én sætning og stopper selv ved stilhed. null = ingen talte. */
export function record(wait = 6): Promise<Blob | null> {
  cancelRecord();
  return new Promise((done) => { rec = { chunks: wait > 6 ? [] : [...pre], spoke: 0, quiet: 0, t: 0, max: 14, wait, done }; });
}
export function cancelRecord() { const r = rec; rec = null; r?.done(null); }
function wav(parts: Int16Array[]): Blob {
  const n = parts.reduce((a, p) => a + p.length, 0), h = new DataView(new ArrayBuffer(44)), w = (o: number, t: string) => [...t].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); h.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, RATE, true); h.setUint32(28, RATE * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, n * 2, true);
  return new Blob([h.buffer as ArrayBuffer, ...parts.map((p) => p.buffer as ArrayBuffer)], { type: 'audio/wav' });
}

/** Afspiller og venter, til han er færdig eller bliver afbrudt. */
export function play(url: string): Promise<void> {
  hush();
  return new Promise((res) => {
    let over = false;
    const guard = setTimeout(() => finish?.(), 180000);
    const mine = finish = () => { if (over) return; over = true; clearTimeout(guard); if (finish === mine) { finish = null; speaking = false; } res(); };
    speaking = true; el.src = url; el.play().catch(() => mine());
  });
}
export function hush() { if (!el) return; const f = finish; finish = null; speaking = false; el.pause(); f?.(); }
export function chime(up = true) {
  if (!ctx) return;
  const t = ctx.currentTime;
  (up ? [660, 990] : [780, 520]).forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .07); g.gain.linearRampToValueAtTime(.05, t + i * .07 + .012); g.gain.exponentialRampToValueAtTime(.0004, t + i * .07 + .28); o.connect(g).connect(ctx.destination); o.start(t + i * .07); o.stop(t + i * .07 + .3); });
}
