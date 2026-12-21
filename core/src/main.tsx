import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { Core } from './scene';
import { answer, ask, connect, linger, mic, open, press, setKind, setVoice, show, start, stop } from './control';
import { get, set, use, watch, type Kind } from './store';
import { VIEWS } from './views';
(window as any).__JARVIS_CORE = true;
let core: Core;
const NODES = ['kalender', 'vejr', 'energi', 'hus', 'musik', 'opgaver', 'verden', 'nyheder', 'rejse', 'mail', 'executive', 'system'];
const WORD: Record<string, string> = { klar: 'Klar', lytter: 'Lytter', analyse: 'Tænker', henter: 'Henter data', modtager: 'Modtager data', udfører: 'Udfører', taler: 'Taler', fejl: 'Fejl' };
const MIC = { fra: 'Mikrofon slukket', venter: 'Lytter efter "Hey Jarvis"', optager: 'Optager din kommando', fejl: 'Mikrofonen virker ikke' };

function place() {
  const s = get(), tall = innerWidth < innerHeight || innerWidth < 900;
  if (s.view === 'verden') core.move(0, 0, 1.25); else if (!s.view) core.move(0, tall ? .1 : .06, 1); else if (s.view === 'model') core.move(tall ? 0 : -.7, tall ? .74 : -.5, .3); else core.move(tall ? 0 : -.62, tall ? .72 : .08, tall ? .34 : .6);
  core.phase = s.alerts.length ? 'fejl' : s.phase; core.awake = s.awake;
}
async function load(f: File) {
  const name = f.name.toLowerCase(); show('model');
  try {
    const buf = await f.arrayBuffer();
    if (name.endsWith('.stl')) { const m = new THREE.Mesh(new STLLoader().parse(buf)); m.rotation.x = -Math.PI / 2; core.setModel(m); }
    else if (name.endsWith('.glb')) { core.setModel((await new GLTFLoader().parseAsync(buf, '')).scene); }
    else throw new Error('Jeg kan vise STL og GLB.');
    set({ model: f.name });
  } catch (e) { set({ reply: (e as Error).message, model: '' }); }
}
function Clock() { const [d, t] = useState(new Date()); useEffect(() => { const i = setInterval(() => t(new Date()), 1000); return () => clearInterval(i); }, []);
  return <div className="clock"><b>{d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}</b><span>{d.toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>; }
/** Holder den gamle visning, mens den toner ud, så skiftet flyder. */
function Stage() {
  const s = use(), [now, setNow] = useState({ v: s.view, d: s.data }), [out, setOut] = useState(false);
  useEffect(() => { if (s.view === now.v && s.data === now.d) return; if (!now.v || now.v === 'verden' || s.view === now.v) { setNow({ v: s.view, d: s.data }); setOut(false); return; } setOut(true); const t = setTimeout(() => { setNow({ v: s.view, d: s.data }); setOut(false); }, 380); return () => clearTimeout(t); }, [s.view, s.data]);
  const v = now.v && VIEWS[now.v]; if (!v || (now.v !== 'model' && !now.d)) return null; const [name, View] = v;
  return <main key={now.v} className={'stage v-' + now.v + (out ? ' out' : '') + (now.v === 'model' && s.model ? ' loaded' : '')} onScroll={linger}><header><h2>{name}</h2>{s.from && s.from !== 'Skærm' && <small>fra {s.from}</small>}</header><View d={now.d} /></main>;
}
function App() {
  const s = use(), cv = useRef<HTMLCanvasElement>(null), [near, setNear] = useState(false), [cmd, setCmd] = useState<string | null>(null), [more, setMore] = useState(false), box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!core) { try { core = new Core(cv.current!); (window as any).__core = core; } catch { document.body.classList.add('nogl'); core = { move() {}, turn() {}, setModel() {}, run() {} } as unknown as Core; set({ reply: 'Denne skærm kan ikke vise 3D, men JARVIS virker stadig.' }); } connect(); core.run(); watch(place); }
    place(); addEventListener('resize', place);
    let t = 0; const move = (e: Event) => { if ((e as PointerEvent).type === 'pointermove' && (e as PointerEvent).pointerType !== 'mouse') return; setNear(true); clearTimeout(t); t = window.setTimeout(() => setNear(false), 7000); linger(); };
    const key = (e: KeyboardEvent) => { const typing = /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName); if (e.key === 'Escape') { setCmd(null); if (get().phase !== 'klar') stop(); else if (get().view) show(null); return; } if (typing || e.ctrlKey || e.metaKey || e.altKey || !get().awake) return; if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); void press(); } else if (e.key.length === 1 && /\p{L}/u.test(e.key)) setCmd((c) => c ?? ''); };
    const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && e.type === 'drop' && /\.(stl|glb)$/i.test(f.name)) void load(f); };
    addEventListener('pointermove', move, { passive: true }); addEventListener('pointerdown', move); addEventListener('keydown', key); addEventListener('dragover', drop); addEventListener('drop', drop);
    return () => { removeEventListener('resize', place); removeEventListener('pointermove', move); removeEventListener('pointerdown', move); removeEventListener('keydown', key); removeEventListener('dragover', drop); removeEventListener('drop', drop); };
  }, []);
  useEffect(() => { if (cmd !== null) box.current?.focus(); }, [cmd !== null]);
  const world = s.view === 'verden', busy = s.phase !== 'klar' && s.phase !== 'fejl', tv = s.kind === 'tv', drag = useRef<[number, number] | null>(null);
  return <div className={`app ${s.phase} ${s.view ? 'has v-' + s.view : 'solo'} ${near || more ? 'near' : ''} ${s.kind} ${s.awake ? 'awake' : 'asleep'}`}>
    {s.world && <iframe title="World Command Center" src="../" className={world ? 'on' : ''} />}
    <canvas ref={cv} className="core" aria-hidden onPointerDown={(e) => { if (s.view === 'model') drag.current = [e.clientX, e.clientY]; }} onPointerMove={(e) => { if (drag.current) { core.turn(e.clientX - drag.current[0], e.clientY - drag.current[1]); drag.current = [e.clientX, e.clientY]; } }} onPointerUp={() => { drag.current = null; }} />
    <Stage />
    {s.awake && !tv && <button className="hit" onClick={() => world && !busy ? show(null) : void press()} aria-label={world ? 'Tilbage til kernen' : busy ? 'Stop' : 'Tal til Jarvis'} />}
    {s.awake && !s.view && <nav className="orbit" aria-label="Visninger">{NODES.map((n, i) => <button key={n} style={{ '--a': `${(i / NODES.length) * 360 - 75}deg`, '--i': i } as CSSProperties} tabIndex={near ? 0 : -1} onClick={() => void open(n)}><span>{n === 'verden' ? 'Verden' : VIEWS[n][0]}</span></button>)}</nav>}
    {!world && <Clock />}
    <div className="talk" aria-live="polite">{s.awake && <p className="ph"><i />{WORD[s.phase]}{s.ai && busy ? ` · ${s.ai}` : ''}</p>}{s.heard && <p className="heard">{s.heard}</p>}{s.reply && <p className={'reply' + (s.reply.length > 240 ? ' long' : '')}>{s.reply}</p>}</div>
    {s.approval && <div className="spg" role="alertdialog" aria-label={s.approval.title}><h2>{s.approval.title}</h2><p>{s.approval.about}</p><small>{s.approval.note}</small><div><button onClick={() => answer(true)}>Godkend</button><button className="link" onClick={() => answer(false)}>Afvis</button></div></div>}
    {s.alerts.length > 0 && <div className="alarm" role="alert">{s.alerts.map((a) => <b key={a.id}>{a.text}</b>)}</div>}
    {s.awake ? <aside><button className={'mic ' + s.mic} onClick={() => void mic(s.mic === 'fra' || s.mic === 'fejl')} title={s.mic === 'fra' ? 'Tænd mikrofonen' : 'Sluk mikrofonen'} hidden={tv}><i />{MIC[s.mic]}</button>{s.mic === 'fejl' && <small>{s.micNote}</small>}
      <button className="link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Skjul' : 'Indstil'}</button>
      {more && <div className="more"><button onClick={() => setVoice(!s.voice)}>{s.voice ? 'Stemme til' : 'Stemme fra'}</button><button onClick={() => ask(s.mode === 'auto' ? 'brug claude' : s.mode === 'claude' ? 'brug gemini' : 'skift til auto')}>AI: {s.mode === 'auto' ? 'automatisk' : s.mode}</button><button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}>Fuld skærm</button><button onClick={() => { setCmd(''); setMore(false); }}>Skriv til Jarvis</button>
        <label>Denne skærm er <select value={s.kind} onChange={(e) => setKind(e.target.value as Kind)}><option value="pc">pc</option><option value="ipad">iPad</option><option value="mobil">mobil</option><option value="tv">fjernsyn (kun visning)</option></select></label></div>}</aside>
      : <div className="wake"><button onClick={() => void start(true)}>Væk Jarvis</button><p>Mikrofonen lytter efter "Hey Jarvis", så længe siden er åben. Lyden bliver i huset, indtil ordet er hørt. Intet gemmes.</p><button className="link" onClick={() => void start(false)}>Start uden mikrofon</button></div>}
    {busy && s.awake && <button className="stop" onClick={stop}>Stop</button>}
    {s.view && <button className="back link" onClick={() => show(null)}>Tilbage til kernen</button>}
    {!s.online && <p className="net" role="status">Ingen forbindelse. Prøver igen.</p>}
    {cmd !== null && <form className="cmd" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) ask(cmd.trim()); setCmd(null); }}><input ref={box} value={cmd} onChange={(e) => setCmd(e.target.value)} onBlur={() => !cmd && setCmd(null)} placeholder="Skriv til Jarvis" aria-label="Skriv til Jarvis" maxLength={500} /></form>}
    <input id="modelfil" type="file" hidden accept=".stl,.glb" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
