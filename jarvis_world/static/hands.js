/* Håndstyring af kloden med kameraet.
   Knib med én hånd og flyt den: drej og flyt. Knib med begge hænder og træk dem fra hinanden eller sammen: zoom.
   Billedet behandles i browseren og sendes ingen steder. Kameraet starter kun ved et tryk på knappen på denne skærm. */
const FILES = new URL('./hands/', import.meta.url).href;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Fra håndpunkter til handlinger. Kender hverken kamera eller klode, så den kan testes alene. */
export class Gestures {
  constructor() { this.hands = []; this.drag = null; this.span = 0; this.wait = false; this.seen = 0; }

  /** list: hænder med 21 punkter (0-1, allerede spejlvendt). Returnerer handlinger i rækkefølge. */
  update(list, now, w, h, aspect = 4 / 3) {
    const out = [], dist = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y), left = [...this.hands];
    this.hands = list.slice(0, 2).map((p) => {
      // Rækkefølgen af hænder kan skifte mellem to billeder, så hver hånd parres med den nærmeste fra før.
      let old = null, best = .3;
      for (const o of left) { const d = dist(o.wrist, p[0]); if (d < best) { best = d; old = o; } }
      if (old) left.splice(left.indexOf(old), 1);
      const palm = Math.max(dist(p[0], p[9]), dist(p[5], p[17]) * 1.4, .01), gap = dist(p[4], p[8]) / palm;
      const x = clamp(w * (.5 + ((p[4].x + p[8].x) / 2 - .5) * 1.5), 0, w - 1), y = clamp(h * (.5 + ((p[4].y + p[8].y) / 2 - .5) * 1.5), 0, h - 1);
      // Rolig, når hånden er næsten stille, og hurtig, når den bevæger sig.
      const k = old ? clamp(.22 + Math.hypot(x - old.x, y - old.y) / 160, .22, .85) : 1;
      return { wrist: p[0], x: old ? old.x + (x - old.x) * k : x, y: old ? old.y + (y - old.y) * k : y, pinch: old?.pinch ? gap < .5 : gap < .3 };
    });
    // En hånd, der forsvinder i et kort øjeblik, må ikke slippe grebet.
    if (this.hands.length) this.seen = now;
    else { if (now - this.seen < 300 && (this.drag || this.span)) { this.hands = left; return out; } this.wait = false; }

    const held = this.hands.filter((o) => o.pinch);
    if (held.length === 2) {
      if (this.drag) { if (this.drag.on) out.push({ type: 'drop', x: this.drag.x, y: this.drag.y }); this.drag = null; }
      const [a, b] = held, span = Math.max(40, Math.hypot(a.x - b.x, a.y - b.y));
      if (!this.span) this.span = span;
      const f = Math.log2(span / this.span);
      if (Math.abs(f) > .02) { out.push({ type: 'zoom', amount: clamp(f, -.5, .5), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); this.span = span; }
      this.wait = true;
      return out;
    }
    this.span = 0;
    if (!held.length) this.wait = false;
    if (held.length === 1 && !this.wait) {  // efter zoom skal begge hænder slippe, ellers hopper kloden
      const { x, y } = held[0];
      if (!this.drag) this.drag = { x0: x, y0: y, x, y, on: false };
      const d = this.drag;
      if (!d.on && Math.hypot(x - d.x0, y - d.y0) > 14) { d.on = true; out.push({ type: 'grab', x: d.x0, y: d.y0 }); }  // et knib uden bevægelse er ikke et klik
      if (d.on && (x !== d.x || y !== d.y)) out.push({ type: 'drag', x, y });
      d.x = x; d.y = y;
    } else out.push(...this.release());
    return out;
  }

  release() { const d = this.drag; this.drag = null; this.span = 0; return d?.on ? [{ type: 'drop', x: d.x, y: d.y }] : []; }
}

/** Sender handlingerne til kloden som almindelige musebevægelser. Så gælder originalens egne regler, også når man følger et fly. */
export class Mouse {
  constructor(canvas) { this.canvas = canvas; }
  send(e) {
    const c = this.canvas, r = c.getBoundingClientRect(), at = { clientX: r.left + e.x, clientY: r.top + e.y, bubbles: true, cancelable: true, view: window };
    if (e.type === 'zoom') return void c.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: -e.amount * 1.2 * r.height, deltaMode: 0 }));
    const name = { grab: 'pointerdown', drag: 'pointermove', drop: 'pointerup' }[e.type], ID = 90210;
    // Kloden beder browseren fastholde pegeren. Det kan den ikke med en, der ikke findes, så netop den besked springes over.
    const own = ['setPointerCapture', 'releasePointerCapture'];
    for (const k of own) c[k] = (id) => id === ID ? undefined : Element.prototype[k].call(c, id);
    try {
      c.dispatchEvent(new PointerEvent(name, { ...at, pointerId: ID, pointerType: 'mouse', isPrimary: true, button: e.type === 'drag' ? -1 : 0, buttons: e.type === 'drop' ? 0 : 1 }));
    } finally { for (const k of own) delete c[k]; }
  }
}

const globe = () => window.__godsEyeView?.viewer?.canvas ?? document.querySelector('.cesium-widget canvas');
const shown = () => { try { return !(window.parent !== window && window.parent.__JARVIS_CORE) || window.frameElement.classList.contains('on'); } catch { return true; } };
const WHY = { NotAllowedError: 'Browseren gav ikke adgang til kameraet.', NotFoundError: 'Der er intet kamera på denne enhed.', NotReadableError: 'Kameraet bruges af et andet program.' };
let run = null, ui = null, hideNote = 0;

function note(text, ms = 0) { clearTimeout(hideNote); ui.note.textContent = text; ui.note.hidden = !text; if (ms) hideNote = setTimeout(() => { ui.note.hidden = true; }, ms); }

export function stop(why = '') {
  const r = run; run = null;
  if (r) {
    r.stream?.getTracks().forEach((t) => t.stop()); r.model?.close();
    if (r.mouse) r.gestures.release().forEach((e) => r.mouse.send(e));
  }
  if (!ui) return;
  ui.video.srcObject = null; ui.box.classList.remove('on'); ui.button.setAttribute('aria-pressed', 'false'); ui.dots.forEach((d) => { d.hidden = true; });
  note(why, 7000);
}

export async function start() {
  if (run) return;
  if (!navigator.mediaDevices?.getUserMedia) return note('Kameraet virker kun over https, fx via Nabu Casa.', 9000);
  const r = run = { gestures: new Gestures() };
  ui.button.setAttribute('aria-pressed', 'true'); note('Starter kameraet');
  try {
    r.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: 640, height: 480, facingMode: 'user' } });
    if (run !== r) return r.stream.getTracks().forEach((t) => t.stop());
    r.stream.getVideoTracks()[0].onended = () => { if (run === r) stop('Kameraet blev afbrudt.'); };
    ui.video.srcObject = r.stream; ui.box.classList.add('on'); await ui.video.play(); note('Henter håndgenkendelsen');
    const { FilesetResolver, HandLandmarker } = await import(FILES + 'vision_bundle.mjs');
    const make = async (delegate) => HandLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(FILES + 'wasm'), { baseOptions: { modelAssetPath: FILES + 'hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2 });
    const model = await make('GPU').catch(() => make('CPU'));
    if (run !== r) return model.close();
    r.model = model; note('Knib og flyt hånden for at dreje. Knib med begge hænder for at zoome.', 9000); loop(r);
  } catch (err) {
    console.warn('[JARVIS] håndstyring:', err);
    if (run === r) stop(WHY[err.name] ?? 'Håndstyringen kunne ikke starte.');
  }
}

function loop(r) {
  let last = -1, kept = 0, fails = 0;
  const step = () => {
    if (run !== r) return;
    if (!shown()) return stop();
    const v = ui.video, now = performance.now();
    if (v.readyState >= 2 && v.currentTime !== last && now - (r.at ?? 0) > 30) {
      last = v.currentTime; r.at = now;
      try {
        const canvas = globe(), box = canvas?.getBoundingClientRect(), found = r.model.detectForVideo(v, now).landmarks;
        if (box) {
          if (r.mouse?.canvas !== canvas) r.mouse = new Mouse(canvas);
          for (const e of r.gestures.update(found.map((h) => h.map((p) => ({ x: 1 - p.x, y: p.y }))), now, box.width, box.height, v.videoWidth / v.videoHeight)) r.mouse.send(e);
          ui.dots.forEach((d, i) => { const o = r.gestures.hands[i]; d.hidden = !o; if (o) { d.style.transform = `translate(${box.left + o.x}px,${box.top + o.y}px)`; d.classList.toggle('pinch', o.pinch); } });
        }
        // Kernen lukker kloden, når musen har været stille længe. Hænder i brug tæller også som brug.
        if (found.length && now - kept > 10000 && window.parent !== window) { kept = now; try { window.parent.dispatchEvent(new window.parent.PointerEvent('pointermove', { pointerType: 'mouse', clientX: window.parent.innerWidth / 2, clientY: window.parent.innerHeight / 2 })); } catch { /* fremmed ramme */ } }
        fails = 0;
      } catch (err) { if (++fails > 20) { console.warn('[JARVIS] håndstyring:', err); return stop('Håndgenkendelsen gik i stå.'); } }
    }
    requestAnimationFrame(step);
  };
  step();
}

function mount() {
  const css = document.createElement('style');
  css.textContent = `#jwh{position:fixed;inset:0;z-index:901;pointer-events:none;font:400 13px/1.45 Inter,system-ui,sans-serif;color:#e8f4fa}#jwh [hidden]{display:none}
#jwh button{pointer-events:auto;position:absolute;top:32px;left:520px;min-height:36px;padding:0 14px;cursor:pointer;color:#00d4ff;background:#0a0e16cc;border:1px solid #00d4ff80;border-radius:8px;font:600 11px JetBrains Mono,monospace;letter-spacing:.12em}
#jwh button:hover,#jwh button[aria-pressed=true]{background:#00d4ff29}#jwh button:focus-visible{outline:2px solid #00d4ff;outline-offset:2px}
#jwh p{position:absolute;top:80px;left:50%;transform:translateX(-50%);margin:0;padding:9px 14px;max-width:min(520px,100vw - 24px);background:#0a0e16e6;border:1px solid #78b4d22e;border-radius:8px}
#jwh video{display:none;position:absolute;right:16px;bottom:120px;width:160px;border:1px solid #00d4ff80;border-radius:8px;transform:scaleX(-1);opacity:.85}#jwh.on video{display:block}
#jwh i{position:absolute;left:-13px;top:-13px;width:26px;height:26px;border:2px solid #00d4ff;border-radius:50%}#jwh i.pinch{border-color:#ffb020;background:#ffb02066}
@media (width<=820px){#jwh button{min-height:44px;top:auto;left:auto;right:10px;bottom:204px}#jwh video{width:110px;bottom:260px;right:10px}}`;
  const box = document.createElement('div'); box.id = 'jwh';
  box.innerHTML = '<button type="button" aria-pressed="false" title="Styr kloden med hænderne foran kameraet">HÅND</button><p role="status" hidden></p><video muted playsinline aria-label="Kamerabillede, vises kun her"></video><i hidden></i><i hidden></i>';
  document.head.append(css); document.body.append(box);
  ui = { box, button: box.querySelector('button'), note: box.querySelector('p'), video: box.querySelector('video'), dots: [...box.querySelectorAll('i')] };
  ui.button.onclick = () => run ? stop() : void start();
  // I rent billede står knappen lige før "Alle lag". Ellers står den efter JARVIS-knappen. Begge skifter bredde.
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
