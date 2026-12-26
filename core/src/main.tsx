import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import '@fontsource-variable/saira/wdth.css';
import './style.css';
import { Core } from './scene';
import { answer, ask, connect, hooks, linger, mic, open, press, setKind, setProfile, setVoice, show, start, stop, toggle } from './control';
import { direct } from './director';
import { moods } from './mood';
import * as sfx from './sfx';
import { get, set, use, watch, type Kind } from './store';
import { OF_VIEW, TASKS, task } from './task';
import { VIEWS } from './views';
(window as any).__JARVIS_CORE = true;
let core: Core;
const NODES = ['kalender', 'vejr', 'energi', 'hus', 'sikkerhed', 'musik', 'opgaver', 'verden', 'nyheder', 'rejse', 'mail', 'executive', 'system'];
const V = new URL(import.meta.url).searchParams.get('v') ?? '';
const WORD: Record<string, string> = { klar: 'Standby', lytter: 'Lytter', analyse: 'Tænker', henter: 'Henter data', modtager: 'Modtager data', udfører: 'Udfører', taler: 'Taler', fejl: 'Fejl' };
const MIC = { fra: 'Mikrofon slukket', venter: 'Lytter efter "Hey Jarvis"', optager: 'Optager din kommando', fejl: 'Mikrofonen virker ikke' };

const place = () => { if (core instanceof Core) direct(core); };
/** Åbnet fra skrivebordsgenvejen: fyld hele vinduet i stedet for at stå ved siden af Home Assistants menu. Samme oprindelse, så siden må gerne. */
function own() {
  try { const f = window.frameElement as HTMLElement | null, t = window.top as Window; if (!f || !(t.matchMedia('(display-mode: standalone)').matches || /asgard/.test(t.location.search + t.location.hash + (t.sessionStorage.getItem('asgard') ?? '')))) return; t.sessionStorage.setItem('asgard', 'asgard');
    f.style.cssText += ';position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;background:#020408'; const name = () => { if (t.document.title !== 'JARVIS – ASGARD 2050') t.document.title = 'JARVIS – ASGARD 2050'; }; name(); setInterval(name, 2000); } catch { /* fremmed ramme: vis som normalt */ }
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
/** Ordene lander ét for ét, efterhånden som svaret kommer. */
const Kinetic = ({ text }: { text: string }) => <>{text.split(/(\s+)/).map((w, i) => /\S/.test(w) ? <span key={i}>{w}</span> : ' ')}</>;
function Dest() { const { dest: d, view, land } = use(); if (!d || view !== 'verden') return null;
  return <section className={'dest glas' + (land === 2 ? ' lille' : '')}><h2>{d.name}</h2><p>{[d.country, d.km != null && `${d.km.toLocaleString('da-DK')} km herfra`].filter(Boolean).join(' · ')}</p><div>{d.time && <p><b>{d.time}</b>lokal tid</p>}{d.temp != null && <p><b>{Math.round(d.temp)}°</b>{d.sky}</p>}{d.wind != null && <p><b>{Math.round(d.wind)}</b>m/s vind</p>}</div>{d.trip && <footer>{d.trip}</footer>}</section>; }
/** Navne på netværkets knuder følger hologrammet. */
function Labels() { const box = useRef<HTMLDivElement>(null); useEffect(() => { core.onNodes = (ns) => { const b = box.current; if (!b) return; while (b.children.length < ns.length) b.append(document.createElement('span')); while (b.children.length > ns.length) b.lastChild!.remove(); ns.forEach((n, i) => { const e = b.children[i] as HTMLElement; if (e.textContent !== n.name) e.textContent = n.name; e.className = n.ok ? '' : 'nej'; e.style.transform = `translate(${n.x * innerWidth}px,${n.y * innerHeight}px) translate(-50%,1.1em)`; e.style.opacity = String(Math.max(.35, Math.min(1, .7 + n.z * .04))); }); }; return () => { core.onNodes = null; }; }, []); return <div className="knuder" ref={box} />; }
function Clock() { const [d, t] = useState(new Date()); useEffect(() => { const i = setInterval(() => t(new Date()), 1000); return () => clearInterval(i); }, []);
  return <div className="clock"><b>{d.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}</b><span>{d.toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>; }
/** Holder den gamle visning, mens den toner ud, så skiftet flyder. */
function Stage() {
  const s = use(), [now, setNow] = useState({ v: s.view, d: s.data }), [out, setOut] = useState(false);
  useEffect(() => { if (s.view === now.v && s.data === now.d) return; if (!now.v || now.v === 'verden' || s.view === now.v) { setNow({ v: s.view, d: s.data }); setOut(false); return; } setOut(true); const t = setTimeout(() => { setNow({ v: s.view, d: s.data }); setOut(false); }, 380); return () => clearTimeout(t); }, [s.view, s.data]);
  const v = now.v && VIEWS[now.v]; if (!v || (now.v !== 'model' && !now.d)) return null; const [name, View, myth] = v, c = 'v-' + now.v + (out ? ' out' : '') + (now.v === 'model' && s.model ? ' loaded' : '');
  return <main key={now.v} className={'panel glas ' + c}><div className="stage" onScroll={linger}><header><h2>{name}</h2>{myth && <small>{myth}</small>}{s.from && s.from !== 'Skærm' && <small>fra {s.from}</small>}</header><View d={now.d} /></div></main>;
}
function App() {
  const s = use(), cv = useRef<HTMLCanvasElement>(null), [near, setNear] = useState(false), [cmd, setCmd] = useState<string | null>(null), [more, setMore] = useState(false), box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!core) { try { own(); core = new Core(cv.current!, 'static/core/', V); (window as any).__core = core; (window as any).__life = moods(core); core.onStrike = (k) => { if (k >= 1) { sfx.thunder(k); sfx.crackle(k); } else if (k >= .6) sfx.thunder(.4); }; hooks.spin = (l, a) => core.spin(l, a); hooks.gold = () => core.success(); core.load().then(() => { core.warm(); place(); }, () => set({ reply: 'Ansigtet kunne ikke hentes. JARVIS virker stadig.' })); } catch { document.body.classList.add('nogl'); core = { move() {}, turn() {}, setModel() {}, run() {}, spin() {}, success() {} } as unknown as Core; set({ reply: 'Denne skærm kan ikke vise 3D, men JARVIS virker stadig.' }); } connect(); core.run(); watch(place); }
    place(); addEventListener('resize', place);
    let t = 0; const move = (e: Event) => { if ((e as PointerEvent).type === 'pointermove' && (e as PointerEvent).pointerType !== 'mouse') return; setNear(true); if (get().saver) set({ saver: false }); rest(); clearTimeout(t); t = window.setTimeout(() => setNear(false), 7000); linger(); };
    let idle = 0; const rest = () => { clearTimeout(idle); idle = window.setTimeout(() => { const s = get(); if (s.awake && s.idle && !s.view && s.phase === 'klar' && !s.alerts.length && !s.approval) set({ saver: true }); else rest(); }, 600000); }; rest();
    const lens = (e: PointerEvent) => { const r = document.documentElement.style; r.setProperty('--mx', (e.clientX / innerWidth).toFixed(3)); r.setProperty('--my', (e.clientY / innerHeight).toFixed(3)); }; addEventListener('pointermove', lens, { passive: true });
    const key = (e: KeyboardEvent) => { if (get().saver) set({ saver: false }); if (get().boot && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) { set({ boot: false }); return; } const typing = /INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName); if (e.key === 'Escape') { setCmd(null); if (get().phase !== 'klar') stop(); else if (get().view) show(null); return; } if (typing || e.ctrlKey || e.metaKey || e.altKey || !get().awake) return; if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); void press(); } else if (e.key.length === 1 && /\p{L}/u.test(e.key)) setCmd((c) => c ?? ''); };
    const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && e.type === 'drop' && /\.(stl|glb)$/i.test(f.name)) void load(f); };
    addEventListener('pointermove', move, { passive: true }); addEventListener('pointerdown', move); addEventListener('keydown', key); addEventListener('dragover', drop); addEventListener('drop', drop);
    return () => { removeEventListener('resize', place); removeEventListener('pointermove', move); removeEventListener('pointerdown', move); removeEventListener('keydown', key); removeEventListener('dragover', drop); removeEventListener('drop', drop); };
  }, []);
  useEffect(() => { if (s.view || s.phase !== 'klar' || !s.reply || s.boot) return; const t = setTimeout(() => set({ reply: '', heard: '' }), 20000 + s.reply.length * 40); return () => clearTimeout(t); }, [s.view, s.phase, s.reply, s.boot]);
  useEffect(() => { if (cmd !== null) box.current?.focus(); }, [cmd !== null]);
  const job = TASKS[task(s)], world = s.view === 'verden' && s.land === 2, away = s.view === 'verden' && !world, busy = s.phase !== 'klar' && s.phase !== 'fejl', tv = s.kind === 'tv', drag = useRef<[number, number] | null>(null);
  return <div className={`app ${s.phase} ${away ? 'solo rejser' + (s.land ? ' ankommer' : '') : s.view ? 'has v-' + s.view : 'solo'} ${near || more ? 'near' : ''} ${s.saver ? 'saver' : ''} ${s.only ? 'only' : ''} ${s.night ? 'nat' : ''} ${s.calm ? 'ro' : ''} ${s.online ? '' : 'offline'} ${s.kind} ${s.awake ? 'awake' : 'asleep'}`} style={{ '--eye': job.css } as CSSProperties}>
    {s.world && <iframe title="World Command Center" src="../" className={s.view === 'verden' && s.land > 0 ? 'on' : ''} />}
    <canvas ref={cv} className="core" aria-hidden onPointerDown={(e) => { if (s.view === 'model') drag.current = [e.clientX, e.clientY]; }} onPointerMove={(e) => { if (drag.current) { core.turn(e.clientX - drag.current[0], e.clientY - drag.current[1]); drag.current = [e.clientX, e.clientY]; } }} onPointerUp={() => { drag.current = null; }} />
    <Stage /><Dest />{s.view === 'system' && <Labels />}{s.only && s.awake && !s.view && <div className={'pulsen ' + s.phase} aria-hidden><i /><i /><i /></div>}
    {s.boot && <button className="skip link" onClick={() => set({ boot: false })}>Spring over</button>}
    {s.awake && !tv && <button className="hit" onClick={() => world && !busy ? show(null) : void press()} disabled={s.boot} aria-label={world ? 'Tilbage til kernen' : busy ? 'Stop' : 'Tal til Jarvis'} />}
    {s.awake && !s.view && !s.boot && !s.saver && <nav className="orbit" aria-label="Visninger">{NODES.map((n, i) => <button key={n} style={{ '--i': i, '--c': TASKS[OF_VIEW[n]].css } as CSSProperties} tabIndex={near ? 0 : -1} onClick={() => void open(n)}><span>{n === 'verden' ? 'Verden' : VIEWS[n][0]}</span></button>)}</nav>}
    {!world && <Clock />}
    {s.finds > 0 && s.awake && !s.view && !s.boot && !s.saver && <button className="fund-nyt" onClick={() => void open('mail')}>{s.finds === 1 ? '1 forslag fra din mail' : `${s.finds} forslag fra dine mails`}</button>}
    <div className="talk" aria-live="polite">{s.awake && <p className="ph"><i />{!s.online ? 'Offline' : s.alerts.length ? 'Alarm' : s.boot ? 'Starter' : away ? 'Rejser' : WORD[s.phase]}{job.name && s.online && !s.alerts.length && !away ? ` · ${job.name}` : ''}{s.ai && busy ? ` · ${s.ai}` : ''}</p>}{s.heard && <p className="heard">{s.heard}</p>}{s.reply && <p className={'reply' + (s.reply.length > 240 ? ' long' : '')}><Kinetic text={s.reply} /></p>}</div>
    {s.approval && <div className="spg" role="alertdialog" aria-label={s.approval.title}><section className="glas"><h2>{s.approval.title}</h2><p>{s.approval.about}</p><small>{s.approval.note}</small><div><button onClick={() => answer(true)}>{s.approval.yes ?? 'Godkend'}</button><button className="link" onClick={() => answer(false)}>{s.approval.no ?? 'Afvis'}</button></div></section></div>}
    {s.alerts.length > 0 && <div className="alarm" role="alert">{s.alerts.map((a) => <b key={a.id}>{a.text}</b>)}</div>}
    {s.awake ? <aside><button className={'mic ' + s.mic} onClick={() => void mic(s.mic === 'fra' || s.mic === 'fejl')} title={s.mic === 'fra' ? 'Tænd mikrofonen' : 'Sluk mikrofonen'} hidden={tv}><i />{MIC[s.mic]}</button>{s.mic === 'fejl' && <small>{s.micNote}</small>}
      <button className="link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Skjul' : 'Indstil'}</button>
      {more && <div className="more glas"><button onClick={() => setVoice(!s.voice)}>{s.voice ? 'Stemme til' : 'Stemme fra'}</button><button onClick={() => ask(s.mode === 'auto' ? 'brug claude' : s.mode === 'claude' ? 'brug gemini' : 'skift til auto')}>AI: {s.mode === 'auto' ? 'automatisk' : s.mode}</button><button onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())}>Fuld skærm</button><button onClick={() => { setCmd(''); setMore(false); }}>Skriv til Jarvis</button>
        <button onClick={() => { set({ saver: true }); setMore(false); }}>Pauseskærm nu</button>{([['sfx', 'Lydeffekter'], ['bolts', 'Lyn'], ['calm', 'Rolige animationer'], ['night', 'Nattilstand'], ['only', 'Kun stemme'], ['idle', 'Pauseskærm efter 10 min.']] as const).map(([k, l]) => <button key={k} role="switch" aria-checked={s[k]} onClick={() => toggle(k)}>{l}</button>)}
        <label>Grafik <select value={s.profile} onChange={(e) => setProfile(e.target.value)}>{['auto', 'eco', 'balanced', 'high', 'ultra', 'cinematic'].map((p) => <option key={p} value={p}>{p.toUpperCase()}</option>)}</select></label>
        <label>Denne skærm er <select value={s.kind} onChange={(e) => setKind(e.target.value as Kind)}><option value="pc">pc</option><option value="ipad">iPad</option><option value="mobil">mobil</option><option value="tv">fjernsyn (kun visning)</option></select></label></div>}</aside>
      : <div className="wake"><h1>J.A.R.V.I.S.<small>Son of Thor</small></h1><button onClick={() => void start(true)}>Væk Jarvis</button><p>Mikrofonen lytter efter "Hey Jarvis", så længe siden er åben. Lyden bliver i huset, indtil ordet er hørt. Intet gemmes.</p><button className="link" onClick={() => void start(false)}>Start uden mikrofon</button></div>}
    {busy && s.awake && <button className="stop" onClick={stop}>Stop</button>}
    {s.view && <button className="back link" onClick={() => show(null)}>{away ? 'Afbryd rejsen' : 'Tilbage til JARVIS'}</button>}
    {!s.online && <p className="net" role="status">Ingen forbindelse til Home Assistant. Prøver igen.</p>}
    {cmd !== null && <form className="cmd" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) ask(cmd.trim()); setCmd(null); }}><input ref={box} value={cmd} onChange={(e) => setCmd(e.target.value)} onBlur={() => !cmd && setCmd(null)} placeholder="Skriv til Jarvis" aria-label="Skriv til Jarvis" maxLength={500} /></form>}
    <input id="modelfil" type="file" hidden accept=".stl,.glb" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
  </div>;
}
createRoot(document.getElementById('root')!).render(<App />);
